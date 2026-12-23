// Rules from page 7 of the plan ("checks at every stage") that already apply today.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createScenario } from "../src/engine/scenarios.js";
import { simulate } from "../src/engine/simulate.js";
import { randomConfig } from "./helpers.js";

const EPS = 1e-4;
const runs = [0, 1, 2, 3, 4].map((scene) => [`scenario ${scene}`, simulate(createScenario(scene))]);
for (let seed = 101; seed <= 120; seed++) {
  try {
    runs.push([`seed ${seed}`, simulate(randomConfig(seed))]);
  } catch (error) {
    // The engine refuses oversized plans with these messages; anything else is a bug.
    assert.match(error.message, /^(Over 2,500 proposals|This run exceeds)/);
  }
}

const each = (check) => () => runs.forEach(([name, run]) => check(run, name));

test(
  "stock reconciles with its movements",
  each((run, name) => {
    run.config.mats.forEach((_, material) => {
      let balance = 0;
      for (const move of run.des.series[material]) {
        balance += move.q;
        assert.ok(Math.abs(balance - move.after) < EPS, `${name}, material ${material}, t=${move.t}`);
      }
    });
  }),
);

test(
  "stores stay between zero and their capacity",
  each((run, name) => {
    for (const move of run.events) {
      assert.ok(move.after > -EPS, `${name}: negative stock at t=${move.t}`);
      if (run.des.limit[move.m] != null)
        assert.ok(move.after <= run.des.limit[move.m] + EPS, `${name}: over capacity`);
    }
  }),
);

test(
  "each order is received once, never more than its quantity",
  each((run, name) => {
    const received = new Map();
    for (const move of run.events) {
      if (move.q > 0 && move.lot) received.set(move.lot, (received.get(move.lot) || 0) + move.q);
    }
    const ordered = new Map(run.plan.map((order) => [order.id, order.q]));
    for (const [id, qty] of received) assert.ok(qty <= ordered.get(id) + EPS, `${name}: order ${id}`);
  }),
);

test(
  "purchases are never received before they arrive",
  each((run, name) => {
    const arrival = new Map(run.plan.filter((o) => o.arrival != null).map((o) => [o.id, o.arrival]));
    for (const move of run.events) {
      if (move.q > 0 && arrival.has(move.lot))
        assert.ok(move.d >= arrival.get(move.lot), `${name}: ${move.lot}`);
    }
  }),
);

test("stock on quality hold is not used before its release", () => {
  const config = createScenario();
  Object.assign(config.mats[4], { stock: 0, quality: 5000, release: 10 });
  config.mats[4].vendors.forEach((vendor) => (vendor.delay = 60));
  config.orders = config.orders.filter((order) => order.m !== 4);
  const run = simulate(config);
  const first = run.events.find((move) => move.m === 4 && move.q);
  assert.equal(first.why, "Quality release");
  assert.equal(first.d, 10);
});

test("the same input always gives the same run", () => {
  const events = () => JSON.stringify(simulate(createScenario()).events);
  assert.equal(events(), events());
});

test("thousands of pieces waiting for room do not slow a run down", () => {
  const config = createScenario(0);
  config.mats[1].versions[0].ops[0].wait = 0.5;
  config.limits = [24, 5, 640];
  const start = performance.now();
  simulate(config);
  const seconds = (performance.now() - start) / 1000;
  assert.ok(seconds < 6, `it took ${seconds.toFixed(1)} s`); // under 1 s, and 15 s before
});
