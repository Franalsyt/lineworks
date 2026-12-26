// For the tests of the investigation: what must hold for every case. SPOILERS.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAUSES, HOW } from "../src/enquete/causes.js";
import { LINES, STORES, checksAt, finding, gapOf, proofOf, story, verdict } from "../src/enquete/checks.js";
import { levelOf, tryCase } from "../src/enquete/draw.js";

function firstCase(key) {
  for (let seed = 1; seed < 60; seed++) {
    const found = tryCase(seed, 0, key);
    if (found) {
      return found;
    }
  }
  throw Error("no case for " + key);
}

export function checkCauses(from, to) {
  for (const [k, { key }] of [...CAUSES.entries()].slice(from, to)) {
    // The name of the test does not tell the cause: the logs are read by players too.
    test(`cause ${k + 1} can be solved with the checks there are`, () => {
      const one = firstCase(key);
      const { answer, choices, clues, first, today } = one;
      const { place, how, dry, next } = answer;
      assert.ok(first.length && first.every(({ d }) => d === today));
      assert.ok([...LINES, ...STORES].includes(place) && HOW[how]);
      assert.ok(choices.some(({ id }) => id === next));
      assert.ok(answer.later - answer.laterFound >= 30, "acting still helps");
      assert.ok(answer.day <= today && dry.day <= today);

      // The records and the floor differ at the origin, and that check is the proof.
      const checks = checksAt(place).map(([id]) => id);
      const odd = [proofOf(answer)];
      assert.ok(finding(one, odd[0]).odd);
      assert.deepEqual(
        checks.filter((id) => finding(one, id).odd),
        how === "over" ? [] : odd, // a line that confirms too much works by the book in all else
      );
      const guess = { place, how, dry: String(dry.lines[0] ?? "none"), next };
      assert.deepEqual(
        { ...verdict(one, guess, odd), proof: verdict(one, guess, odd).proof.done },
        {
          place: true,
          how: true,
          dry: true,
          next: true,
          proof: true,
        },
      );
      assert.equal(verdict(one, guess, []).proof.done, false);

      // Whoever checks everything finds nothing else, but for a store that a line took too much from, and says so.
      assert.equal(clues.length, levelOf("planner").things, "more odd things than checks");
      for (const id of [...LINES, ...STORES].flatMap((there) => checksAt(there).map(([one]) => one))) {
        const found = finding(one, id);
        if (found.odd && id !== odd[0]) {
          assert.ok(how === "more" && /A line took more/.test(found.text), id);
        }
      }
      const { plan, real } = gapOf(one);
      assert.ok(
        plan[1].some((value, d) => value - real[1][d] > 1),
        "the picture shows the gap",
      );
      const days = story(one).map(({ day }) => day);
      assert.deepEqual(
        days,
        [...days].sort((a, b) => a - b),
      );
    });
  }
}
