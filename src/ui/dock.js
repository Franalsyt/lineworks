// What the records of a run say about the dock, its trucks and the technicians at a moment. Only reads.
import { LINE_NAMES, MATERIALS, MATERIAL_NAMES } from "../engine/catalog.js";
import { dayCode, formatNumber, minus, pickupsAt, salesAt, sum } from "../engine/util.js";
import { DAY, STORE_NAMES, duration, money, percent, shortTime, euroGap, quantity } from "./format.js";

const EPS = 1e-6;
const HOUR = 3600;
const WORK = ["Cleaning", "Setup", "Running"];

const lasts = (time) => (entry) => entry.a <= time && time < (entry.b ?? Infinity);
const isWeekday = (day) => day % 7 < 5;
const customerTrucks = ({ des }) => des.trucks.filter(({ kind }) => kind === "Outbound");

/** What all customers together have ordered so far, by where it is: every pack is in exactly one of the four places. */
export function packsByPlace(run, time) {
  const all = customerTrucks(run).filter(({ t }) => t <= time);
  const packs = (trucks) => sum(trucks, ({ items }) => sum(items, ({ q }) => q));
  const ordered = sum(salesAt(run, time), ({ q }) => q);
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

const shares = new WeakMap(); // per run
/**
 * Which packs of which customer order went to the dock, and when: [{ sale, q, t }]. A pallet can hold two
 * orders. The move names them, and the stock movements at its start, in the same order, say how many packs.
 */
function pickedShares(run) {
  if (!shares.has(run)) {
    const picked = run.des.events.filter(({ why }) => why === "To the dock");
    const list = run.des.moves
      .filter(({ to }) => to === "Dock")
      .flatMap(({ sales }) => sales)
      .map((sale, k) => ({ sale, q: -picked[k].q, t: picked[k].t }));
    shares.set(run, list);
  }
  return shares.get(run);
}

/**
 * One customer order at a moment: { toTake, dock, road, arrived, trips }, all in packs. trips: the trucks
 * that took packs of it, [{ no, q, t, arrive }].
 */
export function saleAt(run, { id, q: ordered }, time) {
  const taken = sum(pickedShares(run), ({ sale, q, t }) => (sale === id && t <= time ? q : 0));
  const trips = customerTrucks(run)
    .filter(({ t }) => t <= time)
    .map(({ no, t, arrive, items }) => ({
      no,
      q: sum(items, ({ sale, q }) => (sale === id ? q : 0)),
      t,
      arrive,
    }))
    .filter(({ q }) => q > EPS);
  const left = sum(trips, ({ q }) => q);
  const arrived = sum(trips, ({ q, arrive }) => (arrive <= time ? q : 0));
  return {
    toTake: minus(ordered, taken),
    dock: minus(taken, left), // also on a forklift or on the truck at the door
    road: minus(left, arrived),
    arrived,
    trips,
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

/** Entries that only record what the player did, and move nothing by themselves. */
const NOTES = new Set(["Output", "Confirmed", "Issues complete"]);

/** Movements that change a store. Packs that leave with a truck left their rack when they went to the dock. */
export const stockMoves = (movements) =>
  movements.filter(({ why, q }) => (why !== "Shipped" || q) && !NOTES.has(why));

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

/** The name of a store on the screens. With a dock the two racks of packs are told apart by medicine. */
export const storeLabel = (m, site) =>
  site && MATERIALS[m]?.finished ? MATERIALS[m].medicine + " rack" : STORE_NAMES[m];

/** A truck that should stand at the door at this moment, but did not come. */
export const missedTruckAt = (run, time) =>
  run.des.pickups.find(({ state, come, leave }) => state === "Missed" && come <= time && time < leave) ??
  null;

/** The next customer truck that will come, or null. In a world: that should come. */
export const nextTruck = (run, time) =>
  pickupsAt(run, time).find(({ state, come }) => state !== "Missed" && come > time) ?? null;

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

/** The places of a store at the end of a day, rented ones too. */
export const placesOn = (run, m, day) => run.des.limitAt(m, (day + 1) * DAY - 1);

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
  const { site, world } = run.config;
  return site.repair.after.flatMap((after, line) => {
    const mine = run.repairs.filter((entry) => entry.line === line);
    const now = mine.find(lasts(time)) ?? null;
    if (!run.des.periods[line] || (!after && !(world && now))) {
      return []; // a world can break a line that does not wear
    }
    const asked = decisions.findLast((one) => one.type === "service" && one.line === line && one.t <= time);
    return [
      {
        line,
        hours: hoursWorn(run, line, time),
        after,
        now,
        next: world ? null : (mine.find(({ a }) => a > time) ?? null), // a world does not tell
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

/** Hours of repair and service on a day. In a world those after the clock are not known yet. */
export function downHours(run, line, day, time) {
  if (!run.config.world || day < Math.floor(time / DAY)) {
    return run.snap[day].lines[line].down ?? 0;
  }
  return (
    sum(run.des.periods[line], ({ d, state, a, b }) =>
      d === day && ["Repair", "Service", "No technician"].includes(state)
        ? Math.max(0, Math.min(b, time) - a)
        : 0,
    ) / HOUR
  );
}

/** The next time a line stops for `least` seconds or more: { line, t }, or null. */
export function nextStop(run, time, least = 600) {
  const first = run.des.periods.flatMap((list, line) => {
    const stop = list.find((period) => period.a > time && isStop(period) && period.b - period.a >= least);
    return stop ? [{ line, t: stop.a }] : [];
  });
  return first.sort((a, b) => a.t - b.t)[0] ?? null;
}

// ---- Moves and what waited ----
/** Where a move begins or ends: "rack", "store", "dock" or "truck OUT-D10". */
export const placeName = (place, m) =>
  ({ Store: MATERIALS[m].finished ? "rack" : "store", Dock: "dock" })[place] ?? "truck " + place;

/** What a forklift carried, and for whom: "for SO-6", "order PC330-D05-1" or "returned pallet 12". */
export const loadText = ({ sales, order, pno }, orderNo) =>
  sales ? "for " + sales.join(", ") : order ? "order " + orderNo(order) : "returned pallet " + pno;

/** Customer trucks that did not come. */
export const missedTrucks = (run, time = Infinity) =>
  pickupsAt(run, time).filter(({ state }) => state === "Missed");

/** One entry of `waits`: { title, detail }. */
export function waitText({ what, why, m, q, a, b }) {
  const goods = m == null ? "" : `${quantity(m, q)} ${MATERIAL_NAMES[m]}`;
  const lasted = b == null ? "not over by the end of D28" : duration(b - a);
  const span = `${shortTime(a)}, ${lasted}`;
  if (why === "The truck did not come") {
    return { title: `Truck ${what} did not come`, detail: shortTime(a) };
  }
  if (a === b) {
    const did = why === "The truck was full" ? "was full" : "left before it was loaded";
    return { title: `Truck ${what} ${did}`, detail: `${shortTime(a)} · ${goods} stayed on the dock` };
  }
  if (what === "Pack store") {
    return { title: "Packs waited in the rack: the dock was full", detail: `${span} · first ${goods}` };
  }
  const reason = why === "No free door" ? "waited for the door" : "found no free place in the store";
  return {
    title: `Truck ${what} ${reason}`,
    detail: span + (why === "No free door" || !goods ? "" : ` · ${goods}`),
  };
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
  const saved = (row) => money(Math.abs(euroGap(now.kpi.siteCost, row.kpi.siteCost)));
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
    const rack = MATERIALS[m].medicine.toLowerCase() + " packs";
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
