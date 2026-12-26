import assert from "node:assert/strict";
import { test } from "node:test";
import { createScenario } from "../src/engine/scenarios.js";
import { simulate } from "../src/engine/simulate.js";
import { BELT_END, BELT_START, BENCH, benchPack, motionAt } from "../src/floor/motion.js";
import { randomConfig } from "./helpers.js";

const runs = [createScenario(), createScenario(1), createScenario(4), randomConfig(3), randomConfig(8)].map(
  (config) => simulate(config).des,
);
const DAY = 86400;
const wrap = (angle) => Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)));

test("nothing jumps: robot, forklift and workers move smoothly from second to second", () => {
  for (const des of runs) {
    let last = motionAt(des, 0);
    for (let t = 1; t < 4 * DAY; t++) {
      const now = motionAt(des, t);
      const { lift, robot } = now;
      assert.ok(Math.hypot(lift.x - last.lift.x, lift.z - last.lift.z) < 0.2, `forklift at ${t}`);
      assert.ok(wrap(lift.turn - last.lift.turn) < 0.35, `forklift turn at ${t}`);
      const { x, y, z } = robot.wrist;
      assert.ok([x, y, z, robot.upper, robot.fore].every(Number.isFinite), `robot at ${t}`);
      now.workers.forEach((worker, line) => {
        const before = last.workers[line];
        assert.ok(Math.hypot(worker.x - before.x, worker.z - before.z) < 0.1, `worker ${line} at ${t}`);
      });
      last = now;
    }
  }
});

test("the robot takes a pack exactly when the engine says it leaves the belt", () => {
  const [des] = runs;
  for (const unit of des.units[0].filter(({ out }) => out != null).slice(0, 300)) {
    const { holding } = motionAt(des, unit.out + 0.001).robot;
    assert.ok(Math.hypot(holding.x - BELT_END.x, holding.y - BELT_END.y, holding.z - BELT_END.z) < 0.01);
  }
});

test("the plant never shows more or fewer packs than the stock, but for a truck being loaded", () => {
  for (const des of runs) {
    const outbound = des.trucks.filter((truck) => truck.kind === "Outbound");
    for (let t = 0; t < 28 * DAY; t += 97) {
      const { rack, outfeed, robot, lift } = motionAt(des, t);
      for (const m of Object.keys(rack).map(Number)) {
        const carried = (lift.load?.sold ? [] : (lift.load?.packs ?? [])).filter(
          (other) => other === m,
        ).length;
        const shown =
          rack[m] +
          outfeed.filter((pack) => pack.m === m).length +
          (robot.holding?.m === m ? 1 : 0) +
          carried;
        const stock = des.stockAt(m, t);
        const truck = outbound.findLast((visit) => visit.t <= t);
        if (truck && t < truck.t + 300) {
          // What was there just before the truck, and what has been packed since.
          const most = des.stockAt(m, truck.t - 0.01) + stock - des.stockAt(m, truck.t);
          assert.ok(shown >= stock - 1e-6 && shown <= most + 1e-6, `${m} at ${t}, truck`);
          continue;
        }
        assert.ok(shown >= stock - 1e-6 && (rack[m] === 0 || Math.abs(shown - stock) < 1e-6), `${m} at ${t}`);
      }
    }
  }
});

test("jumping in time shows the same as playing", () => {
  const [des] = runs;
  const times = [27000, 200000, 26000, 900000, 27000];
  const first = times.map((t) => JSON.stringify(motionAt(des, t)));
  assert.equal(first[0], first[4]);
  const fresh = simulate(createScenario()).des;
  assert.deepEqual(
    times.toReversed().map((t) => JSON.stringify(motionAt(fresh, t))),
    first.toReversed(),
  );
});

test("nobody is at work before the first shift", () => {
  assert.ok(motionAt(runs[0], 0).workers.every((worker) => !worker.here));
});

test("a pack made at the bench goes over to the belt without a jump", () => {
  const { des } = simulate(createScenario(5));
  const made = des.units[0].filter((unit) => unit.line === 3 && unit.enter != null).slice(0, 40);
  assert.ok(made.length > 10);
  for (const unit of made) {
    const at = (t) => {
      const on = des.at(t).conveyors[0].find(({ p }) => p.id === unit.id);
      return benchPack(unit, on.pos, t);
    };
    let last = at(unit.enter);
    assert.ok(Math.hypot(last.x - BENCH.x, last.z - BENCH.z) < 0.1);
    for (let t = 1; t <= 24; t++) {
      const now = at(unit.enter + t);
      assert.ok(Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z) < 0.25, `after ${t} s`);
      last = now;
    }
    assert.ok(last.x >= BELT_START && Math.abs(last.z - BELT_END.z) < 1e-9);
  }
});

test("goods leave with the forklift and arrive with it, not at the moment of the booking", () => {
  for (const scenario of [0, 1, 4, 5]) {
    const { des } = simulate(createScenario(scenario));
    const morning = 2 * DAY + 6 * 3600; // the forklift brings all of this delivery in time
    assert.deepEqual(
      [morning - 600, morning - 1, morning].map((t) => motionAt(des, t).landed),
      [0, 1, 0],
    );
    const stacks = (t) => Math.min(4, Math.ceil(des.stockAt(4, t) / 800) + motionAt(des, t).landed);
    for (const truck of des.trucks) {
      const at = `scenario ${scenario}, truck at ${truck.t}`;
      if (truck.kind === "Inbound") {
        if (truck.items.some((item) => item.m === 4)) {
          assert.ok(stacks(truck.t + 1) - stacks(truck.t - 0.01) <= 1, at);
        }
        continue;
      }
      for (const m of new Set(truck.items.map((item) => item.m))) {
        const sold = truck.items.reduce((total, item) => total + (item.m === m ? item.q : 0), 0);
        const before = motionAt(des, truck.t - 0.01);
        let last = before;
        for (let t = truck.t; t < truck.t + 300; t++) {
          const now = motionAt(des, t);
          const broughtNew = last.lift.load?.packs && !last.lift.load.sold && !now.lift.load; // from the robot
          assert.ok(now.rack[m] <= last.rack[m] || broughtNew, `${at}: the rack grows`);
          assert.ok(t > truck.t + 10 || before.rack[m] - now.rack[m] <= 2 + sold / 20, `${at}: gone at once`);
          last = now;
        }
      }
    }
  }
});
