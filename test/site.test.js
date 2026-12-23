// Stage 5: the site around the lines. Deliveries wait in the yard until a forklift can store them, and
// packs go over the dock and by truck to the customers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decisionsUntil, orderStatus, prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { DAY, HOUR, checkRun, past, sitePast } from "./checks.js";
import { siteOpening } from "./helpers.js";

const TEN = 2 * DAY + 10 * HOUR;
const BOTTLES = 4;

/** A small store for empty bottles, so that trucks cannot unload at once. */
const smallStore = ({ limits }) => (limits[BOTTLES] = 3000);
/** Runs a game and checks every rule of the factory and the site. */
function play(opening, options) {
  const run = runFactory(opening, options);
  checkRun(run, () => run.config);
  return run;
}
/** An opening whose only bought bottles are one delivery of `qty` on day `d`. */
const oneDelivery = (d, qty, change = () => {}) =>
  siteOpening((config) => {
    config.orders = [{ type: 3, m: BOTTLES, d, q: qty, locked: true }];
    config.site.pickup.missed = [];
    config.mats.forEach((mat) => Object.assign(mat, { ss: 0, quality: 0 }));
    change(config);
  });

test("opening stock has to fit in its store", () => {
  assert.throws(
    () => siteOpening(({ mats }) => (mats[4].stock = 4801)),
    /^Error: The opening stock of Empty bottle does not fit in its store\. Enter 4,800 or less\.$/,
  );
  assert.ok(siteOpening(({ mats }) => (mats[4].stock = 4800)));
});

test("a replan may change the forklifts and technicians, and nothing else about the site", () => {
  const replan = (change) =>
    runFactory(siteOpening(), { decisions: [{ t: TEN, type: "replan", config: siteOpening(change) }] });
  const more = replan(({ site }) => {
    site.forklifts = 2;
    site.repair.teams = 2;
  });
  assert.equal(more.config.site.forklifts, 2);
  assert.deepEqual(more.staff, [
    { t: 0, crew: 6, forklifts: 1, teams: 1 },
    { t: TEN, crew: 6, forklifts: 2, teams: 2 },
  ]);
  assert.equal(replan(({ mats }) => (mats[0].ss = 31)).staff.length, 1);
  const fixed = {
    "a truck hour": ({ site }) => (site.pickup.come = 14),
    "a missed truck": ({ site }) => (site.pickup.missed = [9]),
    "a dock place": ({ site }) => site.lanes++,
    "the power": ({ site }) => (site.power.limit = 100),
    "a price": ({ site }) => (site.rates.truck = 0),
    "a length of repair": ({ site }) => (site.repair.hours = 2),
    "no site at all": (config) => delete config.site,
  };
  for (const [name, change] of Object.entries(fixed)) {
    assert.throws(
      () => replan(change),
      /^Error: Trucks, dock, power and prices are fixed once the plant runs\. Run MRP from day 1 to change it\.$/,
      name,
    );
  }
});

test("without a site a run has nothing of it", () => {
  const { des, captured } = runFactory(prepareConfig(createScenario(6)), { capture: [TEN] });
  assert.ok(!("moves" in des) && !("waits" in des) && !("site" in captured[0].state));
  assert.ok(des.trucks.every((truck) => !("no" in truck)));
});

test("a delivery becomes stock pallet by pallet, only when the forklift has brought it in", () => {
  const run = play(oneDelivery(2, 1500));
  const six = 2 * DAY + 6 * HOUR;
  assert.deepEqual(
    run.des.moves.map(({ a, b, m, q, from, to }) => [(a - six) / 60, (b - six) / 60, m, q, from, to]),
    [
      [0, 6, BOTTLES, 600, "IN-D03", "Store"],
      [6, 12, BOTTLES, 600, "IN-D03", "Store"],
      [12, 18, BOTTLES, 300, "IN-D03", "Store"],
    ],
  );
  const stock = (minutes) => run.des.stockAt(BOTTLES, six + minutes * 60);
  assert.deepEqual([0, 5.9, 6, 12, 18].map(stock), [2350, 2350, 2950, 3550, 3850]);
  const truck = run.des.trucks.find(({ kind }) => kind === "Inbound");
  assert.deepEqual([truck.no, truck.in, truck.out], ["IN-D03", six, six + 18 * 60]);
  const order = run.orders.find(({ vendor, m, finishAt }) => m === BOTTLES && finishAt);
  assert.equal(order.docked, six);
  assert.equal(order.finishAt, six + 18 * 60);
  assert.equal(orderStatus(order, six + 15 * 60), "Unloading");
});

test("two forklifts bring two pallets at once, also when the second one comes with a replan", () => {
  const starts = (run) => run.des.moves.map(({ a, lift }) => [(a % DAY) / 60 - 360, lift]);
  const both = oneDelivery(2, 2400, ({ site }) => (site.forklifts = 2));
  assert.deepEqual(starts(play(both)), [
    [0, 0],
    [0, 1],
    [6, 0],
    [6, 1],
  ]);
  const opening = oneDelivery(2, 2400);
  const config = structuredClone(opening);
  config.site.forklifts = 2;
  const t = 2 * DAY + 6 * HOUR + 8 * 60; // in the middle of the second move
  const late = runFactory(opening, { decisions: [{ t, type: "replan", config }], capture: [t + 420] });
  assert.deepEqual(starts(late), [
    [0, 0],
    [6, 0],
    [8, 1],
    [12, 0],
  ]);
  checkRun(late, (time) => (time < t ? opening : config));
  // Seven minutes later the third pallet is in and the fourth, the last one, is still on its way.
  const { order } = late.captured[0].state.orders.find(({ order: { m, posted } }) => m === BOTTLES && posted);
  assert.deepEqual([order.posted, order.finish], [1800, null]);
});

test("trucks get the door in order of arrival, and only when the one before has finished", () => {
  const config = oneDelivery(5, 1200, ({ site, orders }) => {
    site.forklifts = 2;
    site.pallet[BOTTLES] = 1200;
    orders.push({ type: 3, m: BOTTLES, d: 6, q: 600, locked: true });
  });
  const run = play(config); // both come on the weekend and wait for Monday
  const six = 7 * DAY + 6 * HOUR;
  assert.deepEqual(
    run.des.moves.map(({ a, from }) => [(a - six) / 60, from]),
    [
      [0, "IN-D06"],
      [6, "IN-D07"],
    ],
  );
  assert.deepEqual(run.des.waits, [
    { a: six, b: six + 360, what: "IN-D07", m: BOTTLES, q: 600, why: "No free door" },
  ]);
});

test("a reservation takes its goods from the first pallet that is in", () => {
  const run = play(
    oneDelivery(2, 1200, ({ mats, orders }) => {
      mats[BOTTLES].stock = 0;
      orders.push({ type: 2, m: BOTTLES, d: 1, q: 180, locked: true });
    }),
  );
  const [first] = run.des.events.filter(({ why }) => why === "Reserved");
  assert.deepEqual([first.t, first.q], [2 * DAY + 6 * HOUR + 360, -180]);
});

test("goods without a place stay on their truck, with the reason, and come in later", () => {
  const run = play(siteOpening(smallStore));
  const full = run.des.waits.filter(({ m, b, why }) => m === BOTTLES && b && why.includes("No free place"));
  assert.ok(full.filter(({ a, b }) => b - a > HOUR).length > 4);
  for (const { what, a, b } of full) {
    const truck = run.des.trucks.find(({ no }) => no === what);
    assert.ok(truck.in <= a && b < truck.out, what);
    // The place is used as soon as it is free, or another reason follows at once.
    const next = run.des.moves.find((move) => move.from === what && move.a >= b - 1e-6);
    const then = run.des.waits.find((wait) => wait.what === what && wait.a === b);
    assert.ok(then ? then.why === "No free door" : Math.abs(next.a - b) < 1e-3, what);
  }
  // One truck cannot unload, so the next one gets the door and takes its other goods in.
  const [stuck, other] = ["IN-D10", "IN-D11"].map((no) => run.des.trucks.find((truck) => truck.no === no));
  assert.ok(other.in < stuck.out);
  assert.ok(run.des.moves.some(({ from, a }) => from === other.no && a < stuck.out));
  assert.ok(run.des.waits.length < 60, "only changes are recorded");
});

test("a place that comes free at the same moment is no wait", () => {
  const run = play(
    oneDelivery(0, 600, ({ mats, orders, limits }) => {
      Object.assign(mats[1], { stock: 0, make: 0 });
      mats[1].versions[0].ops[0].setup = 0;
      mats[BOTTLES].stock = limits[BOTTLES] - 599; // the filler takes the bottle that is in the way
      orders.push({ type: 7, m: 1, d: 0, q: 300, locked: true });
    }),
  );
  assert.equal(run.des.moves[0].a, 6 * HOUR);
  assert.deepEqual(run.des.waits, []);
});

test("trucks unload only while the site is open", () => {
  const first = (config) => runFactory(config).des.moves[0].a / HOUR;
  assert.equal(first(oneDelivery(5, 600)), 7 * 24 + 6); // Saturday: on Monday
  const weekend = ({ shifts }) => (shifts[1].weekend = true);
  assert.equal(first(oneDelivery(5, 600, weekend)), 5 * 24 + 6);
  const late = ({ site }) => (site.hours = [8, 18]);
  assert.equal(first(oneDelivery(2, 600, late)), 2 * 24 + 8);
});

test("goods without a pallet size come in a quarter of their store at a time", () => {
  const buy = ({ mats }) => Object.assign(mats[1], { source: "X", buy: true });
  const run = play(siteOpening(buy));
  const bottles = run.des.moves.filter(({ m }) => m === 1);
  assert.ok(bottles.length && bottles.every(({ q }) => q <= 180));
  assert.ok(run.kpi.packed > 1000);
});

test("by hand: a purchase that is not placed never reaches the yard", () => {
  const opening = siteOpening((config) => (config.manual = { buy: true, make: true }));
  const idle = play(opening);
  const unplaced = idle.orders.filter(({ vendor, placed }) => vendor != null && placed == null);
  assert.ok(unplaced.length && idle.des.moves.length); // the fixed purchases are placed already
  const seen = (run) => new Set(run.des.trucks.flatMap(({ items }) => items.map(({ id }) => id)));
  const orders = unplaced.slice(0, 1).map(({ no }) => no);
  const run = play(opening, { decisions: [{ t: 0, type: "place", orders }] });
  const lots = (list, run) => list.filter(({ id }) => seen(run).has(id)).map(({ no }) => no);
  assert.deepEqual(lots(unplaced, idle), []);
  assert.deepEqual(
    lots(
      run.orders.filter(({ no }) => unplaced.some((order) => order.no === no)),
      run,
    ),
    orders,
  );
  assert.ok(run.orders.every(({ ops, placed, startAt }) => !ops || placed != null || startAt == null));
});

test("a replan leaves the past of the site as it was", () => {
  const opening = siteOpening();
  const before = runFactory(opening);
  // During a move, with a truck waiting for a place, and at night.
  for (const t of [4 * DAY + 6 * HOUR + 200, 9 * DAY + 11 * HOUR, 16 * DAY + 2 * HOUR]) {
    const config = structuredClone(opening);
    Object.assign(config.site, { forklifts: 3 });
    config.orders.push({ type: 0, m: 0, d: 20, q: 300, locked: true });
    const decisions = [{ t, type: "replan", config: prepareConfig(config) }];
    const after = runFactory(opening, { decisions });
    assert.equal(past(after, t), past(before, t));
    assert.deepEqual(sitePast(after, t), sitePast(before, t));
    assert.notDeepEqual(after.des.moves, before.des.moves);
    checkRun(after, (time) => (time < t ? opening : config));
  }
});

test("a checkpoint in the middle of a move gives back the same state and the same future", () => {
  const opening = siteOpening(smallStore);
  const config = structuredClone(opening);
  config.site.forklifts = 2;
  const decisions = [{ t: 9 * DAY + 11 * HOUR, type: "replan", config }];
  const original = runFactory(opening, { decisions });
  const { a } = original.des.moves.find(({ from }) => from === "IN-D11");
  const waiting = original.des.waits.find(({ what, b }) => what === "IN-D10" && b > a);
  const t = a + 100;
  assert.ok(waiting.a < t);
  const [first, second] = [decisions, decisionsUntil(decisions, t)].map((list) => {
    const saved = JSON.parse(JSON.stringify({ opening, list }));
    return runFactory(saved.opening, { decisions: saved.list, capture: [t] });
  });
  const { state, fingerprint } = first.captured[0];
  assert.equal(second.captured[0].fingerprint, fingerprint);
  assert.equal(state.site.active.length, 2);
  assert.ok(state.site.vehicles.length >= 2 && state.site.incoming.some((q) => q > 0));
  assert.deepEqual(second.des.moves, original.des.moves);
  assert.equal(past(second, 28 * DAY), past(original, 28 * DAY));
});

/** Nothing but these customer orders, [day, packs], for orange packs that are in the rack already. */
const onlySales = (stock, sales, change = () => {}) =>
  siteOpening((config) => {
    config.orders = sales.map(([d, q]) => ({ type: 0, m: 0, d, q, locked: true }));
    config.mats.forEach((mat) => Object.assign(mat, { ss: 0, quality: 0 }));
    config.mats[0].stock = stock;
    config.site.pickup.missed = [];
    config.site.returns.every = 0;
    change(config);
  });
const clock = (t) => [Math.floor(t / DAY) + 1, Math.round((t % DAY) / 60) / 60];
const at = (day, hour) => (day - 1) * DAY + hour * HOUR;
/** Moves as [day, hour, quantity, from, to]. */
const trips = (run) => run.des.moves.map(({ a, q, from, to }) => [...clock(a), q, from, to]);

test("an order goes from the rack to the dock, onto the truck and to the customer", () => {
  const run = play(onlySales(150, [[1, 100]]));
  assert.deepEqual(trips(run), [
    [1, 6, 40, "Store", "Dock"],
    [1, 6.1, 40, "Store", "Dock"],
    [1, 6.2, 20, "Store", "Dock"],
    [1, 15, 40, "Dock", "OUT-D01"],
    [1, 15.1, 40, "Dock", "OUT-D01"],
    [1, 15.2, 20, "Dock", "OUT-D01"],
  ]);
  // Out of the stock when the forklift takes them, with the customer three hours after the truck left.
  const stock = (hour) => run.des.stockAt(0, at(1, hour));
  assert.deepEqual([5.9, 6, 6.1, 6.2, 17].map(stock), [150, 110, 70, 50, 50]);
  const [truck] = run.des.trucks;
  assert.deepEqual([truck.no, clock(truck.in), clock(truck.t)], ["OUT-D01", [1, 15], [1, 16.5]]);
  assert.deepEqual(clock(truck.arrive), [1, 19.5]);
  assert.deepEqual([truck.items[0].q, truck.items[0].d, truck.extra], [40, 1, false]);
  const [sale] = run.sales;
  assert.deepEqual([sale.left, sale.arrived, sale.onTime, sale.late, sale.finished], [0, 100, 100, 0, 0]);
  const shipped = run.des.events.filter(({ why }) => why === "Shipped");
  assert.deepEqual([...new Set(shipped.map(({ t, q }) => [t, q].join()))], [at(1, 16.5) + ",0"]);
  const day = run.snap[0];
  assert.deepEqual([day.delivered, day.ontime, day.late, day.backlog, day.dock[0]], [100, 100, 0, 0, 0]);
  assert.equal(run.kpi.service, 100);
  assert.equal(run.kpi.trucks, 20); // empty ones come too
});

test("what stands where can be read at any time", () => {
  const { des } = play(onlySales(150, [[1, 100]]));
  const places = (hour) => {
    const { dock, lifts, door, yard } = des.siteAt(at(1, hour));
    return [dock.map(({ no }) => no), lifts.map((move) => move?.pno ?? null), door, yard];
  };
  assert.deepEqual(places(5), [[], [null], null, []]);
  assert.deepEqual(places(6.15), [[1], [2], null, []]);
  assert.deepEqual(places(12), [[1, 2, 3], [null], null, []]);
  assert.deepEqual(places(15.15), [[3], [2], "OUT-D01", []]);
  assert.deepEqual(places(16.4), [[], [null], "OUT-D01", []]);
  assert.equal(des.at(at(1, 16.4)).truck.no, "OUT-D01");
  assert.equal(des.at(at(1, 16.55)).truck.no, "OUT-D01"); // it is driving away
  assert.equal(des.at(at(1, 17)).truck, undefined);
});

test("goods that arrive after hours reach the customer the next morning, which can be late", () => {
  const slow = play(onlySales(150, [[0, 40]], ({ site }) => (site.delivery.drive = 4)));
  assert.deepEqual(clock(slow.des.trucks[0].arrive), [2, 7]);
  const [sale] = slow.sales;
  assert.deepEqual([sale.arrived, sale.onTime ?? 0, sale.late, sale.finished], [40, 0, 40, 1]);
  assert.deepEqual([slow.snap[0].backlog, slow.snap[1].backlog, slow.kpi.late], [40, 0, 40]);
  const early = play(
    onlySales(150, [[0, 40]], ({ site }) => Object.assign(site.delivery, { drive: 3, window: [20, 21] })),
  );
  assert.deepEqual(clock(early.des.trucks[0].arrive), [1, 20]);
});

test("a truck takes what is due before the next one, and what customers accept early", () => {
  const days = (early) => {
    const sales = [4, 5, 6, 7, 8, 9].map((d) => [d, 10]);
    const run = play(
      onlySales(150, sales, ({ site }) => {
        site.delivery.early = early;
        site.pickup.missed = [0, 1, 2, 3];
      }),
    );
    return run.des.trucks
      .filter(({ items }) => items.length)
      .map(({ no, items }) => [no, items.map(({ d }) => d)]);
  };
  // OUT-D05 is a Friday: it also takes the weekend.
  assert.deepEqual(days(0), [
    ["OUT-D05", [4, 5, 6]],
    ["OUT-D08", [7]],
    ["OUT-D09", [8]],
    ["OUT-D10", [9]],
  ]);
  assert.deepEqual(days(1), [
    ["OUT-D05", [4, 5, 6, 7]],
    ["OUT-D08", [8]],
    ["OUT-D09", [9]],
  ]);
});

test("a pallet that is not full waits for more packs until shortly before the truck leaves", () => {
  const run = play(
    onlySales(60, [[0, 200]], (config) => {
      config.manual = { buy: true, make: true };
      config.site.minutes = 3;
    }),
  );
  assert.deepEqual(trips(run).slice(0, 4), [
    [1, 6, 40, "Store", "Dock"],
    [1, 15, 40, "Dock", "OUT-D01"],
    [1, 16.25, 20, "Store", "Dock"], // five moves before 16:30
    [1, 16.3, 20, "Dock", "OUT-D01"],
  ]);
});

test("each truck asks once for a pallet that is not full", () => {
  const run = play(siteOpening(({ mats }) => mats.forEach((mat) => mat.stock && (mat.stock /= 4))));
  const orders = run.des.moves.filter(({ to }) => to === "Dock");
  const small = orders.filter(
    ({ a, q, m }) => q < 40 && (a % DAY) / HOUR >= 16 - 1e-6 && run.des.stockAt(m, a) < 1,
  );
  const keys = small.map(({ a, m }) => Math.floor(a / DAY) + "/" + m);
  assert.ok(small.length > 2);
  assert.equal(new Set(keys).size, keys.length);
});

test("what does not fit on a truck goes with the next one, oldest due day first", () => {
  const run = play(
    onlySales(
      150,
      [
        [2, 40],
        [2, 40],
        [3, 40],
      ],
      ({ site }) => Object.assign(site, { forklifts: 2, pickup: { ...site.pickup, room: 1 } }),
    ),
  );
  const loads = run.des.pickups.slice(0, 5).map(({ no, load }) => [no, load.length]);
  assert.deepEqual(
    loads.map(([, count]) => count),
    [0, 1, 1, 1, 0],
  );
  const why = run.des.waits.map(({ a, what, q, why }) => [...clock(a), what, q, why]);
  assert.deepEqual(why, [
    [2, 16.5, "OUT-D02", 40, "The truck was full"],
    [3, 16.5, "OUT-D03", 40, "The truck was full"],
  ]);
  assert.deepEqual(
    run.sales.map(({ late }) => late),
    [0, 0, 0],
  );
  assert.deepEqual(
    run.sales.map(({ finished }) => finished),
    [1, 2, 3],
  );
});

test("a truck that leaves too early says so, and a truck that does not come too", () => {
  const slow = play(onlySales(150, [[0, 120]], ({ site }) => (site.minutes = 40)));
  assert.deepEqual(slow.des.pickups[0].load, [1, 2]);
  assert.deepEqual(
    slow.des.waits.map(({ a, what, m, q, why }) => [...clock(a), what, m, q, why]),
    [[1, 16.5, "OUT-D01", 0, 40, "The truck left before it was loaded"]],
  );
  const missed = play(onlySales(150, [[0, 40]], ({ site }) => (site.pickup.missed = [0])));
  const [first, second] = missed.des.pickups;
  assert.deepEqual([first.state, first.load, second.state, second.load], ["Missed", [], "Gone", [1]]);
  assert.deepEqual(
    [missed.des.waits[0].why, missed.des.waits[0].what],
    ["The truck did not come", "OUT-D01"],
  );
  assert.equal(missed.des.trucks[0].no, "OUT-D02");
  assert.equal(missed.kpi.trucks, 19);
  assert.equal(missed.sales[0].late, 40);
});

test("a full dock keeps the packs in the rack and says so", () => {
  const run = play(onlySales(150, [[0, 120]], ({ site }) => (site.lanes = 2)));
  const [wait] = run.des.waits;
  assert.deepEqual([wait.what, wait.m, wait.q, wait.why], ["Pack store", 0, 40, "The dock is full"]);
  assert.deepEqual(
    [clock(wait.a), clock(wait.b)],
    [
      [1, 6.1],
      [1, 15],
    ],
  ); // the first pallet leaves the dock
  // The truck is loaded before the dock is filled again.
  assert.deepEqual(
    run.des.moves.slice(2).map(({ to }) => to),
    ["OUT-D01", "OUT-D01", "Dock", "OUT-D01"],
  );
  assert.equal(run.sales[0].late, 0);
});

test("the customer truck gets the door before a delivery, but not in the middle of a move", () => {
  const run = play(
    onlySales(40, [[0, 40]], ({ site, orders }) => {
      site.minutes = 25;
      site.pickup.come = 14;
      site.hours = [13, 18];
      site.pickup.extra = 13;
      site.pickup.stay = 1;
      orders.push({ type: 3, m: BOTTLES, d: 0, q: 2400, locked: true });
    }),
  );
  const minutes = (list) => list.map(({ no, a, b }) => [no, (a % DAY) / 60 - 780, (b % DAY) / 60 - 780]);
  assert.deepEqual(minutes(run.des.doors.slice(0, 3)), [
    ["IN-D01", 0, 75], // the truck comes after 60 minutes
    ["OUT-D01", 75, 120],
    ["IN-D01", 120, 170],
  ]);
  const places = (hour) => [run.des.siteAt(at(1, hour)), run.des.at(at(1, hour)).truck.no];
  const [[before, first], [after, second]] = [places(14.1), places(14.5)];
  assert.deepEqual([before.door, before.yard, first], ["IN-D01", ["OUT-D01"], "IN-D01"]);
  assert.deepEqual([after.door, after.yard, second], ["OUT-D01", ["IN-D01"], "OUT-D01"]);
  const waits = run.des.waits.map(({ what, why, a, b }) => [what, why, ...[a, b].map((t) => clock(t)[1])]);
  assert.deepEqual(waits, [
    ["OUT-D01", "No free door", 14, 14.25],
    ["IN-D01", "No free door", 14.25, 15],
  ]);
});

test("a pallet on a truck that is still here at midnight is not in the rack and not gone", () => {
  const late = ({ site }) => {
    site.hours = [6, 24];
    Object.assign(site.pickup, { come: 22, stay: 2 });
  };
  const run = play(onlySales(150, [[1, 40]], late));
  assert.deepEqual([run.snap[0].stock[0], run.snap[0].dock[0], run.snap[1].dock[0]], [110, 40, 0]);
});

test("every so many pallets one comes back, with the lots it was made of", () => {
  const run = play(
    onlySales(
      150,
      [
        [0, 80],
        [1, 40],
      ],
      ({ site }) => (site.returns = { every: 2, days: 2 }),
    ),
  );
  const [back] = run.des.moves.filter(({ from }) => from.startsWith("RET"));
  // Pallet 2 arrives on D01 and is back two days later, when the site opens.
  assert.deepEqual(
    [back.from, back.to, back.pno, back.q, ...clock(back.a)],
    ["RET-D03", "Store", 2, 40, 3, 6],
  );
  assert.deepEqual([run.des.stockAt(0, back.b - 1), run.des.stockAt(0, back.b)], [30, 70]);
  const [event] = run.des.events.filter(({ why }) => why === "Returned");
  assert.deepEqual([event.q, event.lot, event.index, event.ref], [40, 0, 40, "RET-D03"]);
  assert.equal(run.kpi.returned, 40);
  assert.deepEqual(
    run.sales.map(({ arrived, left }) => [arrived, left]),
    [
      [80, 0],
      [40, 0],
    ],
  ); // no new order
  // On a closed day it waits for the next open one.
  const friday = onlySales(150, [[2, 80]], ({ site }) => {
    site.returns = { every: 1000, days: 2 };
    site.pickup.missed = [0, 1];
    site.returns.every = 2;
  });
  assert.equal(play(friday).des.moves.at(-1).from, "RET-D05");
  friday.site.returns.days = 3;
  assert.equal(play(friday).des.moves.at(-1).from, "RET-D08");
});

test("the plan counts packs that are back on the site, and those on the dock, only once", () => {
  // Two returned pallets do not fit in the rack. A replan must not make their packs again.
  const opening = onlySales(
    160,
    [
      [0, 160],
      [6, 60],
    ],
    ({ site }) => (site.returns = { every: 4, days: 2 }),
  );
  const made = (t) => {
    const run = play(opening, { decisions: [{ t, type: "replan" }] });
    return run.orders.filter(({ m, made: when }) => m === 0 && when === t).reduce((all, { q }) => all + q, 0);
  };
  assert.equal(made(at(1, 10)), 60); // 160 packs on the dock belong to the first order
  assert.equal(made(at(3, 6) + 100), 20); // 40 packs are on the forklift
  assert.equal(made(at(3, 12)), 20);
});

test("packs that wait in the yard overnight are not made again in the morning", () => {
  const opening = siteOpening((config) => {
    const { mats, site } = config;
    mats.forEach((mat) => Object.assign(mat, { ss: 0, quality: 0 }));
    Object.assign(mats[0], { stock: 120, ss: 40 });
    mats[3].stock = mats[BOTTLES].stock = 0;
    config.orders = [
      { type: 0, m: 0, d: 0, q: 80, locked: true },
      { type: 3, m: 3, d: 1, q: 800, locked: true },
      { type: 3, m: BOTTLES, d: 1, q: 4800, locked: true },
    ];
    // Twelve moves a day, all for the delivery. The pallet that came back has to wait for D03.
    Object.assign(site, { minutes: 60, returns: { every: 2, days: 1 } });
    Object.assign(site.pickup, { stay: 2, missed: [] });
  });
  const config = structuredClone(opening);
  config.orders.push({ type: 0, m: 0, d: 2, q: 40, locked: true });
  const decisions = [{ t: at(2, 10), type: "replan", config: prepareConfig(config) }];
  const run = play(opening, { decisions });
  assert.ok(run.des.siteAt(at(3, 5.9)).yard.includes("RET-D02"));
  assert.equal(run.des.stockAt(0, at(3, 6)), 0);
  assert.deepEqual(
    run.orders.filter(({ m }) => m === 0).map(({ no }) => no),
    [],
  );
});

test("an order cannot be cut below what is picked, nor added once the truck has gone", () => {
  const opening = onlySales(150, [
    [0, 40],
    [9, 100],
  ]);
  const replan = (t, change) => {
    const config = structuredClone(opening);
    change(config);
    return play(opening, { decisions: [{ t, type: "replan", config: prepareConfig(config) }] });
  };
  const add = ({ orders }) => orders.push({ type: 0, m: 0, d: 0, q: 30, locked: true });
  assert.throws(
    () => replan(at(1, 10), ({ orders }) => (orders[0].q = 30)),
    /^Error: Sales order SO-1 has already been picked: 40 packs\. Run MRP from day 1 to change it\.$/,
  );
  const more = replan(at(1, 16), add);
  assert.deepEqual([more.sales[1].q, more.sales[1].finished], [30, 0]);
  assert.throws(() => replan(at(1, 16.5), add), /is due on D01, which is over/);
  // Cut to what the customer already has, an order is complete.
  const long = onlySales(40, [[9, 100]], (config) => {
    config.manual = { buy: true, make: true };
    config.site.delivery.early = 7;
  });
  const config = structuredClone(long);
  config.orders[0].q = 40;
  const cut = play(long, { decisions: [{ t: at(5, 10), type: "replan", config }] });
  assert.deepEqual([cut.sales[0].arrived, cut.sales[0].late, cut.sales[0].finished], [40, 0, 4]);
});

/** Lines that stop often: each one after seven running hours. */
const weakLines = ({ site }) => (site.repair.after = [7, 7, 7, 7]);
const FILLING = 1;
const PACKING = 2;

test("a line stops for repair between two units, and its job goes on where it was", () => {
  const run = play(siteOpening(({ site }) => (site.repair.after = [0, 5, 0, 0])));
  const [first] = run.repairs;
  const { line, kind, a, start, b } = first;
  assert.deepEqual([line, kind, start, b], [FILLING, "Repair", a, a + 4 * HOUR]);
  const units = run.des.units.flat().filter((unit) => unit.line === FILLING);
  const before = units.filter(({ done }) => done <= a + 1e-6);
  const ran = before.reduce((all, { q, j }) => all + q / j.ops[0].rate, 0);
  assert.ok(ran > 5 - 1e-6 && ran < 5.1, ran + " running hours");
  const next = units.find(({ begin }) => begin >= a - 1e-6);
  assert.ok(next.begin >= b && next.j === before.at(-1).j && next.index === before.at(-1).index + next.q);
  assert.ok(Math.abs(run.snap[Math.floor(a / DAY)].lines[FILLING].down - 4) < 1e-6);
  const down = run.des.periods[FILLING].filter(({ state }) => state === "Repair");
  assert.ok(Math.abs(run.kpi.down - down.reduce((all, { a, b }) => all + (b - a) / HOUR, 0)) < 1e-6);
  const states = [a - 1, a + 1, b + 1].map((t) => run.des.siteAt(t).down[FILLING]);
  assert.deepEqual(states, [null, "Repair", null]);
});

test("one technician goes to the line that waits longest", () => {
  const run = play(siteOpening(weakLines));
  const waits = run.repairs.filter(({ a, start }) => start > a);
  assert.ok(waits.length > 5);
  for (const { a, start, line } of waits) {
    const before = run.repairs.filter((other) => other.a < a && (other.start ?? Infinity) > start);
    assert.deepEqual(before, [], "a line that waited longer was left out");
    assert.equal(run.des.siteAt(a + 1).down[line], "No technician");
  }
  const two = play(siteOpening((config) => (weakLines(config), (config.site.repair.teams = 2))));
  const hours = ({ repairs }) => repairs.reduce((all, { a, start }) => all + ((start ?? a) - a) / HOUR, 0);
  assert.ok(hours(two) < hours(run) / 2);
});

test("a repair takes the hours in which the site is open, over the weekend too", () => {
  const opening = siteOpening(weakLines);
  const run = play(opening);
  const friday = run.repairs.find(({ start }) => clock(start)[0] === 5 && clock(start)[1] > 14);
  assert.equal(clock(friday.b)[0], 8);
  // Lines that work at night wait for the technician until the morning.
  const nights = siteOpening((config) => (weakLines(config), (config.shifts[FILLING].hours = 24)));
  const night = play(nights).repairs.find(({ a }) => clock(a)[1] > 19);
  assert.equal(Math.floor(clock(night.start)[1]), 6);
  // A line that is planned to work on Saturday opens the site, also for a repair under way.
  const config = structuredClone(opening);
  config.shifts[0].weekend = true;
  const after = play(opening, { decisions: [{ t: friday.start + HOUR, type: "replan", config }] });
  const same = after.repairs.find(({ a }) => a === friday.a);
  assert.equal(clock(same.b)[0], 6);
  assert.equal(same.b % DAY, friday.b % DAY);
});

test("without technicians a line that broke stays down; one that is sent home finishes first", () => {
  const none = play(siteOpening((config) => (weakLines(config), (config.site.repair.teams = 0))));
  assert.equal(none.repairs.length, 4);
  assert.ok(none.repairs.every(({ start, b }) => start == null && b == null));
  assert.equal(none.des.siteAt(27 * DAY).down[PACKING], "No technician");
  const opening = siteOpening(weakLines);
  const config = structuredClone(opening);
  config.site.repair.teams = 0;
  const [first] = play(opening).repairs;
  const t = first.start + HOUR;
  const run = runFactory(opening, { decisions: [{ t, type: "replan", config }] });
  checkRun(run, (time) => (time < t ? opening : config));
  assert.equal(run.repairs[0].b, first.b);
  assert.ok(run.repairs.slice(1).every(({ start }) => start == null));
});

test("lines share the power, and the one nearest to the customer gets it first", () => {
  const run = play(siteOpening(({ site }) => (site.power = { limit: 40, needs: [30, 25, 15, 5] })));
  assert.ok(run.kpi.noPower > 20);
  const running = (line, t) => run.des.at(t).stations[line].state === "Running";
  const dark = run.des.periods.flatMap((list, l) => list.filter(({ state }) => state === "No power"));
  // Packing (15) and filling (25) fit together, blending (30) with neither packing nor filling.
  assert.ok(dark.some(({ a, l }) => l === 0 && running(FILLING, a + 0.01)));
  for (const { a, l } of dark) {
    const busy = run.des
      .at(a + 0.01)
      .stations.map(({ state }) => ["Cleaning", "Setup", "Running"].includes(state));
    const used = [30, 25, 15, 5].reduce((all, kw, line) => all + (busy[line] ? kw : 0), 0);
    assert.ok(used + [30, 25, 15, 5][l] > 40, "a line waits although there is power");
  }
  // A line that needs more than there is gets all there is.
  const one = play(siteOpening(({ site }) => (site.power.limit = 1)));
  assert.ok(one.kpi.packed > 1000);
});

test("a checkpoint while a truck is loading and a line is repaired gives back the same state", () => {
  const opening = siteOpening(weakLines);
  const run = play(opening);
  const loading = run.des.moves.find(
    ({ a, to }) =>
      to.startsWith("OUT") && run.repairs.some(({ start, b }) => start != null && start < a && b > a + 360),
  );
  const t = loading.a + 100;
  const [first, second] = [opening, JSON.parse(JSON.stringify(opening))].map((config) =>
    runFactory(config, { capture: [t] }),
  );
  const { state, fingerprint } = first.captured[0];
  assert.equal(second.captured[0].fingerprint, fingerprint);
  assert.equal(state.site.active[0].to, state.site.door);
  assert.ok(state.site.active[0].pallet.parts[0].sale.startsWith("SO-"));
  assert.ok(state.machines.some(({ down }) => down?.start != null));
});

test("tight settings still finish the 28 days", () => {
  const cases = {
    "a pallet as large as its store": ({ site, limits }) =>
      [3, 4, 5, 9, 10].forEach((m) => (site.pallet[m] = limits[m])),
    "one hour a day, 45 minutes a move": ({ site }) => Object.assign(site, { hours: [6, 7], minutes: 45 }),
    "one place on the dock": ({ site }) => (site.lanes = 1),
    "one pallet per truck": ({ site }) => (site.pickup.room = 1),
    "no truck ever comes": ({ site }) =>
      (site.pickup.missed = Array.from({ length: 28 }, (_, d) => d).filter((d) => d % 7 < 5)),
    "every second pallet comes back": ({ site }) => (site.returns.every = 2),
    "pack stores of one pallet": ({ site, limits, mats }) => {
      site.pallet[0] = site.pallet[6] = 40;
      limits[0] = limits[6] = mats[0].stock = mats[6].stock = 40;
    },
    "one kilowatt and no technician": ({ site }) => {
      site.power.limit = 1;
      site.repair.teams = 0;
    },
    "stores that just hold the opening stock": ({ limits, mats, site }) =>
      [3, 4, 5, 9, 10].forEach((m) => {
        limits[m] = mats[m].stock;
        site.pallet[m] = Math.min(site.pallet[m], limits[m]);
      }),
  };
  for (const [name, change] of Object.entries(cases)) {
    const run = play(siteOpening(change));
    assert.equal(run.snap.length, 28, name);
    assert.ok(run.des.moves.length, name);
  }
});
