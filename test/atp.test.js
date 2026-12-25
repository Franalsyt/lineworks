// The availability check: what a new customer order can still get, and from which day.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { availability, firstDay } from "../src/ui/atp.js";
import { worldOpening } from "./helpers.js";

const DAY = 86400;
const sandbox = prepareConfig(createScenario(0));
const run = runFactory(sandbox);

test("free to promise never falls later, and never exceeds stock and what comes in", () => {
  for (const [name, plant, time] of [
    ["sandbox", run, 2 * DAY + 36000],
    ["dock", runFactory(worldOpening({ seed: 3 })), 9 * DAY + 36000],
  ]) {
    const { today, stock, coming, taken, free } = availability(plant, 0, time);
    let supply = stock;
    let used = 0;
    for (let d = today; d < 28; d++) {
      supply += coming[d];
      used += taken[d];
      assert.ok(free[d] >= 0 && free[d] <= Math.max(0, supply - used) + 1e-6, name + " D" + d);
      assert.ok(d === today || free[d] >= free[d - 1], name + " D" + d);
    }
  }
});

test("an order entered but not planned takes its packs, and the order checked does not count twice", () => {
  const before = availability(run, 0, 36000);
  const after = availability(run, 0, 36000, { extra: [{ d: 27, q: 50 }] });
  assert.equal(after.free[27], Math.max(0, before.free[27] - 50));
  const [sale] = run.sales.filter(({ m }) => m === 0).sort((a, b) => b.d - a.d);
  const without = availability(run, 0, 36000, { without: sale.id });
  assert.equal(without.taken[sale.d], before.taken[sale.d] - sale.q);
});

test("the first day with enough is found, or none", () => {
  const check = { today: 3, free: [0, 0, 0, 5, 5, 20].concat(Array(22).fill(20)) };
  assert.equal(firstDay(check, 0, 5), 3);
  assert.equal(firstDay(check, 3, 10), 5);
  assert.equal(firstDay(check, 7, 10), 7);
  assert.equal(firstDay(check, 3, 21), null);
});
