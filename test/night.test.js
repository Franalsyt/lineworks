// Play runs ahead through the nights: always, and never past something that moves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { nextActivity, quietUntil, skipRate, walkingHome } from "../src/ui/night.js";

const DAY = 86400;

test("every night of every scenario is skipped, and nothing on a belt moves meanwhile", () => {
  for (let scene = 0; scene < 10; scene++) {
    const run = runFactory(prepareConfig(createScenario(scene)));
    const { des } = run;
    for (let night = 1; night < 28; night++) {
      const midnight = des.at(night * DAY - 1);
      const from = des.at(night * DAY + 1);
      assert.ok(quietUntil(run, midnight) != null, `scenario ${scene}, before midnight ${night}`);
      assert.ok(!walkingHome(run, midnight), `scenario ${scene}, night ${night}`);
      const end = quietUntil(run, from);
      assert.ok(end > from.t, `scenario ${scene}, night ${night}`);
      assert.equal(end, nextActivity(run, from));
      const isMoving = des.moves?.some(({ a, b }) => a < end && b > from.t);
      assert.ok(!isMoving, `scenario ${scene}, a forklift works in night ${night}`);
      for (const t of [(from.t + end) / 2, end - 0.01]) {
        const later = des.at(t);
        assert.ok(later.stations.every((station) => station.state === "Off shift"));
        assert.deepEqual(later.stock, from.stock);
        assert.deepEqual(
          later.conveyors.map((belt) => belt.map(({ p, pos }) => [p.id, pos])),
          from.conveyors.map((belt) => belt.map(({ p, pos }) => [p.id, pos])),
        );
      }
    }
  }
});

test("a skip starts at the chosen speed and reaches its top in half a second", () => {
  assert.equal(skipRate(60, 0), 60);
  assert.ok(Math.abs(skipRate(60, 0.5) - 90000) < 1e-6);
  assert.equal(skipRate(3600, 9), skipRate(3600, 0.5));
});
