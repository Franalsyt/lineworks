// The sentences that tell a player what a run did.
import assert from "node:assert/strict";
import { test } from "node:test";
import { METRICS, changeOf, resultText } from "../src/ui/metrics.js";

const kpi = { service: 86.3, packed: 2700, blocked: 140.4, cost: 7715 };

test("a run is told in plain words, on time first", () => {
  assert.equal(resultText(kpi, { ...kpi, service: 77.5 }), "77.5% on time, down 8.8 points.");
  assert.equal(resultText(kpi, { ...kpi, service: 87.3 }), "87.3% on time, up 1 point.");
  assert.equal(resultText(kpi, kpi), "86.3% on time, unchanged.");
  assert.equal(
    resultText(kpi, { ...kpi, blocked: 136.1, cost: 7716 }),
    "86.3% on time, unchanged. Blocked time down 4.3 h.",
  );
  assert.equal(resultText({ ...kpi, service: null }, kpi), "86.3% on time.");
  const site = { ...kpi, siteCost: 68882 }; // the total cost stands only where there is a dock
  assert.equal(
    resultText(site, { ...site, service: 91.7, siteCost: 64732 }),
    "91.7% on time, up 5.4 points. Total cost down €4,150.",
  );
  assert.match(
    resultText({ ...site, siteCost: 68882.4 }, { ...site, siteCost: 65330.6 }),
    /down €3,551\.$/,
    "€68,882 and €65,331 are what the player sees",
  );
  assert.equal(resultText(site, { ...site }), "86.3% on time, unchanged.");
  assert.equal(resultText(kpi, site), "86.3% on time, unchanged.", "nothing to compare with");
});

test("each number says by how much it changed and if that is good", () => {
  const change = (k, next) => changeOf(METRICS[k], kpi, { ...kpi, ...next });
  assert.equal(change(3, { cost: 8387 }).text, "+€672");
  assert.equal(change(3, { cost: 8387 }).better, false);
  assert.equal(change(2, { blocked: 100 }).text, "-40.4 h");
  assert.equal(change(2, { blocked: 100 }).better, true);
  assert.equal(change(1, { packed: 2800 }).better, null);
  assert.equal(change(0, { service: 86.32 }), null, "it reads the same");
});
