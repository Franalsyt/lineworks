// The readable engine must give exactly the same result as the original file.
// Delete this test the day the engine is changed on purpose.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createScenario } from "../src/engine/scenarios.js";
import { simulate } from "../src/engine/simulate.js";
import { loadOriginalEngine, randomConfig, workedExample } from "./helpers.js";

const original = loadOriginalEngine();

/** The whole result, or the error message. Also samples the state at a few times. */
function outcome(engine, config) {
  try {
    const { des, ...run } = engine(structuredClone(config));
    const { at, stockAt, upper, ...data } = des;
    const samples = [0, 27000, 33861, 200000.5, 1e6, 2419199].map(at);
    return { ok: true, result: { run, data, samples } };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

function assertSame(config, name) {
  const before = outcome(original.simulate, config);
  const after = outcome(simulate, config);
  assert.equal(after.error, before.error, name);
  assert.deepStrictEqual(after.result, before.result, `${name}: results differ`);
  return before.ok;
}

test("built-in scenarios", () => {
  for (let scene = 0; scene < 4; scene++) {
    assert.deepEqual(createScenario(scene), original.createScenario(scene));
    assert.ok(assertSame(createScenario(scene), `scenario ${scene}`));
  }
});

test("worked example", () => {
  for (const lot of ["EX", "FX"]) {
    for (const cartons of [0, 180]) assert.ok(assertSame(workedExample({ lot, cartons }), lot + cartons));
  }
});

test("random configurations", (t) => {
  const count = Number(process.env.PARITY_RUNS) || 20;
  let completed = 0;
  for (let seed = 1; seed <= count; seed++) completed += assertSame(randomConfig(seed), `seed ${seed}`);
  t.diagnostic(`${completed} of ${count} ran to the end; the others stopped with the same error`);
  assert.ok(completed > count / 2, "too few configurations ran to the end");
});
