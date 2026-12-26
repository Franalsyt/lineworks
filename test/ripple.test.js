import test from "node:test";
import assert from "node:assert/strict";
import { createScenario } from "../src/engine/scenarios.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { runFactory } from "../src/engine/simulate.js";
import { clone, sum } from "../src/engine/util.js";
import { dominoes, editsBetween, without } from "../src/engine/ripple.js";

const planOf = (scene, change = () => {}) => {
  const config = createScenario(scene);
  change(config);
  return prepareConfig(config);
};

test("every main setting is one edit, and taking it back gives the baseline", () => {
  const changes = {
    "hours.1": ({ shifts }) => (shifts[1].hours = 16),
    "weekend.2": ({ shifts }) => (shifts[2].weekend = !shifts[2].weekend),
    "lot.1": ({ mats }) => Object.assign(mats[1], { lot: "FX", size: 1440 }),
    "safety stock.0": ({ mats }) => (mats[0].ss = 90),
    "delivery time.4": ({ mats }) => (mats[4].lead = 7),
    "supplier.4": ({ mats }) => (mats[4].allocation = "B"),
    "speed.1": ({ mats }) => (mats[1].version = 1 - mats[1].version),
    "room.0": ({ limits }) => (limits[0] = 480),
  };
  for (const scene of [0, 5, 9]) {
    const base = planOf(scene);
    assert.deepEqual(editsBetween(base, clone(base)), []);
    for (const [key, change] of Object.entries(changes)) {
      const plan = planOf(scene, change);
      const edits = editsBetween(base, plan);
      assert.deepEqual(edits.map((edit) => edit.key), [key], `scenario ${scene}`);
      assert.notEqual(edits[0].from, edits[0].to);
      assert.deepEqual(without(plan, edits[0]), base, `${key}, scenario ${scene}`);
    }
  }
});

test("dominoes: more filling hours only fill the store and block the filler", () => {
  const base = runFactory(planOf(0));
  const run = runFactory(planOf(0, ({ shifts }) => (shifts[1].hours = 16)));
  const list = dominoes(base, run, editsBetween(base.config, run.config));
  const works = list.find(({ key }) => key === "used");
  assert.equal(works.line, 1); // what the edit was meant to move
  assert.ok(Math.abs(works.change) < 2);
  const blocked = list.find(({ key, line }) => key === "blocked" && line === 1);
  const hours = (of) => sum(of.snap, ({ lines }) => lines[1].blocked);
  assert.ok(Math.abs(blocked.change - (hours(run) - hours(base))) < 1e-9);
  assert.ok(blocked.change > 100);
  const days = list.filter(({ day, key }) => day != null && key !== "late").map(({ day }) => day);
  assert.deepEqual(days, [...days].sort((a, b) => a - b));
  const late = list.find(({ key }) => key === "late");
  assert.equal(late.to, run.kpi.late);
  assert.equal(late.change, 0); // said, although nothing changed
});

test("dominoes: a run against itself moves nothing", () => {
  const run = runFactory(planOf(5));
  const list = dominoes(run, run);
  assert.deepEqual(list.map(({ key, change }) => [key, change]), [["late", 0]]);
});
