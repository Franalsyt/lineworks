// Replanning rules for rejected needs and for the reorder level, with one and with two products.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";

const DAY = 86400;
const BOTTLE = 4;
const sum = (list, measure) => list.reduce((total, item) => total + measure(item), 0);

test("rejected orders never hide more need than their job still has", () => {
  const opening = prepareConfig(createScenario(4));
  const job = "SF210-D23-1";
  const reject = { t: 0, type: "reject", orders: ["PK410-D19-1", "PK410-D22-1", "PK410-D22-2"] };
  const move = { t: 0, type: "move", order: job, d: 22, q: 600 };
  const before = runFactory(opening).orders;
  const hidden = reject.orders.map((no) => before.find((order) => order.no === no));
  const forJob = (order) => sum(order.feeds, (feed) => (feed.id === job ? feed.q : 0));
  assert.ok(sum(hidden, forJob) > 600, "the example no longer shows the case");
  const { state } = runFactory(opening, { decisions: [reject, move], capture: [0] }).captured[0];
  const open = state.orders.filter((life) => life.dropped == null).map((life) => life.order);
  const needed =
    sum(open, (order) => sum(order.bom ?? [], (item) => (item.m === BOTTLE ? item.q : 0))) +
    sum(state.reservations, (entry) => (entry.m === BOTTLE ? entry.left : 0)) +
    opening.mats[BOTTLE].ss;
  const supplied =
    state.stock[BOTTLE] + sum(open, (order) => (order.m === BOTTLE && !order.invalid ? order.q : 0));
  const explained = sum(hidden, (order) => order.q - forJob(order)) + 600;
  assert.ok(needed - supplied <= explained + 1, `${needed - supplied} open, ${explained} explained`);
});

for (const scene of [0, 4]) {
  for (const lot of ["EX", "FX"]) {
    test(`scenario ${scene}, ${lot}: replanning keeps the proposals of a reorder level`, () => {
      const config = createScenario(scene);
      Object.assign(config.mats[BOTTLE], { mrp: "VB", lot });
      const opening = prepareConfig(Object.assign(config, { manual: { buy: true, make: false } }));
      const t = 9 * DAY + 36000;
      const bottles = (decisions) =>
        runFactory(opening, { decisions, capture: [t] })
          .captured[0].state.orders.filter((life) => life.order.m === BOTTLE && life.dropped == null)
          .map((life) => life.no + ":" + life.order.q);
      const first = bottles([]);
      assert.ok(first.length > 1);
      assert.deepEqual(bottles([{ t, type: "replan", config: structuredClone(opening) }]), first);
      const more = structuredClone(opening);
      more.orders.push({ type: 0, m: 0, d: 20, q: 90, locked: true });
      assert.deepEqual(bottles([{ t, type: "replan", config: prepareConfig(more) }]), first);
      const other = structuredClone(opening);
      other.mats[BOTTLE].rop += 500;
      assert.notDeepEqual(bottles([{ t, type: "replan", config: other }]), first);
    });
  }
}
