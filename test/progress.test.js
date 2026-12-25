// The order window tells what is true at the clock position, not what the run ends with.
import assert from "node:assert/strict";
import { test } from "node:test";
import { orderStatus, prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { elementName, lateText, madeSoFar } from "../src/ui/progress.js";

const DAY = 86400;
const run = (scene) => runFactory(prepareConfig(createScenario(scene)));

test("only what is made by now counts as made", () => {
  for (const scene of [0, 5, 6]) {
    const result = run(scene);
    for (const time of [9 * DAY + 11 * 3600, 28 * DAY]) {
      for (const order of result.orders) {
        const made = madeSoFar(order, result, time);
        const status = orderStatus(order, time);
        assert.ok(made <= order.q + 1e-6, order.no);
        if (status === "Received") {
          assert.ok(Math.abs(made - order.q) < 1e-6, `${scene} ${order.no}: ${made} of ${order.q}`);
        } else if (["Proposal", "Placed", "Released"].includes(status)) {
          assert.equal(made, 0, order.no);
        }
      }
    }
  }
});

test("a proposal gets another name once it is released or placed", () => {
  const config = prepareConfig(createScenario(0));
  config.orders.push({ id: "P-1", type: 8, m: 2, d: 5, q: 20, locked: true });
  const { orders } = runFactory(config);
  const seen = new Set();
  for (const order of orders) {
    const before = elementName(order, (order.placed ?? Infinity) - 1);
    assert.equal(before, order.kind, order.no);
    if (order.placed != null) {
      seen.add(before + " → " + elementName(order, order.placed));
    }
  }
  assert.deepEqual([...seen].sort(), [
    "Planned order → Process order",
    "Production order → Process order",
    "Purchase order → Purchase order",
    "Purchase req. → Purchase order",
    "Quality release → Quality release",
    "Shipping notice → Shipping notice",
    "Stock transfer → Stock transfer",
  ]);
});

test("a late order says by how much, and what it holds up", () => {
  const { orders } = run(0);
  const text = (no, time) =>
    lateText(
      orders.find((order) => order.no === no),
      time,
    );
  assert.equal(text("RM310-D03-1", 0), "Arrives 2 days late: due D03, expected D05. Goes into 2 orders.");
  assert.match(text("RM310-D03-1", 6 * DAY), /^Arrived 2 days late: due D03, done D05\./);
  assert.match(text("SF220-D10-1", 9 * DAY), /^Finishes 1 day late: due D10, expected D11\./);
});
