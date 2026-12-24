// Scenario 7, "Missed pickup": two trucks do not come, and what that does to the lines.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LINE_NAMES } from "../src/engine/catalog.js";
import { runFactory } from "../src/engine/simulate.js";
import { SERVICE_GOALS } from "../src/ui/metrics.js";
import { DAY, HOUR, checkRun, past } from "./checks.js";
import { siteOpening } from "./helpers.js";

const MISS = 9 * DAY + 15 * HOUR; // the first truck that does not come
const DECIDE = MISS + 300;
const truck = { t: DECIDE, type: "truck", d: 10 };
const storage = [
  { t: DECIDE, type: "storage", m: 0, q: 160 },
  { t: DECIDE, type: "storage", m: 6, q: 80 },
];
const bothCome = ({ site }) => (site.pickup.missed = []);
const play = (decisions = [], change) => {
  const run = runFactory(siteOpening(change), { decisions });
  checkRun(run, () => run.config);
  return run;
};
const asItIs = play();

/** Hours a line stands blocked from the first missed truck to the end of D14. */
const blocked = (run, line) =>
  run.des.periods[line].reduce(
    (hours, { state, a, b }) =>
      hours + (state === "Blocked" ? Math.max(0, Math.min(b, 14 * DAY) - Math.max(a, MISS)) / HOUR : 0),
    0,
  );

test("the missed trucks stop every line, and nothing differs before the first of them", () => {
  const twin = play([], bothCome);
  assert.equal(past(asItIs, MISS), past(twin, MISS));
  LINE_NAMES.forEach((name, line) => {
    const more = blocked(asItIs, line) - blocked(twin, line);
    const least = name === "Filling" || name === "Packing" ? 3 : 0;
    assert.ok(more > least, `${name} is blocked ${more} h more`);
  });
});

test("a second truck and more storage each help, both together help most", () => {
  const runs = [[truck], storage, [truck, ...storage]].map((list) => play(list));
  const [second, more, both] = runs.map(({ kpi }) => kpi.service);
  const goal = SERVICE_GOALS[asItIs.config.scene];
  const { service } = asItIs.kpi;
  assert.ok(service < goal - 5, `the goal of ${goal}% is reached by doing nothing: ${service}%`);
  assert.ok(second > service + 5 && more > service + 5, `${second}% and ${more}% instead of ${service}%`);
  assert.ok(both >= Math.max(second, more) && both >= goal, `${both}% with both`);
  const cost = runs.map(({ kpi }) => kpi.siteCost);
  assert.ok(Math.max(...cost) < asItIs.kpi.siteCost && Math.min(...cost) === cost[2], "total cost " + cost);
});

test("a run stays far from the limit of 285,000 events", () => {
  assert.ok(asItIs.des.iterations < 150000, asItIs.des.iterations + " events");
});
