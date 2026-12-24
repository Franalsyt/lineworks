// Stage 6: MRP type DD. A bought material is ordered by the zones of its buffer: red protects, yellow is
// the use during the lead time, green is what an order adds. Looked at once every morning.
import assert from "node:assert/strict";
import { test } from "node:test";
import { averageUse, bufferZones } from "../src/engine/planning.js";
import { configAt, prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { DAY, HOUR, checkRun, past } from "./checks.js";
import { siteOpening, worldOpening } from "./helpers.js";

const BOTTLES = 4;
const FILLED = 1;
const TEN = 10 * HOUR;
const SMALL = { use: 100, factor: 0.5, spread: 0.5, cycle: 2 }; // with a lead time of 3 days: 225, 300, 200

function play(opening, { decisions = [] } = {}) {
  const run = runFactory(opening, { decisions });
  checkRun(run, (t) => configAt(opening, decisions, t));
  return run;
}
const buffer = (values, more) => ({ mrp: "DD", buffer: { ...SMALL, ...values }, ...more });
/** A plant that needs nothing but what `orders` say, with a buffer on empty bottles. */
const quiet = (stock, { values, more, orders = [], change = () => {} } = {}) => {
  const config = createScenario(4);
  config.orders = orders.map((order) => ({ locked: true, ...order }));
  config.mats.forEach((mat) => Object.assign(mat, { ss: 0, quality: 0 }));
  Object.assign(config.mats[BOTTLES], buffer(values, { stock, lot: "EX", ...more }));
  change(config);
  return prepareConfig(config);
};
const ordersOf = (run, t = 28 * DAY, m = BOTTLES) =>
  run.orders.filter(
    ({ m: material, kind, made, dropped }) =>
      material === m && kind === "Purchase req." && made <= t && !(dropped != null && dropped <= t),
  );
const sizes = (list) => list.map(({ q }) => q);
const sum = (list) => list.reduce((total, n) => total + n, 0);
const withMats = (opening, m, values) => {
  const config = structuredClone(opening);
  Object.assign(config.mats[m], values);
  return config;
};

test("the zones and the first order of the example in the specification", () => {
  const opening = worldOpening({
    change: ({ mats }) => Object.assign(mats[BOTTLES], buffer({ use: 691 })),
  });
  assert.equal(averageUse(opening, BOTTLES), 691.1);
  assert.deepEqual(bufferZones(opening.mats[BOTTLES]), { lead: 3, red: 1555, yellow: 2073, green: 1382 });
  const run = play(opening);
  const [first, second] = run.buffers;
  assert.deepEqual(first, {
    ...{ d: 0, m: BOTTLES, onHand: 2170, open: 1500, demand: 3405.05, flow: 264.95 },
    ...{ red: 1555, yellow: 2073, green: 1382 },
  });
  assert.equal(second.flow, 3773.45);
  const orders = ordersOf(run, DAY + TEN);
  assert.deepEqual(sizes(orders), [1200, 1200, 1200, 1200]); // 4,746 missing up to the top, in whole lots
  assert.ok(orders.every(({ d, made }) => d === 3 && made === 6 * HOUR));
  assert.ok(orders.every(({ why }) => why === "Buffer: flow 264.95 is at or below 3,628"));
  // Each order says which demand it is for, and what is only for the buffer.
  assert.ok(orders.every(({ covers, q }) => Math.abs(sum(sizes(covers)) - q) < 1e-3));
  assert.ok(run.orders.some(({ covers }) => covers?.some(({ kind }) => kind === "Buffer")));
});

test("the zones follow the lot size, the cycle and the slowest approved supplier", () => {
  const { mats } = quiet(0);
  const zones = (values, more) => {
    const { red, yellow, green } = bufferZones({ ...mats[BOTTLES], ...buffer(values), ...more });
    return [red, yellow, green];
  };
  assert.deepEqual(zones(), [225, 300, 200]);
  assert.deepEqual(zones({ cycle: 1 }), [225, 300, 150]);
  assert.deepEqual(zones({ spread: 0, factor: 1 }), [300, 300, 300]);
  assert.deepEqual(zones({}, { lot: "FX", size: 700 }), [225, 300, 700]);
  assert.deepEqual(zones({}, { lead: 0 }), [75, 100, 200]);
  assert.deepEqual(zones({ use: 0.1, spread: 0 }), [1, 1, 1]);
  const vendors = [2, 6].map((lead, k) => ({ ...mats[BOTTLES].vendors[k], lead }));
  assert.deepEqual(zones({}, { usePIR: true, vendors })[1], 600);
  vendors[1].allowed = false;
  assert.deepEqual(zones({}, { usePIR: true, vendors })[1], 200);
});

test("the order comes exactly at red and yellow, not one piece above", () => {
  const first = (stock, more) => sizes(ordersOf(play(quiet(stock, { more })), TEN));
  assert.deepEqual(first(526), []);
  assert.deepEqual(first(525), [200]);
  assert.deepEqual(first(0), [725]);
  assert.deepEqual(first(525, { lot: "FX", size: 150 }), [150, 150]);
  assert.deepEqual(first(525, { allocation: "Split", quota: 60 }), [120, 80]);
});

test("the need counts what is due now, a spike within the lead time, and what is reserved", () => {
  const demand = (...orders) => play(quiet(1000, { orders })).buffers[0].demand;
  const job = (d, q) => ({ type: 7, m: FILLED, d, q }); // starts one workday before
  assert.equal(demand(job(0, 90)), 90);
  assert.equal(demand(job(1, 90)), 90);
  assert.equal(demand(job(2, 112)), 0); // red is 225
  assert.equal(demand(job(2, 113)), 113);
  assert.equal(demand(job(2, 60), job(2, 60)), 120);
  assert.equal(demand(job(4, 400)), 400);
  assert.equal(demand(job(7, 400)), 0); // it starts on D05, after the lead time
  assert.equal(demand({ type: 2, m: BOTTLES, d: 9, q: 70 }), 0); // taken out of stock at once
  // Overdue jobs count until they have their bottles, and a job under way only for the rest.
  const late = quiet(0, {
    orders: [job(0, 90)],
    change: (config) => (config.manual = { buy: true, make: false }),
  });
  assert.deepEqual(
    [0, 1, 5].map((d) => play(late).buffers[d].demand),
    [90, 90, 90],
  );
  const long = play(quiet(9000, { orders: [job(1, 1500)], change: ({ mats }) => (mats[FILLED].stock = 0) }));
  const issued = -sum(sizes(long.des.series[BOTTLES].filter(({ t, q }) => t < DAY + 6 * HOUR && q < 0)));
  assert.ok(issued > 500 && issued < 1000);
  assert.equal(long.buffers[1].demand, 1500 - issued);
  const run = play(quiet(50, { orders: [{ type: 2, m: BOTTLES, d: 9, q: 70 }] }));
  assert.deepEqual([run.buffers[0].onHand, run.buffers[0].demand], [0, 20]);
});

test("nothing is ordered twice: not by a replan, not the next morning, not while proposals wait", () => {
  for (const buy of [false, true]) {
    const opening = quiet(0, { change: (config) => (config.manual = { buy, make: false }) });
    const run = play(opening);
    const early = 2 * DAY + TEN;
    assert.deepEqual(sizes(ordersOf(run, early)), [725]);
    const next = withMats(opening, 0, { ss: 5 });
    const replanned = play(opening, { decisions: [{ t: TEN, type: "replan", config: next }] });
    assert.deepEqual(sizes(ordersOf(replanned, early)), [725]);
    assert.equal(ordersOf(replanned)[0].no, ordersOf(run)[0].no);
    assert.equal(ordersOf(replanned)[0].made, 6 * HOUR, "an order that is still right was made again");
  }
});

test("another buffer replaces proposals that wait, and keeps what is placed", () => {
  const opening = quiet(0, { change: (config) => (config.manual = { buy: true, make: false }) });
  const run = play(opening);
  const [{ no }] = ordersOf(run);
  const replan = { t: TEN, type: "replan", config: withMats(opening, BOTTLES, buffer({ use: 200 })) };
  const larger = play(opening, { decisions: [replan] });
  assert.deepEqual(sizes(ordersOf(larger, TEN)), [1450]);
  const placed = play(opening, { decisions: [{ t: TEN - 1, type: "place", orders: [no] }, replan] });
  assert.deepEqual(sizes(ordersOf(placed, TEN)), [725]); // the rest follows the next morning
  assert.deepEqual(sizes(ordersOf(placed, DAY + TEN)), [725, 725]);
  assert.equal(past(larger, TEN), past(run, TEN));
});

test("a buffer can begin and end during the run without touching the days before", () => {
  const opening = worldOpening({ seed: 4 });
  const run = play(opening);
  assert.ok(!Object.hasOwn(run, "buffers"));
  const t = 9 * DAY + TEN;
  const on = { t, type: "replan", config: withMats(opening, BOTTLES, buffer({ use: 691 })) };
  const begun = play(opening, { decisions: [on] });
  assert.equal(past(begun, t), past(run, t));
  assert.deepEqual([begun.buffers[0].d, begun.buffers.length], [10, 18]);
  const off = { t: t + 6 * DAY, type: "replan", config: withMats(on.config, BOTTLES, { mrp: "PD" }) };
  const ended = play(opening, { decisions: [on, off] });
  assert.equal(past(ended, off.t), past(begun, off.t));
  assert.deepEqual(ended.buffers, begun.buffers.slice(0, 6));
});

test("a rejected proposal stays away until the next replan", () => {
  const opening = quiet(0, { change: (config) => (config.manual = { buy: true, make: false }) });
  const [{ no }] = ordersOf(play(opening));
  const reject = { t: TEN, type: "reject", orders: [no] };
  const run = play(opening, { decisions: [reject] });
  assert.deepEqual(ordersOf(run), []);
  assert.equal(run.buffers[5].flow, 725);
  const again = play(opening, {
    decisions: [reject, { t: 3 * DAY + TEN, type: "replan", config: withMats(opening, 0, { ss: 5 }) }],
  });
  assert.deepEqual(sizes(ordersOf(again)), [725]);
  assert.equal(ordersOf(again)[0].made, 3 * DAY + TEN);
  // It was meant for a job that gets its bottles from a later delivery: the whole order stays away.
  const orders = [
    { type: 7, m: FILLED, d: 2, q: 300 },
    { type: 3, m: BOTTLES, d: 4, q: 300 },
  ];
  const fed = quiet(0, {
    orders,
    change: (config) => {
      config.manual = { buy: true, make: false };
      config.mats[FILLED].stock = 0; // room for all 300
    },
  });
  const [first] = ordersOf(play(fed));
  assert.deepEqual([first.feeds.length, first.q], [1, 725]);
  const without = play(fed, { decisions: [{ ...reject, orders: [first.no] }] });
  assert.deepEqual([without.buffers[8].onHand, ordersOf(without)], [0, []]);
});

test("without an approved supplier the need is shown once, and ordered once when there is one", () => {
  const later = ({ mats }) => mats[BOTTLES].vendors.forEach((vendor) => (vendor.from = 6));
  for (const [name, opening] of [
    ["without a dock", quiet(0, { change: later })],
    [
      "with a dock and batches",
      siteOpening((config) => {
        config.orders = [];
        config.mats.forEach((mat) => Object.assign(mat, { ss: 0, quality: 0 }));
        Object.assign(config.mats[BOTTLES], buffer({}, { stock: 0, lot: "EX" }));
        later(config);
      }),
    ],
  ]) {
    const run = play(opening);
    const open = (t) =>
      run.orders.filter(
        ({ invalid, made, dropped }) => invalid && made <= t && !(dropped != null && dropped <= t),
      ).length;
    assert.deepEqual([open(TEN), open(2 * DAY + TEN), open(5 * DAY)], [1, 1, 0], name);
    assert.deepEqual(sizes(ordersOf(run)), [725], name);
    assert.ok(ordersOf(run)[0].finish >= 6, name);
  }
});

test("a buffer and a reorder level are kept apart in the planning tables", () => {
  const plan = (mrp) => play(withMats(quiet(0), BOTTLES, { mrp, ss: 60, rop: 500 }));
  const [level, zones] = [plan("VB"), plan("DD")];
  assert.ok(ordersOf(level).every(({ why }) => /^Position/.test(why)));
  assert.ok(ordersOf(zones).every(({ why }) => /^Buffer/.test(why)));
  // The opening plan leaves both to the mornings: no safety stock, no net needs.
  assert.deepEqual(
    [level, zones].map(({ versions }) => versions[0].lines),
    [[], []],
  );
  assert.deepEqual(
    ordersOf(level)[0].covers.map(({ kind }) => kind),
    ["Reorder level"],
  );
  assert.deepEqual(
    ordersOf(zones)[0].covers.map(({ kind }) => kind),
    ["Buffer"],
  );
});
