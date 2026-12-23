// Finite scheduling: shared resources, the player's sequence, and what a rush order does.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { DISPATCH_RULES, MATERIALS } from "../src/engine/catalog.js";
import { comparePlans } from "../src/engine/optimize.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { movedPromises } from "../src/engine/promises.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
const TEN = 2 * DAY + 10 * HOUR;
const scarce = () => prepareConfig(createScenario(5));
const past = (run, time) => {
  const hash = createHash("sha256");
  run.des.events.filter((event) => event.t < time).forEach((event) => hash.update(JSON.stringify(event)));
  return hash.digest("hex");
};

/** Every moment something starts or ends, with what the lines do just after it. */
function checkResources(run, plant) {
  const { periods } = run.des;
  periods.forEach((list) => list.forEach((period, k) => assert.ok(!k || period.a >= list[k - 1].b - 1e-6)));
  const times = [...new Set(periods.flat().map((period) => period.a))].sort((a, b) => a - b);
  const at = periods.map(() => 0);
  for (const time of times) {
    const now = periods.map((list, line) => {
      while (list[at[line] + 1]?.a <= time) at[line]++;
      return list[at[line]];
    });
    const active = now.map(
      (period) => period && time < period.b - 1e-6 && ["Cleaning", "Setup", "Running"].includes(period.state),
    );
    const people = plant.needs.reduce(
      (total, need, line) => total + (active[line] ? Math.min(need, plant.crew) : 0),
      0,
    );
    assert.ok(people <= plant.crew, `${people} people at ${time}`);
    assert.ok(
      now.filter((period, line) => active[line] && period.state === "Cleaning").length <= plant.cleaners,
    );
    const jobs = now.filter((period, line) => active[line]).map((period) => period.job);
    assert.equal(new Set(jobs).size, jobs.length, "one job on two machines");
  }
}

test("no line, person or cleaning unit is used twice at the same moment", () => {
  for (const change of [{}, { crew: 3 }, { crew: 1 }, { cleaners: 2, crew: 6 }]) {
    const config = scarce();
    Object.assign(config.plant, change);
    checkResources(runFactory(config), config.plant);
  }
  const sequence = runFactory(scarce(), { decisions: [{ t: TEN, type: "dispatch", rule: "campaign" }] });
  checkResources(sequence, scarce().plant);
});

test("a line is cleaned exactly when the flavour changes", () => {
  const config = scarce();
  const { des, orders } = runFactory(config);
  des.periods.forEach((list, line) => {
    let last = null;
    let job = null;
    for (const period of list) {
      if (!period.job || !["Cleaning", "Setup", "Running"].includes(period.state)) continue;
      if (period.job !== job) {
        const { flavour } = MATERIALS[orders[period.job - 1].m];
        const changed = last && last !== flavour && line < 3;
        assert.equal(period.state === "Cleaning", !!changed, `line ${line} at ${period.a}`);
        last = flavour;
        job = period.job;
      }
    }
  });
});

test("a rush order at 10:00 changes nothing earlier, and shows which promise moved and why", () => {
  const config = scarce();
  const before = runFactory(config);
  const rush = structuredClone(config);
  rush.orders.push({ type: 0, m: 6, d: 3, q: 150, locked: true });
  const after = runFactory(config, { decisions: [{ t: TEN, type: "replan", config: prepareConfig(rush) }] });
  assert.equal(past(after, TEN), past(before, TEN));
  checkResources(after, config.plant);
  const moved = movedPromises(before, after, TEN);
  assert.ok(moved.some((entry) => entry.later));
  for (const entry of moved) {
    assert.ok(entry.why.length > 10 && before.sales.some((sale) => sale.id === entry.id));
    assert.ok(!entry.order || after.orders.some((order) => order.no === entry.order));
  }
});

test("the player's sequence is followed, and other line gets the job", () => {
  const config = scarce();
  const before = runFactory(config);
  const waiting = before.orders.filter((order) => order.m === 0 && order.ops && order.startAt > TEN);
  const [no] = waiting
    .sort((a, b) => a.startAt - b.startAt)
    .slice(2)
    .map((order) => order.no);
  const run = runFactory(config, { decisions: [{ t: TEN, type: "sequence", line: 3, orders: [no] }] });
  assert.equal(past(run, TEN), past(before, TEN));
  const job = run.orders.find((order) => order.no === no);
  assert.ok(job.startAt > TEN);
  assert.ok(run.des.periods[3].some((period) => period.job === job.id && period.state === "Running"));
  assert.ok(!run.des.periods[2].some((period) => period.job === job.id));
  checkResources(run, config.plant);
});

test("impossible sequences are refused", () => {
  const config = scarce();
  const orders = runFactory(config).orders;
  const bottles = orders.find((order) => order.m === 1 && order.startAt > TEN).no;
  const decide = (decision) => () => runFactory(config, { decisions: [{ t: TEN, ...decision }] });
  assert.throws(decide({ type: "sequence", line: 3, orders: [bottles] }), /cannot make/);
  assert.throws(decide({ type: "sequence", line: 9, orders: [] }), /no such line/);
  assert.throws(decide({ type: "sequence", line: 1, orders: ["X"] }), /no work left/);
  assert.throws(decide({ type: "dispatch", rule: "toString" }), /Unknown rule/);
});

test("comparing plans never ends worse than the best rule, and leaves the past alone", () => {
  const config = scarce();
  const plans = [...comparePlans({ opening: config, decisions: [] }, TEN, 5)].filter(Boolean);
  const rules = plans.filter((plan) => plan.name !== "Search");
  assert.equal(rules.length, Object.keys(DISPATCH_RULES).length);
  const least = Math.min(...rules.map((plan) => plan.run.kpi.late));
  assert.ok(Math.min(...plans.map((plan) => plan.run.kpi.late)) <= least);
  assert.equal(new Set(plans.map((plan) => past(plan.run, TEN))).size, 1);
});

test("a checkpoint after scheduling decisions is exact, and they are saved with the game", () => {
  const opening = scarce();
  const queue = runFactory(opening).orders.filter((order) => order.m === 6 && order.startAt > TEN);
  const decisions = [
    { t: TEN, type: "dispatch", rule: "campaign" },
    { t: TEN, type: "sequence", line: 2, orders: [queue[0].no] },
  ];
  const later = TEN + DAY;
  const [a] = runFactory(opening, { decisions, capture: [later] }).captured;
  const game = { opening, decisions };
  const saved = unpackGames(JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] }))));
  const [b] = runFactory(saved.game.opening, { decisions: saved.game.decisions, capture: [later] }).captured;
  assert.equal(a.fingerprint, b.fingerprint);
  const damaged = JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  damaged.pool.find((entry) => entry.plant).plant.crew = 0;
  assert.throws(() => unpackGames(damaged));
});

// ---- Found by trying to break it ----
test("clearing the sequence gives back the plan without it", () => {
  const config = scarce();
  const clear = [
    { t: TEN, type: "sequence", line: 3, orders: ["FG100-D09-1"] },
    { t: TEN, type: "sequence", line: 3, orders: [] },
  ];
  assert.equal(past(runFactory(config, { decisions: clear }), 28 * DAY), past(runFactory(config), 28 * DAY));
});

test("a cleaning cut short does not count as cleaned", () => {
  const config = scarce();
  const run = runFactory(config);
  const partly = run.orders.find((order) => order.no === "SF220-D04-1"); // put aside, then back
  const cleaning = run.des.periods[0].filter((p) => p.job === partly.id && p.state === "Cleaning").at(-1);
  assert.ok(partly.aside?.length && cleaning, "the case this test needs");
  const t = cleaning.a + 60;
  const closed = runFactory(config, { decisions: [{ t, type: "close", order: partly.no }] });
  const next = closed.des.periods[0].find(
    (p) => p.a >= t && p.job && p.job !== partly.id && p.state !== "Off shift",
  );
  assert.equal(next.state, "Cleaning");
});

test("a smaller crew counts at once", () => {
  const config = scarce();
  const less = structuredClone(config);
  less.plant.crew = 1;
  const t = 7 * DAY + 7 * HOUR;
  const run = runFactory(config, { decisions: [{ t, type: "replan", config: less }] });
  const working = (time) =>
    run.des.at(time).stations.filter((s) => ["Cleaning", "Setup", "Running"].includes(s.state)).length;
  for (let time = t + 1; time < 9 * DAY; time += 300) {
    assert.ok(working(time) <= 1);
  }
});

test("a promise that ends later or misses more packs is reported as later, with a true cause", () => {
  const config = scarce();
  const before = runFactory(config);
  const t = 10 * HOUR;
  const after = runFactory(config, { decisions: [{ t, type: "dispatch", rule: "campaign" }] });
  const sales = (run) => new Map(run.sales.map((sale) => [sale.id, sale]));
  const [was, is] = [sales(before), sales(after)];
  const moved = movedPromises(before, after, t);
  assert.ok(moved.length);
  for (const { id, later, why, order } of moved) {
    const [a, b] = [was.get(id), is.get(id)];
    const worse = b.late > a.late || (b.finished ?? 99) > (a.finished ?? 99) || b.left > a.left;
    assert.equal(later, worse, id);
    if (/makes \S+ later/.test(why)) {
      const ends = (run) => run.orders.find(({ no }) => no === order).finishAt ?? Infinity;
      assert.ok(ends(after) > ends(before), id + ": " + why);
    }
  }
});
