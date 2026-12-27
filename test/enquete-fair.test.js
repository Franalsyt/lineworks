// Is the investigation fair? Whoever reads the records finds the gap, and whoever goes by the odd things does not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAUSES, THINGS } from "../src/enquete/causes.js";
import { finding } from "../src/enquete/checks.js";
import { LEVELS, makeCase } from "../src/enquete/draw.js";
import { detective } from "./enquete-bots.js";

const CASES = 12;
const wait = async () => {};

for (const [level, { things, checks, isSeen, hasSide }] of Object.entries(LEVELS)) {
  test(`${level}: the records are enough to find where it begins and what happens`, async () => {
    for (let seed = 1; seed <= CASES; seed++) {
      const theCase = await makeCase(seed, wait, level);
      const { answer, clues, says } = theCase;
      const found = detective(theCase);
      assert.deepEqual([found.place, found.how], [answer.place, answer.how], "case " + seed);
      assert.ok(found.checks.length <= checks);
      assert.equal(clues.length, things);
      assert.equal(new Set(clues.map(({ clue }) => clue)).size, things);
      assert.equal(Object.values(says).filter(Boolean).length, 5);
      assert.ok(!isSeen || clues.some(({ clue }) => clue === answer.cause.clue));
      assert.equal(!!answer.side, !!hasSide);
      if (answer.side) {
        const { place, how, clue } = answer.side.cause;
        const id = { slow: "time:", more: "weigh:" }[how] ?? "count:";
        assert.ok(place !== answer.place && clues.some((one) => one.clue === clue));
        assert.equal(typeof finding(theCase, id + place.split(":")[1]).odd, "boolean");
      }
    }
  });
}

test("no odd thing says what is wrong", () => {
  const meanings = new Map();
  for (const { clue, place, how } of CAUSES.filter((one) => one.clue)) {
    meanings.set(clue, (meanings.get(clue) ?? new Set()).add(place + how));
  }
  assert.equal(meanings.size, Object.keys(THINGS).length);
  assert.ok(
    [...meanings.values()].every(({ size }) => size > 1),
    "each of them can mean different things",
  );
  assert.ok(
    CAUSES.some(({ clue }) => !clue),
    "and some gaps leave nothing on the floor",
  );
});
