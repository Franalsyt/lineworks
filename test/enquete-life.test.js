// The daily life of the plant in an investigation: always there, so that seeing it says nothing by itself. SPOILERS.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAUSES, PEOPLE } from "../src/enquete/causes.js";
import { tryCase } from "../src/enquete/draw.js";
import { lifeOf } from "../src/enquete/life.js";

const DAY = 86400;
const cases = CAUSES.map(({ key }) => {
  for (let seed = 1; ; seed++) {
    const found = tryCase(seed, 0, key);
    if (found) {
      return found;
    }
  }
});

test("in every case people carry boxes, scan some of them and not others", () => {
  for (const theCase of cases) {
    const { errands, scans, deliveries } = lifeOf(theCase);
    const { cause } = theCase.answer;
    const normal = errands.filter(
      ({ who, m, isScanned }) => isScanned || cause.place !== "store:" + m || !who,
    );
    for (const who of Object.keys(PEOPLE)) {
      assert.ok(
        errands.some((one) => one.who === who),
        who + " is seen",
      );
    }
    assert.ok(
      normal.filter(({ isScanned }) => !isScanned).length > 5,
      "a box without a scan is nothing special",
    );
    assert.ok(normal.filter(({ isScanned }) => isScanned).length > 5);
    assert.ok(scans.length > 50);
    assert.ok(deliveries.length > 10);
    assert.ok(
      errands.every(({ from, to }) => from % DAY > 4.5 * 3600 && to % DAY < 5.75 * 3600),
      "before the shift",
    );
    assert.ok(errands.every(({ from }) => Math.floor(from / DAY) % 7 < 5));
  }
});

test("what is taken without a booking is seen when it goes", () => {
  for (const theCase of cases.filter(({ answer }) => answer.cause.isCarried)) {
    const { answer, run } = theCase;
    const m = Number(answer.place.split(":")[1]);
    const { losses } = run.config.hidden;
    const seen = lifeOf(theCase).errands.filter((one) => one.m === m && !one.isScanned);
    assert.ok(losses.every(({ t }) => seen.some(({ at }) => at === t)));
  }
});

test("the scale agrees with the paper, unless less was in it", () => {
  for (const theCase of cases) {
    const shorts = theCase.run.config.hidden.shorts ?? [];
    for (const { t, items, kilos, scale } of lifeOf(theCase).deliveries) {
      const isShort = items.some(({ m }) => shorts.some((one) => one.m === m && one.from <= t));
      assert.ok(isShort ? scale < kilos : Math.abs(scale / kilos - 1) <= 0.0101);
    }
  }
});

test("the same moment looks the same, and nothing is broken", () => {
  const { at, errands } = lifeOf(cases[0]);
  for (const { from, to } of errands.slice(0, 12)) {
    for (const share of [0, 0.3, 0.6, 0.99]) {
      const time = from + share * (to - from);
      const seen = at(time);
      assert.deepEqual(at(time), seen);
      assert.ok(
        seen.people.length && seen.people.every(({ x, z, turn }) => [x, z, turn].every(Number.isFinite)),
      );
      assert.equal(seen.counters.length, 4);
    }
  }
});
