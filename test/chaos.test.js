import test from "node:test";
import assert from "node:assert/strict";
import { createScenario } from "../src/engine/scenarios.js";
import { clone } from "../src/engine/util.js";
import { angerOf, remarkOn } from "../src/ui/jury.js";

test("the hidden mode: everybody has something to say about a setting that hurts them", () => {
  const plan = createScenario(0);
  const after = (change) => {
    const now = clone(plan);
    change(now);
    return remarkOn(plan, now);
  };
  assert.equal(remarkOn(plan, clone(plan)), null);
  assert.equal(remarkOn(plan, createScenario(5)), null); // another plant is no edit
  const big = after(({ mats }) => Object.assign(mats[1], { lot: "FX", size: 1440 }));
  assert.equal(big[0], "magda");
  assert.match(big[1], /1,440 vials/);
  assert.equal(after(({ limits }) => (limits[0] = 640))[2], 0); // delighted
  assert.equal(after(({ limits }) => (limits[0] = 80))[2], 4);
  assert.equal(after(({ shifts }) => (shifts[1].hours = 24))[0], "bruno");
  assert.match(after(({ mats }) => (mats[4].lead = 8))[1], /8 days for empty vial/);
});

test("the hidden mode: anger follows the figures", () => {
  const calm = { late: 0, share: 100, blocked: 0, lots: 5 };
  assert.deepEqual(angerOf(calm), { voss: 0, magda: 0, bruno: 0 });
  assert.deepEqual(angerOf({ late: 900, share: 40, blocked: 300, lots: 40 }), { voss: 4, magda: 4, bruno: 4 });
});
