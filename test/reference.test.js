// The built-in scenarios without a dock keep giving exactly the results stored in reference/runs.json.
// The comparison with the original app covers scenarios 0 to 3 only, and not the numbered runs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { hashText } from "../src/engine/util.js";
import { DAY, HOUR, past } from "./checks.js";

const stored = JSON.parse(readFileSync(new URL("reference/runs.json", import.meta.url), "utf8"));

/** What is stored per scenario: digests of the run, and the key figures to see what moved. */
function facts(scene) {
  const capture = [10 * DAY + 10 * HOUR, 28 * DAY];
  const run = runFactory(prepareConfig(createScenario(scene)), { capture });
  return JSON.parse(
    JSON.stringify({
      middle: run.captured[0].fingerprint,
      end: run.captured[1].fingerprint,
      past: past(run, 28 * DAY),
      results: hashText(JSON.stringify([run.des.trucks, run.snap, run.sales, run.projected, run.batches])),
      events: run.des.iterations,
      kpi: run.kpi,
    }),
  );
}

for (const [scene, expected] of stored.entries()) {
  test(`scenario ${scene} gives the stored results`, () => assert.deepEqual(facts(scene), expected));
}

test("a result is stored for each scenario without a dock", () => assert.equal(stored.length, 7));
