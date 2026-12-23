// Stage 5: the site around the lines. Deliveries wait in the yard until a forklift can store them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decisionsUntil, orderStatus, prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { DAY, HOUR, checkRun, past } from "./checks.js";
import { siteOpening } from "./helpers.js";

const TEN = 2 * DAY + 10 * HOUR;
const BOTTLES = 4;

/** Everything that happened on the site before `time`; what still lasted then is cut there. */
const sitePast = ({ des }, time) => ({
  moves: des.moves.filter(({ a }) => a < time),
  waits: des.waits
    .filter(({ a }) => a < time)
    .map((wait) => ({ ...wait, b: Math.min(wait.b ?? time, time) })),
  trucks: des.trucks
    .filter(({ t }) => t < time)
    .map((truck) => ({ ...truck, out: Math.min(truck.out, time) })),
});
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
  const [truck] = run.des.trucks;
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
  const run = play(siteOpening());
  const full = run.des.waits.filter(({ m, why }) => m === BOTTLES && why === "No free place in the store");
  assert.ok(full.length > 2);
  for (const { what, a, b } of full) {
    const truck = run.des.trucks.find(({ no }) => no === what);
    assert.ok(truck.in <= a && b < truck.out && b - a > HOUR, what);
    const next = run.des.moves.find((move) => move.from === what && move.a >= b - 1e-6);
    assert.ok(Math.abs(next.a - b) < 1e-3, "the place is used as soon as it is free");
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
  const opening = siteOpening();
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

test("tight settings still finish the 28 days", () => {
  const cases = {
    "a pallet as large as its store": ({ site, limits }) =>
      [3, 4, 5, 9, 10].forEach((m) => (site.pallet[m] = limits[m])),
    "one hour a day, 45 minutes a move": ({ site }) => Object.assign(site, { hours: [6, 7], minutes: 45 }),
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
