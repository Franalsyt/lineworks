// What must hold in every run, whatever the settings and decisions. Used by the random games.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { LINE_NAMES, MATERIALS } from "../src/engine/catalog.js";
import { costs } from "../src/engine/costs.js";
import { whyStopped } from "../src/engine/queue.js";
import { formatNumber, numbersFrom } from "../src/engine/util.js";

export const HOUR = 3600;
export const DAY = 24 * HOUR;
const WORK = ["Cleaning", "Setup", "Running"];
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 2e-3, `${text}: ${a} and ${b}`);

/** Repeatable random numbers, so a failing game can be played again from its number. */
export function dice(seed) {
  const next = numbersFrom(seed);
  const whole = (from, to) => from + Math.floor(next() * (to - from + 1));
  return {
    whole,
    chance: (share) => next() < share,
    pick: (...options) => options[whole(0, options.length - 1)],
    share: next,
  };
}

/** A fingerprint of everything that happened before `time`. */
export function past(run, time) {
  const hash = createHash("sha256");
  for (const event of run.des.events) {
    if (event.t < time) {
      hash.update(JSON.stringify(event));
    }
  }
  for (const { a, b, state, job } of run.des.periods.flat()) {
    if (a < time) {
      hash.update(JSON.stringify([a, Math.min(b, time), state, job]));
    }
  }
  if (run.des.moves) {
    hash.update(JSON.stringify(sitePast(run, time)));
  }
  const buffers = (run.buffers ?? []).filter(({ d }) => d * DAY + 6 * HOUR < time);
  if (buffers.length) {
    hash.update(JSON.stringify(buffers));
  }
  return hash.digest("hex");
}

/** What dock, trucks, forklifts and technicians did before `time`. What still lasted then is cut there. */
export function sitePast({ des: { moves, waits, doors, trucks }, repairs, rents }, time) {
  const begun = (list) => list.filter(({ a, t }) => (a ?? t) < time);
  const cut = (list, end) =>
    begun(list).map((entry) => ({ ...entry, [end]: Math.min(entry[end] ?? time, time) }));
  return {
    moves: begun(moves),
    waits: cut(waits, "b"),
    doors: cut(doors, "b"),
    trucks: cut(trucks, "out"),
    repairs: cut(cut(repairs, "b"), "start"),
    rents: begun(rents),
  };
}

function checkStock(run) {
  const last = run.snap.at(-1);
  run.des.series.forEach((events, m) => {
    const { name } = MATERIALS[m];
    let stock = 0;
    let quarantine = 0;
    for (const event of events) {
      stock += event.q;
      quarantine = event.inTest ?? quarantine;
      near(stock, event.after, `${name} is not the sum of its movements at ${event.t}`);
      assert.ok(event.after > -1e-5 && quarantine > -1e-5, `${name} is negative at ${event.t}`);
      // Places can be given back at this very time, after the packs have left.
      const limit = Math.max(...[event.t, event.t - 0.001].map((t) => run.des.limitAt(m, t) ?? Infinity));
      assert.ok(event.after + quarantine <= limit + 1e-5, `${name} is above its capacity at ${event.t}`);
    }
    near(stock, last.stock[m], name + " on the last day");
    if (run.batches) {
      const inBatches = run.batches.reduce((sum, batch) => sum + (batch.m === m ? batch.q : 0), 0);
      near(quarantine, inBatches, name + " in quarantine");
    }
  });
}

/** Orders: nothing arrives unplaced or runs unreleased, and each took exactly its components. */
function checkOrders(run) {
  const issued = new Map();
  const free = new Map(); // litres per batch the filler may use
  const batches = new Map((run.batches ?? []).map((batch) => [batch.id, batch]));
  for (const event of run.des.events) {
    if (event.why === "Batch released") {
      free.set(event.lot, (free.get(event.lot) ?? 0) + event.q);
    } else if (event.q > 0 && event.lot) {
      const order = run.orders[event.lot - 1];
      assert.ok(order.placed != null && order.placed <= event.t + 1e-6, order.no + " arrived unplaced");
    }
    if (event.why === "Component issue") {
      const key = event.lot + "/" + event.m;
      issued.set(key, (issued.get(key) ?? 0) - event.q);
    }
    for (const input of event.inputs ?? []) {
      if (batches.has(input.lot) && MATERIALS[input.m].level === 2) {
        free.set(input.lot, (free.get(input.lot) ?? 0) - input.q);
        assert.ok(free.get(input.lot) > -1e-3, batches.get(input.lot).no + " was used before its release");
      }
    }
  }
  const open = run.orders.filter((order) => order.dropped == null).map((order) => order.no);
  assert.equal(new Set(open).size, open.length, "an order number is used twice");
  for (const order of run.orders.filter(({ ops }) => ops)) {
    if (order.startAt != null) {
      assert.ok(order.placed != null && order.placed <= order.startAt + 1e-6, order.no + " ran unreleased");
    }
    if (order.issued) {
      for (const item of order.bom) {
        const planned = (item.q / order.q) * order.issued;
        near(issued.get(order.id + "/" + item.m) ?? 0, planned, order.no + " components");
      }
      if (order.finish != null) {
        near(order.posted, order.q, order.no + " finished short");
      }
    }
  }
}

/** Lines: one job in one place, and never more people or cleaning units at work than there are. */
function checkLines(run, configAt) {
  const lines = run.des.periods;
  for (const list of lines) {
    list.forEach((period, k) => {
      assert.ok(!k || period.a >= list[k - 1].b - 1e-6, "a line does two things at " + period.a);
    });
  }
  const moments = [...new Set(lines.flat().map(({ a }) => a))].sort((a, b) => a - b);
  const at = lines.map(() => 0);
  for (const t of moments) {
    const now = lines.map((list, line) => {
      while (list[at[line] + 1]?.a <= t) {
        at[line]++;
      }
      const period = list[at[line]];
      return period && period.a <= t && t < period.b - 1e-6 ? period : null;
    });
    const busy = now.map((period) => WORK.includes(period?.state));
    const jobs = now.filter((_, line) => busy[line]).map(({ job }) => job);
    assert.equal(new Set(jobs).size, jobs.length, "a job is on two lines at " + t);
    const { plant, site } = configAt(t);
    if (site) {
      const { limit, needs } = site.power;
      const kw = needs.reduce((all, need, line) => all + (busy[line] ? Math.min(need, limit) : 0), 0);
      assert.ok(kw <= limit, `the lines use ${kw} kW at ${t}, the limit is ${limit}`);
    }
    if (plant) {
      const people = plant.needs.reduce(
        (sum, need, line) => sum + (busy[line] ? Math.min(need, plant.crew) : 0),
        0,
      );
      assert.ok(people <= plant.crew, `${people} people work at ${t}, the crew is ${plant.crew}`);
      const cleaning = now.filter((period) => period?.state === "Cleaning").length;
      assert.ok(cleaning <= plant.cleaners, `${cleaning} lines clean at ${t}`);
    }
  }
}

/** Batches: tested for the full time, rejects counted once, and no half-filled batch stuck for good. */
function checkBatches(run, configAt, automatic) {
  if (!run.batches) {
    return;
  }
  const rejected = run.des.units.flat().reduce((sum, unit) => sum + (unit.rejected ? unit.q : 0), 0);
  near(rejected, run.kpi.rejected, "bottles rejected");
  for (const { no, log } of run.batches) {
    log.forEach(({ t, state }, k) => {
      const next = log[k + 1];
      if (state === "Testing" && ["Released", "Failed", "Rework"].includes(next?.state)) {
        const hours = configAt(t).quality.hours;
        assert.ok(
          next.t - t >= hours * HOUR - 1,
          `${no} was tested for ${(next.t - t) / HOUR} of ${hours} h`,
        );
      }
    });
  }
  // Two batches of one blend that are both half full, for more than a week, never get finished.
  for (const m of [2, 8]) {
    const stuck = run.batches.filter(
      ({ m: blend, log }) => blend === m && log.at(-1).state === "Filling" && log.at(-1).t < 19 * DAY,
    );
    assert.ok(!automatic || stuck.length < 2, stuck.map(({ no }) => no).join(" and ") + " lock the tank");
  }
}

const ms = (t) => Math.round(t * 1000);
const total = (list) => list.reduce((all, { q }) => all + q, 0);
const END = ms(28 * DAY);
const WAITS = ["No free place in the store", "No free door", "The dock is full"];
const EVENTS = ["The truck did not come", "The truck was full", "The truck left before it was loaded"];

/**
 * The site: forklifts, door, pallets and places are never used twice, and goods enter and leave the
 * stores only by forklift. Times are compared to a millisecond, because a move can start a millionth
 * of a second before another one ends.
 */
function checkSite(run, configAt) {
  const { moves, waits, doors, trucks, pickups, limit } = run.des;
  const { site } = configAt(0);
  const visits = new Map(trucks.map((truck) => [truck.no, truck]));
  assert.equal(visits.size, trucks.length, "two trucks have the same number");
  doors.forEach(({ no, a, b }, k) => {
    assert.ok(a < (b ?? Infinity) && (!k || a >= doors[k - 1].b), no + " shares the door at " + a);
  });
  for (const move of moves) {
    const name = "move " + move.no;
    const { m, q, a, b, from, to } = move;
    assert.ok(a < b && q > 0, name + " takes no time or moves nothing");
    assert.ok(q <= (site.pallet[m] || Math.ceil(limit[m] / 4)), name + " is more than a pallet");
    const hour = (a % DAY) / HOUR;
    assert.ok(
      hour >= site.hours[0] - 1e-6 && hour < site.hours[1],
      name + " starts while the dock is closed",
    );
    const outside = visits.get(from) ?? visits.get(to);
    const way = [from, to].map((place) => visits.get(place)?.kind ?? place).join(" to ");
    const ways = ["Store to Dock", "Dock to Outbound", "Inbound to Store", "Returns to Store"];
    assert.ok(ways.includes(way), `${name} goes from ${from} to ${to}`);
    if (outside) {
      const end = outside.kind === "Outbound" ? outside.t : outside.out;
      assert.ok(ms(a) >= ms(outside.in) && ms(b) <= ms(end), name + " is not while its truck is here");
      const there = doors.find(
        (visit) => visit.no === outside.no && visit.a <= a && a < (visit.b ?? Infinity),
      );
      assert.ok(there && ms(b) <= ms(there.b ?? Infinity), name + " is not while its truck is at the door");
      const customer = trucks.find(
        (visit) => visit.kind === "Outbound" && ms(visit.in) <= ms(a) && ms(a) < ms(visit.t),
      );
      assert.ok(!customer || customer === outside, name + " starts although " + customer?.no + " is waiting");
    }
    // Who else is under way when this one starts, itself included.
    const same = moves.filter((other) => ms(other.a) <= ms(a) && ms(a) < ms(other.b));
    const lifts = Math.max(...[a, a - 0.001].map((t) => configAt(t).site.forklifts));
    assert.ok(same.length <= lifts, `${same.length} moves at once with ${lifts} forklifts`);
    assert.equal(new Set(same.map(({ lift }) => lift)).size, same.length, name + " shares its forklift");
  }
  checkPlaces(run, moves);
  checkDeliveries(run, moves, visits);
  checkPallets(run, moves, visits, site);
  checkCustomers(run, moves, trucks);
  const open = new Map();
  for (const { a, b, what, m, why } of waits) {
    assert.ok(EVENTS.includes(why) ? a === b : WAITS.includes(why), what + " waits: " + why);
    assert.ok(a === b || b == null || a < b, what + " waits backwards at " + a);
    assert.ok(a >= (open.get(what) ?? 0) - 1e-6, what + " waits twice at " + a);
    open.set(what, b ?? Infinity);
    if (/^(IN|RET)-/.test(what)) {
      const taken = moves.filter((move) => move.from === what && move.m === m && ms(move.a) < ms(b ?? END));
      const brought = visits.get(what).items.filter((item) => item.m === m);
      assert.ok(total(brought) - total(taken) > 1e-3, what + " waits for goods that are in the store");
    }
  }
  checkRepairs(run, configAt);
  for (const { no, d, extra, state, leave } of pickups) {
    const missed = !extra && site.pickup.missed.includes(d);
    assert.equal(state, missed ? "Missed" : "Gone", no);
    assert.equal(visits.get(no)?.t, missed ? undefined : leave, no + " left at another time");
  }
}

/** A line stops for repair in time, does nothing meanwhile, and a technician works the full hours. */
function checkRepairs(run, configAt) {
  const { site } = configAt(0);
  const { repairs } = run;
  const isDownState = ({ state }) => ["Repair", "Service", "No technician"].includes(state);
  run.des.periods.forEach((list, line) => {
    const mine = repairs.filter((log) => log.line === line);
    for (const [k, { kind, a, start, b }] of mine.entries()) {
      const name = kind + " of line " + line + " at " + a;
      assert.ok(!k || a >= mine[k - 1].b, name + " begins during another one");
      assert.ok(start == null ? b == null : start >= a, name + " starts too early");
      for (const period of list.filter((entry) => entry.a < (b ?? Infinity) - 1e-6 && entry.b > a + 1e-6)) {
        const now = period.a < (start ?? Infinity) - 1e-6 ? "No technician" : kind;
        assert.ok([now, "Off shift"].includes(period.state), name + ": the line is " + period.state);
      }
      assert.ok(kind === "Repair" || start === a, name + " stops the line before a technician is free");
      if (start != null) {
        // Only the hours count in which the site is open.
        let hours = 0;
        for (let day = Math.floor(start / DAY); day < 28; day++) {
          if (day % 7 < 5 || run.capacity.some((shifts) => shifts[day] > 0)) {
            const [from, to] = site.hours.map((hour) => day * DAY + hour * HOUR);
            hours += Math.max(0, Math.min(to, b ?? 28 * DAY) - Math.max(from, start)) / HOUR;
          }
        }
        const hour = (start % DAY) / HOUR;
        assert.ok(
          hour >= site.hours[0] - 1e-6 && hour < site.hours[1],
          name + " starts while the site is closed",
        );
        const full = kind === "Repair" ? site.repair.hours : site.repair.service;
        assert.ok(
          b == null ? hours <= full + 1e-6 : Math.abs(hours - full) < 1e-6,
          name + ` takes ${hours} h`,
        );
        const same = repairs.filter(
          (log) => log.start != null && log.start <= start && start < (log.b ?? Infinity),
        );
        const teams = Math.max(...[start, start - 0.001].map((t) => configAt(t).site.repair.teams));
        assert.ok(same.length <= teams, `${same.length} repairs at once with ${teams} technicians`);
      }
    }
    const down = list.filter(isDownState);
    assert.ok(
      down.every(({ a, b }) => mine.some((log) => log.a <= a + 1e-6 && b <= (log.b ?? Infinity) + 1e-6)),
      "line " + line + " is down without a repair",
    );
    // Running hours since the last repair, unit by unit.
    const after = site.repair.after[line];
    const stops = (configAt(0).world?.stops ?? []).filter((stop) => stop.line === line);
    /** The world broke this line, and since its last repair. */
    const isBroken = (log) => stops.some(({ t }) => t <= log.a && t >= (mine[mine.indexOf(log) - 1]?.b ?? 0));
    const units = new Map();
    for (const { state, part, a, b } of list) {
      if (state === "Running") {
        const unit = units.get(part) ?? { a, hours: 0 };
        unit.hours += (b - a) / HOUR;
        units.set(part, unit);
      }
    }
    for (const { a } of mine) {
      for (const unit of run.des.units.flat().filter((made) => made.line === line && made.begin < a - 1e-6)) {
        const isLast = unit.j.ops.length === 1 && !unit.j.ops[0].wait && !unit.rejected;
        const free = isLast ? (unit.enter ?? unit.out) : unit.done;
        assert.ok(free <= a + 1e-6, `line ${line} stops at ${a} with a unit on it`);
      }
    }
    let worn = 0;
    const done = [...mine];
    for (const { a, hours } of [...units.values(), { a: Infinity, hours: 0 }]) {
      for (; done.length && done[0].a <= a + 1e-6; done.shift()) {
        const isWorn = after > 0 && worn > after - 1e-5;
        assert.ok(
          done[0].kind === "Service" || isWorn || isBroken(done[0]),
          `line ${line} broke after ${worn} h`,
        );
        worn = 0;
      }
      assert.ok(!after || a === Infinity || worn < after, `line ${line} ran on after ${worn} h`);
      worn += hours;
    }
  });
}

/** A pallet goes to the dock once and to a truck once; dock and trucks never hold more than fits. */
function checkPallets(run, moves, visits, site) {
  const toDock = new Map(moves.filter(({ to }) => to === "Dock").map((move) => [move.pno, move]));
  const loaded = moves.filter(({ from }) => from === "Dock");
  assert.equal(new Set(loaded.map(({ pno }) => pno)).size, loaded.length, "a pallet is loaded twice");
  for (const { pno, a, m, q, sales } of loaded) {
    const { b, ...pallet } = toDock.get(pno);
    assert.ok(ms(b) <= ms(a), `pallet ${pno} is loaded before it is on the dock`);
    assert.deepEqual([pallet.m, pallet.q, pallet.sales], [m, q, sales], `pallet ${pno} changed`);
  }
  // Its place on the dock is taken from the start of one move to the start of the other.
  const steps = [...[...toDock.values()].map(({ a }) => [ms(a), 1]), ...loaded.map(({ a }) => [ms(a), -1])];
  let used = 0;
  for (const [t, more] of steps.sort((x, y) => x[0] - y[0] || x[1] - y[1])) {
    used += more;
    assert.ok(used >= 0 && used <= site.lanes, `${used} pallets on the dock at ${t / 1000}`);
  }
  for (const { no, load } of run.des.pickups) {
    const mine = loaded.filter(({ to }) => to === no);
    assert.ok(mine.length <= site.pickup.room, no + " holds too many pallets");
    assert.deepEqual(
      load,
      mine.map(({ pno }) => pno),
      no + " holds other pallets than were loaded",
    );
    const items = visits.get(no)?.items ?? [];
    for (const m of [0, 6]) {
      const of = (list) => total(list.filter((entry) => entry.m === m));
      near(of(items), of(mine), no + " holds other packs than were loaded");
    }
    for (const { q, src } of items) {
      near(total(src), q, no + " does not know its lots");
    }
  }
}

/** A customer order is open, on the dock, on the road or with the customer, and in one place only. */
function checkCustomers(run, moves, trucks) {
  const items = trucks.flatMap(({ kind, arrive, items: list }) =>
    kind === "Outbound" ? list.map((item) => ({ ...item, day: Math.floor(arrive / DAY) })) : [],
  );
  const gone = new Set(moves.filter(({ from }) => from === "Dock").map(({ pno }) => pno));
  // A pallet that is being loaded at the end cannot exist: D28 is a Sunday.
  const dock = moves.filter(({ to, pno }) => to === "Dock" && !gone.has(pno));
  for (const m of [0, 6]) {
    const of = (list) => total(list.filter((entry) => entry.m === m));
    const open = run.sales.filter((sale) => sale.m === m).map(({ q, left }) => ({ q: q - left }));
    near(total(open), of(items) + of(dock), MATERIALS[m].name + " picked");
  }
  // Every evening: what was picked and has not left yet is on the dock, or on a truck that is still here.
  run.snap.forEach(({ dock: evening }, d) => {
    const end = ms((d + 1) * DAY);
    const picked = moves.filter(({ to, a }) => to === "Dock" && ms(a) < end);
    const left = trucks.filter(({ kind, t }) => kind === "Outbound" && ms(t) < end);
    for (const m of [0, 6]) {
      const of = (list) => total(list.filter((entry) => entry.m === m));
      near(evening[m], of(picked) - of(left.flatMap(({ items: list }) => list)), "dock on day " + d);
    }
  });
  let onTime = 0;
  let late = 0;
  let missing = 0;
  for (const sale of run.sales) {
    const mine = items.filter((item) => item.sale === sale.id);
    const there = mine.filter(({ day }) => day < 28);
    const waits = sale.q - sale.left - total(mine);
    assert.ok(waits > -2e-3, sale.id + " left the site without being picked");
    assert.ok(waits < 2e-3 || dock.some(({ sales }) => sales.includes(sale.id)), sale.id + " lost packs");
    near(sale.arrived ?? 0, total(there), sale.id + " arrived");
    near(sale.onTime ?? 0, total(there.filter(({ day }) => day <= sale.d)), sale.id + " on time");
    near(sale.late, sale.q - (sale.onTime ?? 0), sale.id + " late");
    const done = sale.q - (sale.arrived ?? 0) < 1e-3;
    assert.equal(sale.finished != null, done, sale.id + " is finished too early or too late");
    assert.ok(
      !done || sale.finished >= Math.max(...there.map(({ day }) => day)),
      sale.id + " finished before",
    );
    onTime += sale.onTime ?? 0;
    late += sale.late;
    missing += sale.q - (sale.arrived ?? 0);
  }
  near(run.kpi.ontime, onTime, "packs on time");
  near(run.kpi.late, late, "late packs");
  near(run.kpi.backlog, missing, "packs not delivered");
  near(run.kpi.delivered, total(items.filter(({ day }) => day < 28)), "packs delivered");
}

/** Stock, quarantine and what a forklift is bringing never exceed a store with its rented places. */
function checkPlaces(run, moves) {
  run.des.series.forEach((events, m) => {
    const into = moves.filter((move) => move.m === m && move.to === "Store");
    const steps = [
      ...run.rents.filter((rent) => rent.m === m).map(({ t, q }) => ({ t: ms(t), rented: q })),
      ...events.map(({ t, after, inTest }) => ({ t: ms(t), after, inTest })),
      ...into.map(({ a, q }) => ({ t: ms(a), coming: q })),
      ...into.map(({ b, q }) => ({ t: ms(b), coming: -q })),
    ].sort((x, y) => x.t - y.t);
    let [stock, tested, coming, places] = [0, 0, 0, 0];
    steps.forEach(({ t, after, inTest, rented, coming: more = 0 }, k) => {
      places = rented ?? places;
      stock = after ?? stock;
      tested = inTest ?? tested;
      coming += more;
      if (steps[k + 1]?.t !== t) {
        const all = stock + tested + coming;
        assert.ok(
          all <= run.des.limit[m] + places + 1e-5,
          `${all} in the store of ${MATERIALS[m].name} at ${t / 1000}`,
        );
      }
    });
  });
}

/**
 * Goods enter and leave the stores by the moves alone, with the same quantity at the same time. A
 * delivery is finished when all its pieces are in.
 */
function checkDeliveries(run, moves, visits) {
  /** Quantities per material, time and what they belong to. */
  const add = (list, key) => {
    const sums = {};
    for (const entry of list) {
      sums[key(entry)] = Math.round(((sums[key(entry)] ?? 0) + Math.abs(entry.q)) * 1e3) / 1e3;
    }
    return sums;
  };
  const buys = (order) => order && !order.ops && order.kind !== "Quality release";
  const bought = run.des.events.filter(
    ({ q, lot, m, why }) =>
      q > 0 && lot && why !== "Returned" && buys(run.orders[lot - 1]) && run.orders[lot - 1].m === m,
  );
  const ended = moves.filter(({ b, to }) => to === "Store" && ms(b) < END);
  const from = (kind) => ended.filter((move) => visits.get(move.from).kind === kind);
  assert.deepEqual(
    add(bought, ({ m, t, lot }) => [m, ms(t), lot]),
    add(from("Inbound"), ({ m, b, order }) => [m, ms(b), order]),
    "stock and forklifts do not agree on what came in",
  );
  assert.deepEqual(
    add(
      run.des.events.filter(({ why }) => why === "Returned"),
      ({ m, t, ref }) => [m, ms(t), ref],
    ),
    add(from("Returns"), ({ m, b, from: no }) => [m, ms(b), no]),
    "stock and forklifts do not agree on what came back",
  );
  assert.deepEqual(
    add(
      run.des.events.filter(({ why }) => why === "To the dock"),
      ({ m, t }) => [m, ms(t)],
    ),
    add(
      moves.filter(({ to }) => to === "Dock"),
      ({ m, a }) => [m, ms(a)],
    ),
    "stock and forklifts do not agree on what was picked",
  );
  near(run.kpi.returned, total(from("Returns")), "packs returned");
  for (const order of run.orders.filter(buys)) {
    const pieces = bought.filter(({ lot }) => lot === order.id);
    const inside = total(pieces);
    pieces.forEach(({ index }, k) => near(index, total(pieces.slice(0, k)), order.no + " piece " + k));
    near(inside, order.posted ?? 0, order.no + " in the store");
    assert.ok(inside <= order.q + 1e-6, order.no + " came in twice");
    assert.ok(order.finish == null || order.finishAt === pieces.at(-1).t, order.no + " was not all in yet");
    assert.equal(
      order.finish != null,
      inside > order.q - 1e-6,
      order.no + " is finished too early or too late",
    );
  }
  for (const { no, kind, items, out } of visits.values()) {
    if (kind !== "Outbound") {
      const left = total(items) - total(moves.filter((move) => move.from === no && ms(move.b) < END));
      assert.equal(out < Infinity, left < 1e-3, no + " left with goods, or stayed empty");
    }
  }
}

/** Lines, days, and orders with the rest are three ways to add up the same costs. */
function checkCosts(run) {
  const { lines, days, orders, rest, total: all } = costs(run);
  const add = (list) => list.reduce((sum, n) => sum + n, 0);
  const line = Object.fromEntries(lines.map(({ key, amount }) => [key, amount]));
  assert.ok([...lines.map(({ amount }) => amount), ...days, all].every(Number.isFinite), "a cost is missing");
  near(add(Object.values(line)), all, "lines and total");
  near(add(days), all, "days and total");
  near(run.kpi.siteCost, all, "the key figure and the bill");
  const own = (key) => add(orders.map((order) => order[key]));
  near(own("total") + rest, all, "orders, rest and total");
  near(own("energy"), line.energy, "energy of the orders");
  // Packs bought ready to sell belong to no order.
  const sold = run.des.events.filter(({ why }) => why === "To the dock").flatMap(({ inputs }) => inputs);
  const isMade = ({ lot }) => !lot || run.orders[lot - 1].ops;
  if (sold.every(isMade)) {
    near(own("materials"), line.materials, "materials of the orders");
  }
  assert.ok(
    orders.every((order) => order.no && order.standard > 0),
    "an order without a standard",
  );
}

/** The explanation of a blocked line names only what the records of that moment show. */
function checkReasons(run) {
  const { periods, pickups, moves, siteAt, limitAt } = run.des;
  const { lanes, pickup } = run.config.site;
  periods.forEach((list, line) => {
    const stops = list.filter(({ state }) => state === "Blocked");
    for (const { a, b } of stops.filter((_, k) => k % Math.ceil(stops.length / 6) === 0)) {
      const t = (a + b) / 2;
      const steps = whyStopped(run, line, t);
      const text = steps.map((step) => step.text).join(" ");
      const name = `line ${line} at ${t}: ${text}`;
      assert.ok(steps.length > 1 && steps.length <= 12 && !/undefined|null|NaN|Infinity/.test(text), name);
      assert.ok(steps[0].text.startsWith(LINE_NAMES[line] + " has been blocked since D"), name);
      assert.doesNotMatch(steps.at(-1).text, /has been (blocked|full)/, name);
      for (const { t: since, place, text: said } of steps) {
        const truck = pickups.find(({ no }) => no === place);
        assert.ok(since <= t || (truck?.come === since && /^The next truck/.test(said)), name);
        const store = MATERIALS.findIndex(
          ({ flavour, level }) =>
            place === flavour + [" rack", " bottle rack", " tank"][level] && /full since/.test(said),
        );
        if (store >= 0) {
          const inside = run.des.stockAt(store, t) + (run.des.at(t).quarantine[store] ?? 0);
          assert.ok(inside > limitAt(store, t) - (MATERIALS[store].cycle ?? 1), name);
        }
        if (place === "Dock" && /full since/.test(said)) {
          const coming = moves.filter((move) => move.to === "Dock" && move.a <= t && t < move.b);
          assert.equal(siteAt(t).dock.length + coming.length, lanes, name);
        }
        if (/did not come/.test(said)) {
          assert.ok(truck.state === "Missed" && truck.come <= t, name);
          const later = pickups.filter(
            ({ load, come, leave }) => load.length && come > truck.come && leave <= t,
          );
          assert.deepEqual(later, [], name);
        }
        assert.ok(!/was full/.test(said) || truck.load.length === pickup.room, name);
      }
    }
  });
}

/**
 * What the world brought: every customer order came in at its time and never sooner, a supplier who
 * stopped delivered nothing until the day after, and every breakdown led to one repair.
 */
function checkWorld(run, { sales, gaps, stops }) {
  const { moves, trucks } = run.des;
  const byId = (list) => new Map(list.map((sale) => [sale.id, sale]));
  const heard = run.sales.filter(({ id }) => id.startsWith("SO-W"));
  assert.deepEqual(
    byId(heard.map(({ id, known: t, m, d, q, c }) => ({ id, t, m, d, q, ...(c !== undefined && { c }) }))),
    byId(sales),
    "other customer orders than the world has",
  );
  const knownFrom = new Map(sales.map(({ id, t }) => [id, t]));
  for (const { no, a, sales: ids = [] } of moves) {
    assert.ok(
      ids.every((id) => !(knownFrom.get(id) > a)),
      "move " + no + " is for an order that had not come in",
    );
  }
  for (const { t } of sales) {
    assert.ok(
      run.versions.some((version) => version.t === t && version.why === "New customer orders"),
      "no new plan at " + t,
    );
  }
  const isInGap = ({ m, vendor }, day) =>
    gaps.some((gap) => gap.m === m && gap.v === (vendor ?? 0) && day >= gap.d && day < gap.d + gap.days);
  for (const { t, items } of trucks.filter(({ kind }) => kind === "Inbound")) {
    for (const { id } of items) {
      const order = run.orders[id - 1];
      assert.ok(!isInGap(order, Math.floor(t / DAY)), order.no + " came while its supplier stood still");
    }
  }
  const bought = ({ ops, invalid, placed, dropped, kind }) =>
    !ops && !invalid && placed != null && dropped == null && kind !== "Quality release";
  for (const order of run.orders.filter(bought)) {
    let day = order.arrival;
    while (isInGap(order, day)) {
      day++;
    }
    const came = order.docked == null ? 28 : Math.floor(order.docked / DAY);
    assert.equal(came, Math.min(day, 28), order.no + " came on another day");
  }
  for (const { line, t } of stops) {
    const mine = run.repairs.filter((log) => log.line === line);
    // It stops at the end of the unit it is on, which can take until the next shift or, blocked, longer.
    assert.ok(
      mine.some(({ a, b }) => a >= t || (b ?? Infinity) >= t) || !hasStood(run, line, t),
      "line " + line + " did not break down at " + t,
    );
  }
}

/** Buffers: looked at once every morning, and each order brings the flow up to the top. */
function checkBuffers(run, configAt) {
  const rows = [...(run.buffers ?? [])];
  for (let d = 0; d < 28; d++) {
    const morning = d * DAY + Math.min(6, ...run.capacity.map((hours) => 24 - hours[d])) * HOUR;
    configAt(morning - 0.001).mats.forEach((mat, m) => {
      if (mat.mrp !== "DD") {
        return;
      }
      const row = rows.shift();
      const name = `${MATERIALS[m].name} on day ${d}`;
      assert.deepEqual([row?.d, row?.m], [d, m], "no buffer row for " + name);
      const { use, factor, spread, cycle } = mat.buffer;
      const leads = mat.vendors.filter(({ allowed }) => allowed).map(({ lead }) => lead);
      const lead = Math.max(1, ...(mat.usePIR ? leads : [mat.lead]));
      const base = use * lead * factor;
      const green = Math.max(base, use * cycle, mat.lot === "FX" ? mat.size : 0);
      const isUp = (zone, exact) => zone > exact - 1e-5 && zone < exact + 1;
      assert.ok(isUp(row.red, base * (1 + spread)) && isUp(row.yellow, use * lead), name + ": red or yellow");
      assert.ok(isUp(row.green, green), name + ": green");
      assert.ok(row.demand >= 0 && row.open >= 0 && row.onHand >= 0, name + ": below zero");
      // Rejected orders count too: the player does not want them again.
      assert.ok(row.flow >= row.onHand + row.open - row.demand - 1e-3, name + ": flow");
      const text = `Buffer: flow ${formatNumber(row.flow)} is`;
      const ordered = run.orders.filter(
        (order) => order.m === m && Math.abs(order.made - morning) < 1 && order.why?.startsWith(text),
      );
      const missing = row.red + row.yellow + row.green - row.flow;
      const qty = ordered.reduce((sum, order) => sum + order.q, 0);
      if (row.flow <= row.red + row.yellow) {
        const lot = mat.lot === "FX" ? mat.size : 1;
        assert.ok(qty > missing - 1e-3 && qty < missing + lot + 1e-3, `${name}: ${qty} for ${missing}`);
      } else {
        assert.equal(qty, 0, name + ": ordered above yellow");
      }
    });
  }
  assert.deepEqual(rows, [], "buffer rows of materials without a buffer");
}

/** Did the line ever have no unit on it after `t`? */
const hasStood = (run, line, t) =>
  run.des.periods[line].some(({ a, state }) => a > t && ["Idle", "Starved"].includes(state));

/** automatic: nothing waits for the player. */
export function checkRun(run, configAt, automatic = false) {
  checkBatches(run, configAt, automatic);
  checkStock(run);
  checkOrders(run);
  checkLines(run, configAt);
  if (configAt(0).site) {
    checkSite(run, configAt);
    checkCosts(run);
    checkReasons(run);
  }
  checkBuffers(run, configAt);
  if (configAt(0).world) {
    checkWorld(run, configAt(0).world);
  }
  for (const sale of run.sales) {
    assert.ok(sale.left > -1e-6 && sale.left <= sale.q + 1e-6, sale.id + " shipped more than ordered");
  }
}
