// Stage 2: the master schedule. The player sets a quantity per week; everything below follows it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkWeeks, followDemand, levelWeeks } from "../src/engine/master.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
const WEEKS = [600, 700, 800, 500];
const sum = (list, measure) => list.reduce((total, item) => total + measure(item), 0);
const plant = (change = () => {}, scene = 0) => {
  const config = createScenario(scene);
  Object.assign(config.mats[0], { mrp: "M0", weeks: [...WEEKS] });
  change(config);
  return prepareConfig(config);
};
const kept = (run) => run.orders.filter((order) => order.dropped == null);
const perWeek = (run, m = 0) =>
  WEEKS.map((_, week) =>
    sum(kept(run), (order) => (order.m === m && Math.floor(order.d / 7) === week ? order.q : 0)),
  );
const lines = (run) =>
  kept(run)
    .map((order) => [order.no, order.d, order.q].join(" "))
    .sort();
const replan = (time, config, change = () => {}) => {
  const next = structuredClone(config);
  change(next);
  return { t: time, type: "replan", config: prepareConfig(next) };
};

test("each week gets its quantity, spread evenly over the open days", () => {
  const run = runFactory(plant());
  assert.deepEqual(perWeek(run), WEEKS);
  const days = kept(run).filter((order) => order.m === 0);
  assert.deepEqual(
    days.slice(0, 5).map((order) => [order.d, order.q]),
    [0, 1, 2, 3, 4].map((d) => [d, 120]),
  );
  const holiday = runFactory(plant((config) => Object.assign(config.shifts[2], { out: 8, span: 2 })));
  assert.deepEqual(perWeek(holiday), WEEKS);
  assert.ok(!holiday.orders.some((order) => order.m === 0 && [8, 9].includes(order.d)));
});

test("sales do not change the plan, only what ships late", () => {
  const more = plant((config) => config.orders.push({ type: 0, m: 0, d: 20, q: 900, locked: true }));
  const [normal, rush] = [plant(), more].map((config) => runFactory(config));
  assert.deepEqual(lines(rush), lines(normal));
  assert.ok(rush.kpi.service < normal.kpi.service);
});

test("fixed receipts count towards their week, and fixed lots stay whole", () => {
  const config = plant((draft) => draft.orders.push({ type: 7, m: 0, d: 9, q: 250, locked: true }));
  assert.deepEqual(perWeek(runFactory(config)), WEEKS);
  const lots = runFactory(plant((draft) => Object.assign(draft.mats[0], { lot: "FX", size: 120 })));
  assert.deepEqual(perWeek(lots), [600, 720, 840, 600]);
  assert.ok(lots.orders.every((order) => order.m !== 0 || order.q === 120));
});

for (const manual of [false, true]) {
  test(`replanning with nothing changed keeps the plan (${manual ? "by hand" : "automatic"})`, () => {
    const config = plant((draft) => (draft.manual = { buy: manual, make: manual }));
    // By hand, components of overdue jobs are needed from today on, so only the packs keep their days.
    const plan = (run) => lines(run).filter((line) => !manual || line.startsWith("FG100"));
    const first = plan(runFactory(config));
    for (const time of [0, 10 * HOUR, 2 * DAY + 10 * HOUR, 9 * DAY + 18 * HOUR, 19 * DAY + 10 * HOUR]) {
      const again = runFactory(config, { decisions: [replan(time, config)] });
      assert.deepEqual(plan(again), first, "at " + time);
    }
  });
}

test("a later week can change during the run; one that has begun is frozen", () => {
  const config = plant();
  const time = 8 * DAY + 10 * HOUR;
  const run = runFactory(config, {
    decisions: [replan(time, config, (next) => (next.mats[0].weeks[3] = 900))],
  });
  assert.deepEqual(perWeek(run), [600, 700, 800, 900]);
  const past = (result) => result.events.filter((move) => move.t < time);
  assert.deepEqual(past(run), past(runFactory(config)));
  assert.throws(
    () => runFactory(config, { decisions: [replan(time, config, (next) => (next.mats[0].weeks[1] = 900))] }),
    /Week 2 has begun/,
  );
});

test("a changed shift moves the rest of the week, not its quantity", () => {
  const config = plant();
  const open = (next) => (next.shifts[2].weekend = true);
  const close = (next) => Object.assign(next.shifts[2], { out: 10, span: 1 });
  for (const change of [open, close]) {
    const run = runFactory(config, { decisions: [replan(8 * DAY + 10 * HOUR, config, change)] });
    assert.deepEqual(perWeek(run), WEEKS);
  }
});

test("a moved order keeps its share of the week; a rejected one is not proposed again", () => {
  const config = plant((draft) => (draft.manual = { buy: false, make: true }));
  const [no] = kept(runFactory(config)).flatMap((order) =>
    order.m === 0 && order.d === 9 ? [order.no] : [],
  );
  const moved = runFactory(config, { decisions: [{ t: HOUR, type: "move", order: no, d: 11, q: 140 }] });
  assert.deepEqual(perWeek(moved), WEEKS);
  assert.ok(!kept(moved).some((order) => order.m === 0 && order.d === 9));
  const rejected = runFactory(config, { decisions: [{ t: HOUR, type: "reject", orders: [no] }] });
  assert.deepEqual(perWeek(rejected), [600, 560, 800, 500]);
  const again = runFactory(config, {
    decisions: [{ t: HOUR, type: "reject", orders: [no] }, replan(2 * HOUR, config)],
  });
  assert.deepEqual(perWeek(again), WEEKS);
});

test("switching to weekly quantities during the run counts what is already placed", () => {
  const config = prepareConfig(createScenario(0));
  const change = (next) => Object.assign(next.mats[0], { mrp: "M0", weeks: [900, 900, 800, 500] });
  const run = runFactory(config, { decisions: [replan(9 * DAY + 10 * HOUR, config, change)] });
  assert.deepEqual(perWeek(run), [900, 900, 800, 500]);
});

test("the check matches the plan, and the proposals cover demand", () => {
  for (const scene of [0, 4]) {
    for (const propose of [followDemand, levelWeeks]) {
      const config = plant((draft) => {
        for (const m of scene ? [0, 6] : [0]) {
          Object.assign(draft.mats[m], { mrp: "M0", weeks: propose(createScenario(scene), m) });
        }
      }, scene);
      const run = runFactory(config);
      for (const m of scene ? [0, 6] : [0]) {
        const weeks = checkWeeks(config, m);
        assert.deepEqual(
          weeks.map((week) => week.made),
          config.mats[m].weeks,
        );
        assert.deepEqual(
          weeks.map((week) => week.end),
          [6, 13, 20, 27].map((day) => run.projected[m][day]),
        );
        assert.ok(
          weeks.every((week) => week.end >= config.mats[m].ss),
          "ends below safety stock",
        );
      }
    }
  }
});

test("each product has its own schedule", () => {
  const vitamin = (qty) =>
    plant((config) => Object.assign(config.mats[6], { mrp: "M0", weeks: [300, 300, qty, 200] }), 4);
  const own = (run) => lines({ orders: run.orders.filter((order) => [0, 1, 2, 3, 5].includes(order.m)) });
  const [few, many] = [100, 400].map((qty) => runFactory(vitamin(qty)));
  assert.deepEqual(own(few), own(many));
  assert.deepEqual(perWeek(many, 6), [300, 300, 400, 200]);
});
