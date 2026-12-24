// Scenarios 0 to 7 give exactly the results they had before Stage 6. reference.test.js covers the
// scenarios without a dock when nobody acts; here a player replans, and scenario 7 is played too.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { hashText } from "../src/engine/util.js";
import { DAY, HOUR, past } from "./checks.js";

const stored = JSON.parse(readFileSync(new URL("reference/before-worlds.json", import.meta.url), "utf8"));
const TEN = 10 * DAY + 10 * HOUR;

/** One replan on D11 at 10:00: more safety stock for packs, and cartons by reorder level. */
function replan(opening) {
  const config = structuredClone(opening);
  config.mats[0].ss += 20;
  config.mats[5].mrp = "VB";
  return { t: TEN, type: "replan", config };
}

/** Digests of the run. `all` holds every name and value of the result, so a new field shows too. */
function facts(scene, acts) {
  const opening = prepareConfig(createScenario(scene));
  const decisions = acts ? [replan(opening)] : [];
  const run = runFactory(opening, { decisions, capture: [TEN, 28 * DAY] });
  // A unit knows its job and a job its batch: the number is enough, the job stands in `orders`.
  const all = JSON.stringify(run, (key, value) => (key === "j" || key === "part" ? value?.id : value));
  return JSON.parse(
    JSON.stringify({
      middle: run.captured[0].fingerprint,
      end: run.captured[1].fingerprint,
      past: past(run, 28 * DAY),
      all: hashText(all),
      events: run.des.iterations,
      kpi: run.kpi,
    }),
  );
}

stored.forEach(({ scene, acts, ...expected }) => {
  test(`scenario ${scene}${acts ? " with a replan" : ""} gives the stored results`, () =>
    assert.deepEqual(facts(scene, acts), expected));
});

test("a result is stored for scenarios 0 to 7, with and without a replan", () =>
  assert.deepEqual(
    stored.map(({ scene, acts }) => scene + (acts ? "+" : "")),
    ["0", "1", "2", "3", "4", "5", "6", "7", "0+", "1+", "2+", "3+", "4+", "5+", "6+", "7+"],
  ));
