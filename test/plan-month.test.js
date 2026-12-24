// Scenario 8, "Plan the month": customers who order late, a bottle supplier who stops for days, and what
// a rule for bottles does about it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCENARIO_NAMES } from "../src/engine/catalog.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { drawWorld } from "../src/engine/world.js";
import { SERVICE_GOALS } from "../src/ui/metrics.js";
import { checkConfig } from "../src/ui/savefile.js";
import { DAY, checkRun } from "./checks.js";

const BOTTLES = 4;
const play = (change = () => {}) => {
  const config = createScenario(8);
  change(config.mats[BOTTLES]);
  const run = runFactory(prepareConfig(config));
  checkRun(run, () => run.config);
  return run;
};
const total = (list, of) => list.reduce((sum, entry) => sum + of(entry), 0);

test("the plan has a forecast and no customer order, and the world is future 1", () => {
  const config = prepareConfig(createScenario(8));
  checkConfig(config);
  const { world, orders, site, mats } = config;
  const { dial } = world;
  assert.deepEqual({ world, missed: site.pickup.missed }, drawWorld(dial, 1));
  const forecast = orders.filter(({ type }) => type === 1);
  assert.deepEqual(
    forecast.map(({ m, d, q }) => [m, d, q]),
    dial.demand,
  );
  assert.ok(orders.every(({ type }) => type > 0));
  // The reservation and the fixed receipts are those of the scenario before.
  const others = (list) => list.filter(({ type }) => type > 1).map(({ id: _id, ...line }) => line);
  assert.deepEqual(others(orders), others(createScenario(7).orders));
  const bottles = total(forecast, ({ m, q }) => q * mats[m].versions[0].bom[0].q);
  assert.equal(bottles, 19846);
  assert.deepEqual(site.repair.after, [0, 0, 0, 0], "breakdowns come from the world only");
  assert.deepEqual(
    [0, 6].map((m) => [mats[m].back, mats[m].ahead]),
    [
      [2, 2],
      [2, 2],
    ],
  );
});

test("the names, goals and scenarios go together, and only the last two have a world", () => {
  assert.equal(SCENARIO_NAMES.length, SERVICE_GOALS.length);
  const withWorld = SCENARIO_NAMES.filter((_, scene) => "world" in createScenario(scene));
  assert.deepEqual(withWorld, ["Plan the month", "Who comes first"]);
});

test("in future 1 doing nothing misses the goal; a buffer or a second supplier reaches it", () => {
  const goal = SERVICE_GOALS[8];
  const nothing = play();
  const safety = play((mat) => (mat.ss = 2300));
  const buffer = play((mat) =>
    Object.assign(mat, { mrp: "DD", buffer: { use: 691, factor: 0.5, spread: 0.5, cycle: 2 } }),
  );
  const both = play((mat) => (mat.allocation = "Split"));
  const [none, more, zones, split] = [nothing, safety, buffer, both].map(({ kpi }) => kpi.service);
  assert.ok(none < more && more < goal, `${none}%, ${more}% with safety stock, goal ${goal}%`);
  assert.ok(zones >= goal && split >= goal, `${zones}% and ${split}%, goal ${goal}%`);
  for (const run of [safety, buffer, both]) {
    assert.ok(run.kpi.siteCost < nothing.kpi.siteCost, "less late, so it costs less");
    assert.equal(run.kpi.total, nothing.kpi.total, "the customers want the same");
  }
  // Packing waits for power with a unit on the line at 14:00, so it stops a little later that day.
  const [{ line, t }] = nothing.config.world.stops;
  assert.equal(nothing.repairs.length, 1);
  const [repair] = nothing.repairs;
  assert.ok(repair.line === line && repair.a >= t && repair.a < (Math.floor(t / DAY) + 1) * DAY);
});
