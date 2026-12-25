// The availability check of components: what a released order can count on, and what it is missing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { documents } from "../src/engine/documents.js";
import { partsCheck, shortOf } from "../src/engine/partscheck.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";

const DAY = 86400;
const HOUR = 3600;
const [BULK, BROTH] = [2, 3];
const plan = (scene, change = () => {}) => {
  const config = prepareConfig(createScenario(scene));
  change(config);
  return runFactory(config);
};
const find = (run, no) => run.orders.find((order) => order.no === no);
/** The check for one order: [[material, needed, confirmed, day]]. */
const checkOf = (run, no, time) =>
  partsCheck(run, time)
    .get(find(run, no).id)
    ?.map(({ m, q, confirmed, day }) => [m, Math.round(q), Math.round(confirmed), day]);

test("a supplier two days late leaves two orders without their broth", () => {
  const run = plan(0);
  assert.deepEqual(checkOf(run, "SF220-D04-1", 2 * DAY), [[BROTH, 101, 32, 4]]);
  assert.deepEqual(checkOf(run, "SF220-D05-1", 3 * DAY), [[BROTH, 120, 0, 4]]);
  assert.equal(checkOf(run, "SF220-D05-1", 2 * DAY), undefined, "not released yet");
  const short = (time) => [...partsCheck(run, time).values()].filter((items) => items.some(shortOf)).length;
  assert.deepEqual(
    [1.5, 2.5, 3.5, 4, 5].map((day) => short(day * DAY)),
    [0, 1, 2, 0, 0],
  );
  const status = documents(run, 3.5 * DAY).find(({ type, ref }) => type === "mo" && ref === "SF220-D05-1");
  assert.equal(status.status, "REL MSPT");
});

test("no more is promised to the orders than there is and will come", () => {
  for (const scene of [0, 2, 5, 8]) {
    const run = plan(scene);
    for (let hour = 0; hour < 28 * 24; hour += 31) {
      const time = hour * HOUR;
      const checks = partsCheck(run, time);
      for (let m = 0; m < run.config.mats.length; m++) {
        let promised = 0;
        for (const [id, items] of checks) {
          const taken = run.des.events
            .filter((event) => event.why === "Component issue" && event.lot === id && event.t <= time)
            .reduce((total, event) => total - (event.m === m ? event.q : 0), 0);
          const item = items.find((one) => one.m === m);
          promised += item ? Math.max(0, item.confirmed - taken) : 0;
          assert.ok(!item || (item.confirmed <= item.q + 1e-6 && item.confirmed >= 0), `${scene} ${hour}`);
        }
        const coming = run.orders
          .filter((order) => order.m === m && order.placed <= time && order.placed != null)
          .filter(({ finishAt, invalid }) => !invalid && !(finishAt != null && finishAt <= time))
          .reduce((total, order) => total + (order.closedFrom ?? order.q), 0);
        const inTest = run.des.at(time).quarantine?.[m] ?? 0;
        const most = run.des.stockAt(m, time) + inTest + coming;
        assert.ok(promised <= most + 1e-3, `${scene}, hour ${hour}, ${m}: ${promised} of ${most}`);
      }
    }
  }
});

test("the order released first is served first, and a proposal takes nothing from anyone", () => {
  // Two orders for bulk start on the same day, with broth for one and a half.
  const run = plan(0, (config) => {
    config.mats[BROTH].stock = 75;
    config.orders = [
      { id: "A", type: 8, m: BULK, d: 1, q: 200, locked: true },
      { id: "B", type: 8, m: BULK, d: 1, q: 200, locked: true },
    ];
  });
  const both = [...partsCheck(run, 0).entries()].filter(([id]) => run.orders[id - 1].m === BULK);
  const items = both.map(([, [item]]) => item);
  assert.deepEqual(
    items.map(({ q, confirmed }) => [q, confirmed]),
    [
      [50, 50],
      [50, 25],
    ],
  );
  const later = plan(0, (config) => (config.manual = { buy: false, make: true }));
  const open = later.orders.filter(({ ops, placed }) => ops && placed == null);
  assert.ok(open.length > 5);
  const alone = open.map((order) => partsCheck(later, 0, [order]).get(order.id));
  const together = partsCheck(later, 0, open);
  assert.deepEqual(
    open.map(({ id }) => together.get(id)),
    alone,
  );
});

test("the check knows only what is known at that moment", () => {
  const time = 3 * DAY + 10 * HOUR;
  const config = prepareConfig(createScenario(9));
  const before = runFactory(config);
  const after = runFactory(config, { decisions: [{ t: time + 60, type: "dispatch", rule: "short" }] });
  const starts = (run) => run.orders.map(({ startAt }) => startAt);
  assert.notDeepEqual(starts(after), starts(before), "another rule changes what happens later");
  const list = (run) => [...partsCheck(run, time)].map(([id, items]) => [run.orders[id - 1].no, items]);
  assert.deepEqual(list(after), list(before));
});

test("bulk in its test counts, and an order that is finished needs nothing more", () => {
  const run = plan(6);
  const blind = { ...run, des: { ...run.des, at: () => ({}) } }; // sees no batch in its test
  const lacking = (seen, time) =>
    [...partsCheck(seen, time).values()].flat().filter((item) => item.m === BULK && shortOf(item)).length;
  let falseAlarms = 0;
  for (const { batch, id, finishAt } of run.orders.filter((order) => order.batch?.due)) {
    const time = batch.log.find(({ state }) => state === "Testing").t + 60;
    assert.equal(lacking(run, time), 0, batch.no);
    falseAlarms += lacking(blind, time) > 0;
    assert.equal(partsCheck(run, finishAt).get(id), undefined);
  }
  assert.ok(falseAlarms > 20, `${falseAlarms} false alarms without the batches in their test`);
});
