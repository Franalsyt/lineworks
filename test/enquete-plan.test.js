// The plan that is shown before a case: right by itself, and no clue to any case.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAUSES } from "../src/enquete/causes.js";
import { honestRun, tryCase } from "../src/enquete/draw.js";
import { beliefs, story } from "../src/enquete/checks.js";
import { backwards, planPanel, planPins } from "../src/enquete/plan.js";
import { press } from "../src/enquete/panels.js";

/** One case of every cause. */
const ONE_EACH = CAUSES.map(({ key }) => {
  for (let seed = 1; ; seed++) {
    const found = tryCase(seed, 0, key);
    if (found) {
      return found;
    }
  }
});
const htmlOf = (theCase, week = 0) => planPanel(theCase, { week, done: false }, press);

test("the example goes from the customer back to the bulk", () => {
  const { sale, steps } = backwards(honestRun());
  const [packs, vials, bulk] = steps;
  assert.equal(packs.q, sale.q);
  assert.equal(vials.q, packs.q * 6);
  assert.ok(bulk.q >= vials.q / 2 && bulk.q < vials.q * 0.53, "half a gram each, and a little for rejects");
  assert.ok(bulk.d < vials.d && vials.d < packs.d && packs.d === sale.d);
});

test("the plan is the same whatever goes wrong", () => {
  const wanted = JSON.stringify(honestRun().versions[0]);
  const texts = new Set();
  for (const found of ONE_EACH) {
    assert.ok(
      JSON.stringify(found.run.versions[0]) === wanted,
      "the system plans the same on the first morning",
    );
    texts.add([0, 1, 2, 3].map((week) => htmlOf(found, week)).join(""));
  }
  assert.equal(texts.size, 1, "and the player reads the same");
  assert.doesNotMatch([...texts][0], /undefined|NaN|Infinity|\[object/);
});

test("the plan in the plant goes from the first store to the customer", () => {
  const pins = planPins(honestRun());
  assert.equal(pins.length, 5);
  assert.deepEqual(pins.at(-1).place, { customer: true });
  assert.doesNotMatch(JSON.stringify(pins), /undefined|NaN/);
});

test("a figure of the system stays a belief until the player checks it", () => {
  for (const theCase of ONE_EACH) {
    const { run, now } = theCase;
    const none = beliefs(theCase, [], now);
    assert.ok(none.every(({ tone, text }) => tone === "ghost" && text.endsWith("?")));
    const some = beliefs(theCase, ["count:4", "time:1"], now);
    assert.equal(some.filter(({ tone }) => tone !== "ghost").length, 2, "only what was checked says more");
    some.forEach((pin, i) => pin.tone === "ghost" && assert.deepEqual(pin, none[i]));
    const counted = some.find(({ place }) => place.store === 4);
    const isRight = Math.round(run.des.bookedAt(4, now)) === Math.round(run.des.stockAt(4, now));
    assert.equal(counted.tone, isRight ? "good" : "bad");
    assert.doesNotMatch(JSON.stringify(some), /undefined|NaN/);
  }
});

test("the truth is drawn from its origin to the customer, whatever it was", () => {
  for (const theCase of ONE_EACH) {
    const places = story(theCase)
      .map(({ place }) => place)
      .filter(Boolean);
    assert.ok(places.length >= 2, "an origin and a customer, and mostly somebody who waits");
    assert.ok(places.at(-1).customer);
  }
});
