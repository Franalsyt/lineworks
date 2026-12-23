// Cases that broke the first version of Stage 1. Each test is the smallest input that showed it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { orderStatus, prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
const TEN = 10 * HOUR;

/** A scenario in manual mode, with changes. */
function plant(change = () => {}, manual = { buy: true, make: true }) {
  const config = { ...createScenario(), manual };
  change(config);
  return prepareConfig(config);
}
const edited = (config, change) => {
  const next = structuredClone(config);
  change(next);
  return prepareConfig(next);
};
const play = (config, ...decisions) => runFactory(config, { decisions });
const open = (run, t, material) =>
  run.orders.filter((order) => order.m === material && orderStatus(order, t) === "Proposal");
const numbers = (orders) => orders.map((order) => order.no);
const active = (run, no) => run.orders.filter((order) => order.no === no && order.dropped == null);
const reject = (...orders) => ({ t: TEN, type: "reject", orders });
const onReorderLevel = (config) => Object.assign(config.mats[5], { mrp: "VB", rop: 1000 });
/** The line the "Fix receipt" button makes from a proposal. */
const fixedLine = ({ no, ops, m, d, q, arrival, vendor, price }) =>
  ops
    ? { id: no, type: 7, m, d, q, locked: true }
    : { id: no, type: 4, m, d: arrival, q, locked: true, vendor, price };

test("a decision acts on what the clock shows, also at the moment of the morning run", () => {
  const config = plant(onReorderLevel);
  const t = 6 * HOUR;
  const shown = numbers(open(play(config), t, 5));
  assert.ok(shown.length);
  const run = play(config, { t, type: "place", orders: shown });
  assert.ok(shown.every((no) => active(run, no)[0].placed === t));
});

test("a delivery that has just left can no longer be deleted", () => {
  const config = plant(() => {}, { buy: false, make: false });
  const shipped = runFactory(config).des.series[0].find((move) => move.why === "Shipped");
  const next = edited(config, (draft) => {
    draft.orders = draft.orders.filter((line) => !(line.type === 0 && line.d <= shipped.t / DAY - 0.5));
  });
  assert.notEqual(next.orders.length, config.orders.length);
  assert.throws(() => play(config, { t: shipped.t, type: "replan", config: next }), /over|already used/);
});

test("replanning, moving or rejecting elsewhere keeps the open reorder proposals", () => {
  const config = plant(onReorderLevel);
  const before = numbers(open(play(config), TEN, 5));
  assert.equal(before.length, 2);
  for (const decision of [
    { t: TEN, type: "replan", config },
    { t: TEN, type: "move", order: "RM310-D03-1", d: 9, q: 200 },
    reject("RM310-D03-1"),
  ]) {
    assert.deepEqual(numbers(open(play(config, decision), TEN, 5)), before, decision.type);
  }
});

test("a rejected reorder proposal stays away until the next replan, then returns at once", () => {
  const config = plant(onReorderLevel);
  const all = numbers(open(play(config), TEN, 5));
  const rejected = play(config, reject(...all));
  assert.deepEqual(open(rejected, 3 * DAY, 5), []);
  const again = play(config, reject(...all), { t: TEN + 60, type: "replan", config });
  assert.deepEqual(numbers(open(again, TEN + 60, 5)), all);
});

test("an overdue order covers an overdue need, whichever was due first", () => {
  const config = plant((draft) => {
    draft.limits = [2000, 5000, 5000];
    draft.orders = [
      { type: 0, m: 0, d: 1, q: 100, locked: true },
      { type: 1, m: 0, d: 3, q: 100, locked: true },
    ];
    draft.mats.forEach((mat, k) => Object.assign(mat, { stock: k ? 5000 : 0, ss: 0, quality: 0 }));
  });
  const t = 5 * DAY + 5 * HOUR;
  const run = play(config, { t, type: "place", orders: ["FG100-D04-1"] }, { t, type: "replan", config });
  assert.deepEqual(open(run, t, 0), []);
});

test("an order due today covers an overdue need", () => {
  const config = plant((draft) => {
    draft.limits = [2000, 5000, 5000];
    draft.orders = [
      { type: 0, m: 0, d: 1, q: 100, locked: true },
      { type: 7, m: 0, d: 4, q: 100, locked: true },
    ];
    draft.mats.forEach((mat, k) => Object.assign(mat, { stock: k ? 5000 : 0, ss: 0, quality: 0 }));
  });
  const t = 4 * DAY + 5 * HOUR;
  assert.deepEqual(open(play(config, { t, type: "replan", config }), t, 0), []);
});

test("a requisition entered during the run cannot arrive before its lead time", () => {
  const config = plant(() => {}, { buy: false, make: false });
  const t = 8 * DAY + TEN;
  const next = edited(config, (draft) =>
    draft.orders.push({ type: 4, m: 3, d: 9, q: 200, locked: true, vendor: 0 }),
  );
  const run = play(config, { t, type: "replan", config: next });
  const [order] = active(run, next.orders.at(-1).id);
  assert.equal(order.placed, t);
  assert.ok(order.finish >= 8 + config.mats[3].lead);
});

test("an overdue need is planned with what is valid today", () => {
  const config = plant((draft) => {
    draft.orders = [{ type: 0, m: 0, d: 2, q: 100, locked: true }];
    draft.mats.forEach((mat, k) => Object.assign(mat, { stock: k ? 600 : 0, ss: 0, quality: 0 }));
  });
  const t = 9 * DAY + TEN;
  const withVersion = (change) => play(config, { t, type: "replan", config: edited(config, change) });
  const later = withVersion(({ mats: [pack] }) => {
    pack.version = 1;
    pack.versions[1].from = 8;
  });
  assert.equal(open(later, t, 0).length, 1);
  const expired = withVersion(({ mats: [pack] }) => (pack.versions[0].to = 4));
  assert.equal(open(expired, t, 0).length, 0);
});

test("a purchase that waited for the player keeps its lead time when buying becomes automatic", () => {
  const config = plant();
  const move = { t: TEN, type: "move", order: "RM310-D10-1", d: 9, q: 200 };
  const t = 8 * DAY + TEN;
  const automatic = edited(config, (draft) => (draft.manual.buy = false));
  const byHand = play(config, move, { t, type: "place", orders: ["RM310-D10-1"] });
  const handedOver = play(config, move, { t, type: "replan", config: automatic });
  const [a, b] = [byHand, handedOver].map((run) => active(run, "RM310-D10-1")[0]);
  assert.equal(b.placed, t);
  assert.equal(b.arrival, a.arrival);
  assert.ok(b.arrival >= 8 + config.mats[3].lead);
});

test("rejecting components and then their job leaves the next job's components proposed", () => {
  const config = plant((draft) => (draft.mats[5].lot = "EX"));
  const cartons = (run) => numbers(open(run, TEN, 5));
  const jobOnly = play(config, reject("FG100-D12-1"));
  const both = play(config, reject("PK420-D11-1"), reject("FG100-D12-1"));
  const together = play(config, reject("PK420-D11-1", "FG100-D12-1"));
  assert.ok(!cartons(jobOnly).includes("PK420-D11-1") && cartons(jobOnly).includes("PK420-D12-1"));
  assert.deepEqual(cartons(both), cartons(jobOnly));
  assert.deepEqual(cartons(together), cartons(jobOnly));
});

test("a rejected number is not given to another lot of that day", () => {
  const config = plant();
  assert.ok(["PK420-D11-1", "PK420-D11-2"].every((no) => active(play(config), no).length));
  const run = play(config, reject("PK420-D11-1"));
  assert.equal(active(run, "PK420-D11-1").length, 0);
  assert.equal(active(run, "PK420-D11-2").length, 1);
});

test("deleting a rejected fixed line does not touch the order that replaced it", () => {
  const config = plant();
  const proposal = play(config).orders.find((order) => order.m === 5 && !order.fixed && order.d > 6);
  const start = edited(config, (draft) => draft.orders.push(fixedLine(proposal)));
  const early = [reject(proposal.no), { t: TEN + 60, type: "replan", config: start }];
  const known = new Set(numbers(play(start, reject(proposal.no)).orders));
  const replaced = open(play(start, ...early), TEN + 60, 5).find((order) => order.d === proposal.d);
  assert.ok(replaced && !known.has(replaced.no), "the new order has its own number");
  const run = play(
    start,
    ...early,
    { t: TEN + 120, type: "place", orders: [replaced.no] },
    { t: TEN + 180, type: "replan", config },
  );
  assert.equal(active(run, replaced.no)[0].placed, TEN + 120);
});

test("a quality release does not take the number of a fixed order", () => {
  const config = plant();
  const proposal = play(config).orders.find((order) => order.m === 1 && !order.fixed && order.d === 3);
  const run = play(
    edited(config, (draft) => {
      draft.orders.push(fixedLine(proposal));
      draft.mats[1].quality = 50;
    }),
  );
  assert.equal(active(run, proposal.no).length, 1);
});

test("orders that arrive the moment they are made still show their demand", () => {
  const run = runFactory(
    plant((draft) => Object.assign(draft.mats[5], { mrp: "VB", rop: 600, lead: 0 }), {
      buy: false,
      make: false,
    }),
  );
  const cartons = run.orders.filter((order) => order.m === 5 && !order.fixed);
  assert.ok(cartons.length && cartons.every((order) => order.covers?.length));
});

test("a purchase cannot be moved to a day its supplier is not approved for", () => {
  const config = plant((draft) => (draft.mats[5].vendors[0].to = 15));
  const move = { t: 0, type: "move", order: "PK420-D03-1", d: 20, q: 240 };
  assert.throws(() => play(config, move), /supplier is not approved/);
  assert.throws(() => play(config, { ...move, d: 10, q: Infinity }), /above zero/);
});

test("the fingerprint also covers rules that only matter later", () => {
  const print = (config, ...decisions) =>
    runFactory(config, { decisions, capture: [TEN] }).captured[0].fingerprint;
  const config = plant();
  const prints = [
    print(config),
    print(edited(config, (draft) => (draft.limits[0] = 2000))),
    ...[
      (draft) => (draft.shifts[1].hours = 24),
      (draft) => (draft.manual.make = false),
      (draft) => (draft.mats[5].lead = 9),
    ].map((change) => print(config, { t: 9 * HOUR, type: "replan", config: edited(config, change) })),
  ];
  assert.equal(new Set(prints).size, prints.length);
});

test("the end of day 28 can be saved, but nothing can be decided there", () => {
  const config = plant();
  const end = 28 * DAY;
  assert.equal(runFactory(config, { capture: [end] }).captured.length, 1);
  assert.throws(() => play(config, { t: end, type: "replan", config }), /28 days/);
});
