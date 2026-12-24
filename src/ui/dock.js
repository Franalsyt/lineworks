// What the records of a run say about the dock, its trucks and the technicians at a moment. Only reads.
import { LINE_NAMES, MATERIALS } from "../engine/catalog.js";
import { dayCode, formatNumber, minus, sum } from "../engine/util.js";
import { DAY, money, percent, shortTime } from "./format.js";

const EPS = 1e-6;
const HOUR = 3600;
const WORK = ["Cleaning", "Setup", "Running"];

const lasts = (time) => (entry) => entry.a <= time && time < (entry.b ?? Infinity);
const isWeekday = (day) => day % 7 < 5;
const customerTrucks = ({ des }) => des.trucks.filter(({ kind }) => kind === "Outbound");

/** What all customers together ordered, by where it is: every pack is in exactly one of the four places. */
export function packsByPlace(run, time) {
  const all = customerTrucks(run).filter(({ t }) => t <= time);
  const packs = (trucks) => sum(trucks, ({ items }) => sum(items, ({ q }) => q));
  const ordered = sum(run.sales, ({ q }) => q);
  const taken = sum(run.des.moves, ({ to, a, q }) => (to === "Dock" && a <= time ? q : 0));
  const arrived = packs(all.filter(({ arrive }) => arrive <= time));
  return {
    ordered,
    toTake: minus(ordered, taken),
    dock: minus(taken, packs(all)), // also on a forklift or on the truck at the door
    road: minus(packs(all), arrived),
    arrived,
  };
}

/** The same for one product: what has left the rack, but is not at the customer. */
export function packsAway(run, m, time) {
  const all = customerTrucks(run).filter(({ t }) => t <= time);
  const packs = (trucks) => sum(trucks, ({ items }) => sum(items, (item) => (item.m === m ? item.q : 0)));
  const taken = sum(run.des.moves, (move) =>
    move.m === m && move.to === "Dock" && move.a <= time ? move.q : 0,
  );
  return { dock: minus(taken, packs(all)), road: packs(all.filter(({ arrive }) => arrive > time)) };
}

/** Movements that change a store. Packs that leave with a truck left their rack when they went to the dock. */
export const stockMoves = (movements) => movements.filter(({ why, q }) => why !== "Shipped" || q);

/** Pallets on the dock: { lanes, coming, pallets: [{ no, m, q, sales, due, since }], waitSince }. */
export function dockAt(run, time) {
  const { dock, lifts } = run.des.siteAt(time);
  const pallets = dock.map((pallet) => {
    const { sales, b: since } = run.des.moves.find(({ to, pno }) => to === "Dock" && pno === pallet.no);
    const due = Math.min(...run.sales.filter(({ id }) => sales.includes(id)).map(({ d }) => d));
    return { ...pallet, sales, since, due };
  });
  const waits = run.des.waits.find((wait) => wait.what === "Pack store" && lasts(time)(wait));
  return {
    lanes: run.config.site.lanes,
    coming: lifts.filter((move) => move?.to === "Dock").length,
    pallets,
    waitSince: waits?.a ?? null, // since when a pallet has had to stay in the rack
  };
}

/** Trucks with goods for the stores: { no, kind, since, atDoor, moving, rest: [{ m, q }], wait }. */
export function vehiclesAt(run, time) {
  const { door, lifts } = run.des.siteAt(time);
  return run.des.trucks
    .filter((truck) => truck.kind !== "Outbound" && truck.in <= time && time < truck.out)
    .sort((a, b) => a.in - b.in)
    .map((truck) => {
      const rest = new Map();
      truck.items.forEach(({ m, q }) => rest.set(m, (rest.get(m) ?? 0) + q));
      for (const { from, a, m, q } of run.des.moves) {
        if (from === truck.no && a >= truck.in - EPS && a <= time) {
          rest.set(m, minus(rest.get(m), q));
        }
      }
      return {
        no: truck.no,
        kind: truck.kind,
        since: truck.in,
        atDoor: door === truck.no,
        moving: lifts.some((move) => move?.from === truck.no),
        rest: [...rest].filter(([, q]) => q > EPS).map(([m, q]) => ({ m, q })),
        wait: run.des.waits.find((wait) => wait.what === truck.no && lasts(time)(wait)) ?? null,
      };
    });
}

/** The customer truck that is here: { no, loaded, room, atDoor, leave }, or null. */
export function customerTruckAt(run, time) {
  const here = run.des.pickups.find(
    ({ state, come, leave }) => state !== "Missed" && come <= time && time < leave,
  );
  return (
    here && {
      ...here,
      loaded: run.des.moves.filter(({ to, b }) => to === here.no && b <= time).length,
      room: run.config.site.pickup.room,
      atDoor: run.des.siteAt(time).door === here.no,
    }
  );
}

export const truckName = ({ d, extra }) => `${extra ? "Second truck" : "Truck"} of ${dayCode(d)}`;

/** A truck that should stand at the door at this moment, but did not come. */
export const missedTruckAt = (run, time) =>
  run.des.pickups.find(({ state, come, leave }) => state === "Missed" && come <= time && time < leave) ??
  null;

/** The next customer truck that will come, or null. */
export const nextTruck = (run, time) =>
  run.des.pickups.find(({ state, come }) => state !== "Missed" && come > time) ?? null;

const bookedDays = ({ des }) => des.pickups.filter(({ extra }) => extra).map(({ d }) => d);

/** Days from tomorrow on for which a second truck can still be booked. */
export function daysToBook(run, time, booked = bookedDays(run)) {
  const today = Math.floor(time / DAY);
  return Array.from({ length: 28 }, (_, d) => d).filter(
    (d) => d > today && isWeekday(d) && !booked.includes(d),
  );
}

/** Rented places in force at a moment. */
export const rentedAt = (run, m, time) =>
  run.rents.findLast((rent) => rent.m === m && rent.t <= time)?.q ?? 0;

/** The pack racks: { m, q, places, rented }. `places` holds the rented ones too. */
export const racksAt = (run, time) =>
  run.config.mats.flatMap((_, m) =>
    MATERIALS[m].finished
      ? [{ m, q: run.des.stockAt(m, time), places: run.des.limitAt(m, time), rented: rentedAt(run, m, time) }]
      : [],
  );

/** Hours a line has been running since its last repair or service. */
function hoursWorn(run, line, time) {
  const from =
    run.repairs.findLast((entry) => entry.line === line && entry.b <= time && entry.b != null)?.b ?? 0;
  return (
    sum(run.des.periods[line], ({ state, a, b }) =>
      state === "Running" ? Math.max(0, Math.min(b, time) - Math.max(a, from)) : 0,
    ) / HOUR
  );
}

/**
 * Lines that need repairs: { line, hours, after, now, next, planned }.
 * now: the entry of `repairs` that lasts, next: the one that comes, planned: a service was asked for and
 * has not begun. after: running hours at which the line stops.
 */
export function wearAt(run, time, decisions = []) {
  return run.config.site.repair.after.flatMap((after, line) => {
    if (!after || !run.des.periods[line]) {
      return [];
    }
    const mine = run.repairs.filter((entry) => entry.line === line);
    const asked = decisions.findLast((one) => one.type === "service" && one.line === line && one.t <= time);
    return [
      {
        line,
        hours: hoursWorn(run, line, time),
        after,
        now: mine.find(lasts(time)) ?? null,
        next: mine.find(({ a }) => a > time) ?? null,
        planned: !!asked && !mine.some(({ a }) => a >= asked.t - EPS && a <= time),
      },
    ];
  });
}

// ---- Lines that stand still ----
const STOPS = [
  "Blocked",
  "Repair",
  "Service",
  "No technician",
  "No power",
  "Starved",
  "No crew",
  "No cleaner",
];
export const isStop = (period) => STOPS.includes(period.state);

export const stoppedLines = (run, time) =>
  run.des.at(time).stations.flatMap((station, line) => (isStop(station) ? [line] : []));

/** The next time a line stops for `least` seconds or more: { line, t }, or null. */
export function nextStop(run, time, least = 600) {
  const first = run.des.periods.flatMap((list, line) => {
    const stop = list.find((period) => period.a > time && isStop(period) && period.b - period.a >= least);
    return stop ? [{ line, t: stop.a }] : [];
  });
  return first.sort((a, b) => a.t - b.t)[0] ?? null;
}

// ---- What a change would bring ----
const onTime = ({ sales }) => sales.filter((sale) => !(sale.late > EPS)).length;

/** "With this truck: 16 of 21 orders on time instead of 13, total cost €65,116 instead of €69,266." */
export function forecast(before, after, change) {
  const [was, is] = [before, after].map(onTime);
  const [paid, pays] = [before, after].map(({ kpi }) => money(kpi.siteCost));
  return (
    `${change}: ${is} of ${after.sales.length} orders on time${is === was ? " as before" : " instead of " + was}, ` +
    `total cost ${pays}${pays === paid ? " as before" : " instead of " + paid}.`
  );
}

/**
 * Which of several games to choose: the one with most on time, and the cheapest if that is another one.
 * rows: [{ name, kpi }], the game as it is first.
 */
export function bestWay(rows) {
  const [now] = rows;
  const first = (...keys) =>
    rows.reduce((best, row) => {
      const gains = keys.map(([key, up]) => up * (row.kpi[key] - best.kpi[key]));
      return (gains.find((gain) => Math.abs(gain) > EPS) ?? 0) > 0 ? row : best;
    });
  const [service, cost] = [
    ["service", 1],
    ["siteCost", -1],
  ];
  const [best, cheapest] = [first(service, cost), first(cost, service)];
  if (best === now && cheapest === now) {
    return "None of these helps from here on.";
  }
  const named = ({ name }) => (name === "Both" ? "both together" : name[0].toLowerCase() + name.slice(1));
  const saved = (row) => money(Math.abs(now.kpi.siteCost - row.kpi.siteCost));
  const isMore = best.kpi.service > now.kpi.service + EPS;
  const start = isMore
    ? `Most on time: ${named(best)}, ${percent(best.kpi.service)} instead of ${percent(now.kpi.service)}.`
    : "None of these brings more on time.";
  if (cheapest === now) {
    return `${start} It costs ${saved(best)} more in total.`;
  }
  return isMore && cheapest === best
    ? `${start} It also has the lowest total cost, ${saved(best)} less.`
    : `${start} Lowest total cost: ${named(cheapest)}, ${saved(cheapest)} less.`;
}

/** What the player decided about the site, as [title, detail], or null for other decisions. */
export function siteDecision({ type, d, m, q, line }) {
  if (type === "truck") {
    return ["Second truck booked", "Comes on " + dayCode(d)];
  }
  if (type === "storage") {
    const rack = MATERIALS[m].flavour.toLowerCase() + " packs";
    return q
      ? ["Places rented", formatNumber(q) + " for " + rack]
      : ["Rented places given back", "For " + rack];
  }
  return type === "service" ? ["Service planned", LINE_NAMES[line]] : null;
}

/** The stop for repair or service that lasts on a line, or undefined. */
export const repairAt = (run, line, time) =>
  run.repairs?.find((entry) => entry.line === line && lasts(time)(entry));

/** Why a line stands still, for the desk, or "" if it does not stand for the site's reasons. */
export function stopNote(run, line, time) {
  const { state } = run.des.at(time).stations[line];
  const { site } = run.config;
  if (state === "No power") {
    const { limit, needs } = site.power;
    const others = run.des
      .at(time)
      .stations.flatMap((station, k) => (WORK.includes(station.state) ? [k] : []));
    const used = sum(others, (k) => Math.min(needs[k], limit));
    return `Needs ${needs[line]} kW. The other lines use ${used} of ${limit} kW.`;
  }
  const entry = repairAt(run, line, time);
  if (!entry) {
    return "";
  }
  if (state === "No technician") {
    const busy = run.repairs.find(
      (one) => one.line !== line && one.start != null && one.start <= time && lasts(time)(one),
    );
    return (
      `Stopped for repair at ${shortTime(entry.a)}. ` +
      (site.repair.teams
        ? busy
          ? `The technician is at ${LINE_NAMES[busy.line].toLowerCase()}. `
          : ""
        : "There is no technician. ") +
      (entry.start == null
        ? "Nobody comes before the end of D28."
        : `Work begins at ${shortTime(entry.start)}.`)
    );
  }
  const end = entry.b == null ? "after the end of D28" : "at " + shortTime(entry.b);
  return `${entry.kind === "Repair" ? "Under repair" : "In service"}. The line is free again ${end}.`;
}
