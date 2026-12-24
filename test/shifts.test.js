// The time axis of the schedule board.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { timeAxis } from "../src/ui/shifts.js";

const HOUR = 3600;
const DAY = 24 * HOUR;

test("the board shows the next open days and gives the night little room", () => {
  const { periods } = runFactory(prepareConfig(createScenario())).des;
  const days = (day) => timeAxis(periods, day, 3).spans.map((span) => span.day + 1);
  assert.deepEqual(days(4), [5, 8, 9]);
  assert.deepEqual(days(5), [8, 9, 10]);
  assert.deepEqual(days(27), [24, 25, 26]);
  const { spans, at } = timeAxis(periods, 2, 3);
  assert.equal(at(2 * DAY + 6 * HOUR), 0);
  assert.ok(Math.abs(at(4 * DAY + 14 * HOUR) - 100) < 1e-9);
  assert.ok(spans.reduce((total, { from, to }) => total + to - from, 0) > 85);
});

test("later is always further to the right, in every scenario and on every day", () => {
  for (let scene = 0; scene < 9; scene++) {
    const { periods } = runFactory(prepareConfig(createScenario(scene))).des;
    for (let day = 0; day < 28; day++) {
      const { at, from, to } = timeAxis(periods, day, 3);
      let last = 0;
      for (let t = from; t <= to; t += HOUR / 2) {
        assert.ok(at(t) >= last && at(t) <= 100 + 1e-9, `scenario ${scene}, day ${day}`);
        last = at(t);
      }
    }
  }
});
