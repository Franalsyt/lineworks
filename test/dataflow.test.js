// One customer order followed through all its orders, at any moment.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chainOf } from "../src/engine/chain.js";
import { orderStatus, prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";

test("the chain of a customer order holds only orders that exist at the clock and work for it", () => {
  for (const scene of [0, 8]) {
    const run = runFactory(prepareConfig(createScenario(scene)));
    let seen = 0;
    for (const time of [0, 5.5 * 86400, 12 * 86400, 28 * 86400 - 1]) {
      for (const sale of run.sales.filter(({ id }) => id)) {
        const isKnown = sale.known === undefined || sale.known <= time;
        const steps = chainOf(sale, run, time);
        const orders = steps.flatMap(({ list }) => list);
        if (!isKnown) {
          assert.equal(orders.length, 0, "nothing is told of an order to come");
        }
        for (const { order, status, q } of orders) {
          assert.equal(status, orderStatus(order, time));
          assert.ok(order.made <= time && q > 0 && q <= order.q + 1e-6);
          assert.ok(order.covers.some(({ id }) => id === sale.id));
          seen++;
        }
        const packs = steps[0].list.reduce((total, { q }) => total + q, 0);
        // An order has the links of the last plan that touched it, so after a replan two can overlap.
        if (packs > sale.q + 1e-6) {
          assert.ok(run.versions.length > 1, "one plan never makes more packs than the customer ordered");
        }
      }
    }
    assert.ok(seen > 50);
  }
});
