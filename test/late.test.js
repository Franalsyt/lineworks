// Every late customer order leads to the job that was to fill it, and to one reason.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { lateReason, makerOf } from "../src/ui/late.js";

const runs = Array.from({ length: 7 }, (_, scene) => runFactory(prepareConfig(createScenario(scene))));
const reason = (scene, id) => {
  const sale = runs[scene].sales.find((entry) => entry.id === id);
  const order = makerOf(sale, runs[scene]);
  return [order.no, lateReason(sale, order, runs[scene])];
};

test("the reason names what cost the line most of its time", () => {
  assert.deepEqual(reason(0, "SO-7"), ["FG100-D15-1", "Packing blocked 4.9 h, warehouse full"]);
  assert.match(reason(2, "SO-3")[1], /^Packing waited [\d.]+ h for Antibiotic vial$/);
  assert.equal(reason(4, "SO-8")[1], "Packing was busy with other orders");
  assert.match(reason(5, "SO-27")[1], /^No crew for packing, /);
});

test("every late sale has an order and a readable reason", () => {
  for (const run of runs) {
    for (const sale of run.sales.filter((entry) => entry.late)) {
      const order = makerOf(sale, run);
      assert.ok(order, sale.id);
      assert.doesNotMatch(lateReason(sale, order, run), /undefined|NaN/);
    }
  }
  assert.equal(lateReason(runs[0].sales[0], null, runs[0]), "No order covers it");
});
