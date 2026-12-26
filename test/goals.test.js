// A goal counts for a plan, not for a changed plant.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUDGETS,
  MARGIN_GOALS,
  SERVICE_GOALS,
  asGiven,
  billMargin,
  bentRules,
  crookedDeal,
  holdsUp,
  otherMonths,
  standing,
} from "../src/engine/goals.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { scorecard } from "../src/engine/review.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { clone } from "../src/engine/util.js";

const SCENES = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const plan = (scene, change = () => {}) => {
  const opening = createScenario(scene);
  change(opening);
  return { opening: prepareConfig(opening), decisions: [] };
};
const play = (game) => standing(game, runFactory(game.opening, { decisions: game.decisions }));
const keys = (game) => bentRules(game).map(({ key }) => key);

test("every scenario starts honest, below its goal, and the Sandbox has none", () => {
  for (const scene of SCENES) {
    const now = play(plan(scene));
    assert.deepEqual(now.bent, [], "scenario " + scene);
    assert.ok(now.keepsSales && !now.isOnTime && !now.isWon, "scenario " + scene);
  }
  assert.equal(play(plan(0)), null);
});

test("what a planner decides bends nothing", () => {
  for (const scene of SCENES) {
    const game = plan(scene, (config) => {
      config.shifts.forEach((shift) => Object.assign(shift, { hours: 10, weekend: true }));
      config.mats.forEach((mat) => Object.assign(mat, { ss: 99, early: 1, version: 1, least: 10 }));
      config.mats[1].lot = "FX";
      config.mats[4].allocation = "B";
      config.mats[4].vendors[0].allowed = false;
      if (config.plant) config.plant.crew += 1;
      if (config.quality) config.quality.most -= 40;
      if (config.site) {
        config.site.forklifts = 2;
        config.site.repair.teams = 2;
      }
      config.orders.push({ type: 1, m: 0, d: 20, q: 50, locked: true });
      config.orders.push({ type: 7, m: 0, d: 20, q: 50, locked: true });
    });
    assert.deepEqual(keys(game), [], "scenario " + scene);
  }
});

test("goods from nothing and removed trouble do not count", () => {
  const free = play(plan(3, ({ mats }) => (mats[0].stock = 9999)));
  assert.ok(free.isOnTime);
  assert.equal(free.isWon, false);
  assert.equal(free.bent[0].name, "Antibiotic pack: opening stock, 9,927 packs more");
  assert.deepEqual(keys(plan(7, ({ site }) => (site.pickup.missed = []))), ["trucks"]);
  assert.deepEqual(keys(plan(3, ({ shifts }) => (shifts[1].out = -1))), ["stop.1"]);
  assert.deepEqual(keys(plan(2, ({ mats }) => (mats[4].vendors[0].delay = 0))), ["terms.4"]);
  assert.deepEqual(keys(plan(1, ({ mats }) => (mats[0].versions[0].ops[0].rate = 900))), ["recipe.0"]);
  const bring = (type, d) => plan(2, ({ orders }) => orders.push({ type, m: 4, d, q: 5000, locked: true }));
  assert.deepEqual(keys(bring(6, 1)), ["receipts"]);
  assert.deepEqual(keys(bring(4, 0)), ["receipts"], "no supplier is that fast");
  assert.deepEqual(keys(bring(4, 9)), []);
  const late = plan(3);
  late.decisions.push({ t: 9, type: "replan", config: plan(3, ({ mats }) => (mats[3].lead = 0)).opening });
  assert.deepEqual(keys(late), ["terms.3"], "a replan is looked at too");
});

test("a customer order that is gone does not count", () => {
  const game = plan(1, (config) => (config.orders = config.orders.filter(({ d }) => d !== 8)));
  assert.equal(play(game).keepsSales, false);
});

test("putting back what is given keeps the plan", () => {
  for (const scene of SCENES) {
    const { opening } = plan(scene, (config) => {
      config.mats[4].stock = 1;
      config.mats[4].vendors[0].lead = 0;
      config.mats[0].ss = 77;
      config.shifts[0].hours = 11;
      config.shifts[1].out = 3;
      config.orders.push({ type: 6, m: 4, d: 1, q: 90, locked: true });
      if (config.site) config.site.pickup.missed = [1, 2, 3];
    });
    assert.notDeepEqual(bentRules({ opening }), []);
    const fair = prepareConfig(asGiven(opening));
    assert.deepEqual(bentRules({ opening: fair }), [], "scenario " + scene);
    assert.equal(fair.mats[0].ss, 77);
    assert.equal(fair.shifts[0].hours, 11);
  }
});

test("the budget pays a good plan, and not work around the clock", () => {
  const good = {
    1: ({ mats, shifts }) => ((mats[0].version = 1), (shifts[2].hours = 10)),
    2: ({ mats }) => (mats[4].allocation = "B"),
    3: ({ shifts }) => (shifts[2].hours = 10),
    4: ({ mats, shifts }) => ((mats[0].version = 1), (shifts[1].hours = 7)),
    5: ({ mats }) => [0, 6].forEach((m) => (mats[m].version = 1)),
    6: ({ mats }) => Object.assign(mats[1], { lot: "FX", size: 1440 }),
    8: ({ mats }) => (mats[4].allocation = "B"),
    9: ({ mats }) => (mats[4].allocation = "B"),
  };
  for (const [scene, change] of Object.entries(good)) {
    const now = play(plan(+scene, change));
    assert.ok(now.isWon && now.isInBudget, `scenario ${scene}: ${now.service}% for ${now.cost}`);
  }
  const truck = plan(7);
  truck.decisions.push({ t: 9 * 86400 + 54300, type: "truck", d: 10 });
  const now = play(truck);
  assert.ok(now.isWon && now.isInBudget, "one truck");
  for (const scene of SCENES) {
    const always = play(plan(scene, ({ shifts }) => shifts.forEach((s) => Object.assign(s, { hours: 24, weekend: true }))));
    assert.ok(always.cost > 2 * BUDGETS[scene], "scenario " + scene);
  }
});

test("the third star tells a sturdy plan from a lucky one", () => {
  const average = (game) => {
    const months = otherMonths(game);
    assert.equal(months.length, 20);
    return months.map(({ config, decisions }) => runFactory(config, { decisions }).kpi.service);
  };
  const bestVendor = average(plan(2, ({ mats }) => (mats[4].allocation = "B")));
  assert.ok(holdsUp(bestVendor, SERVICE_GOALS[2]));
  const truck = plan(7);
  truck.decisions.push({ t: 9 * 86400 + 54300, type: "truck", d: 10 });
  assert.equal(holdsUp(average(truck), SERVICE_GOALS[7]), false);
  assert.deepEqual(otherMonths(plan(1)), otherMonths(plan(1)), "always the same months");
  assert.notEqual(otherMonths(plan(8))[0].config.world.seed, 1);
  const game = plan(1);
  const before = clone(game);
  otherMonths(game);
  assert.deepEqual(game, before);
});

test("the crooked tycoon: a favour has a price, and too many bring the inspector", () => {
  const deal = (stock) => crookedDeal(play(plan(3, ({ mats, shifts }) => ((mats[0].stock = stock), (shifts[2].hours = 9)))));
  const small = deal(600);
  assert.ok(small.isDone && small.risk < 100 && small.bribes > 0);
  const greedy = deal(9999);
  assert.ok(greedy.isRaided && !greedy.isDone);
  assert.equal(crookedDeal(play(plan(2, ({ mats }) => (mats[4].allocation = "B")))).isDone, false, "honest");
});

test("a larger store has a price, and does not win both stars by itself in the tight scenarios", () => {
  const larger = (scene, m, more) => play(plan(scene, ({ limits }) => (limits[m] += more)));
  assert.equal(play(plan(6)).rooms, 0);
  assert.equal(larger(6, 0, -80).rooms, 0, "a smaller one gives nothing back");
  assert.equal(larger(1, 0, 100).rooms, 2000);
  assert.equal(larger(6, 1, 60).rooms, 1090);
  assert.equal(larger(6, 2, 80).rooms, 1240);
  for (const [scene, m, more] of [[4, 0, 40], [4, 0, 100], [6, 0, 20], [6, 1, 60], [6, 2, 80], [6, 8, 120]]) {
    const now = larger(scene, m, more);
    assert.ok(now.isWon && !now.isInBudget, `scenario ${scene}, store ${m}: ${now.service}% for ${now.cost}`);
  }
  assert.ok(larger(1, 0, 100).isInBudget, "in Rush order it is a fair choice");
});

test("only Who comes first asks for a margin, the others keep their budget", () => {
  assert.deepEqual(Object.keys(MARGIN_GOALS), ["9"]);
  for (const scene of SCENES) {
    const now = play(plan(scene));
    assert.equal(now.marginGoal, MARGIN_GOALS[scene] ?? null, "scenario " + scene);
    assert.equal(now.isPaying, scene === 9 ? now.margin >= 30000 : now.cost <= BUDGETS[scene], "scenario " + scene);
  }
});

const vials = (crew, more = {}, rank = [1, 1, 1]) =>
  plan(9, ({ mats, plant, site }) => {
    Object.assign(mats[4], { allocation: "Split", ...more });
    plant.crew = crew;
    site.rank = rank;
  });

test("Who comes first: the answer of Plan the month is on time and in budget, but does not pay", () => {
  for (const rank of [[1, 1, 1], [1, 2, 3], [1, 3, 2]]) {
    const now = play(vials(6, {}, rank));
    assert.ok(now.isWon && now.isInBudget && !now.isPaying, `${rank}: ${now.margin}`);
  }
  const lean = play(vials(5, { early: 2 }));
  const { opening } = vials(5, { early: 2 });
  assert.ok(Math.abs(billMargin(scorecard(runFactory(opening))) - lean.margin) < 0.01, "one margin on every screen");
  assert.ok(lean.isWon && lean.isPaying, `${lean.service}% with ${lean.margin}`);
});

test("Who comes first: vials ahead of time hold the margin in other futures, the turn alone does not", () => {
  const holds = (game) => {
    const cards = otherMonths(game).map(({ config, decisions }) => scorecard(runFactory(config, { decisions })));
    const services = cards.map(({ service }) => service);
    assert.ok(holdsUp(services, SERVICE_GOALS[9]), "on time in both");
    return holdsUp(services, SERVICE_GOALS[9], cards.map(billMargin), MARGIN_GOALS[9]);
  };
  assert.equal(holds(vials(5, {}, [1, 2, 3])), false);
  assert.equal(holds(vials(5, { early: 2 })), true);
});

test("high speed has a price per lot, and does not win both stars of Two medicines by itself", () => {
  const fast = (scene, list, change = () => {}) =>
    play(plan(scene, (config) => (list.forEach((m) => (config.mats[m].version = 1)), change(config))));
  assert.equal(play(plan(4)).fast, 0);
  assert.equal(fast(7, [0, 6]).fast, 0, "with a dock the bill counts");
  for (const list of [[0], [0, 6], [0, 2, 8], [0, 1, 2, 6, 7, 8]]) {
    const now = fast(4, list);
    assert.ok(now.fast > 0 && now.isWon && !now.isInBudget, `${list}: ${now.service}% for ${now.cost}`);
  }
  const chosen = play(plan(4, ({ mats }) => Object.assign(mats[0], { anyVersion: true, versions: mats[0].versions.map((v, k) => (k ? v : { ...v, max: 1 })) })));
  assert.equal(chosen.fast, fast(4, [0]).fast, "also when MRP chooses it");
  // Real plans: pay for the speed or for an hour of packing with hours that filling does not need.
  const filling = ({ shifts }) => (shifts[1].hours = 7);
  const plans = [
    fast(4, [0], filling),
    fast(4, [], (config) => (filling(config), (config.shifts[2].hours = 9))),
  ];
  for (const now of plans) {
    assert.ok(now.isWon && now.isInBudget, `${now.service}% for ${now.cost}`);
  }
  assert.equal(plans[1].fast, 0);
});
