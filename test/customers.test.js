// "Who comes first": customers with their own prices and fees, and who gets packs when they run short.
import assert from "node:assert/strict";
import { test } from "node:test";
import { costs, customerBill } from "../src/engine/costs.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { scorecard } from "../src/engine/review.js";
import { against, describePlan, refusePlans } from "../src/engine/study.js";
import { lateReason } from "../src/ui/late.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";
import { checkRun } from "./checks.js";
import { HARSH } from "./helpers.js";
import { drawWorld, withWorld } from "../src/engine/world.js";

const DAY = 86400;
const opening = (change = () => {}) => {
  const config = prepareConfig(createScenario(9));
  change(config);
  return config;
};
const ranked = (...rank) => opening(({ site }) => (site.rank = rank));
const same = runFactory(opening());
const first = runFactory(ranked(1, 3, 2));
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 0.01, `${text}: ${a} and ${b}`);

test("with the same turn for all, the plant does what it does in Plan the month", () => {
  const month = runFactory(prepareConfig(createScenario(8)));
  const plain = ({ c: _c, ...sale }) => sale;
  assert.deepEqual(same.sales.map(plain), month.sales);
  assert.deepEqual(same.des.events, month.des.events);
  assert.deepEqual(same.des.moves, month.des.moves);
});

test("a change of customers does not change what they order", () => {
  const { dial } = createScenario(9).world;
  const orders = (customers) =>
    drawWorld({ ...dial, customers }, 7).world.sales.map(({ c: _c, id: _id, ...sale }) => sale);
  assert.deepEqual(orders([100, 0, 0]), orders([0, 50, 50]));
  assert.ok(drawWorld({ ...dial, customers: [0, 100, 0] }, 7).world.sales.every(({ c }) => c === 1));
});

test("the turn decides who gets packs, not how many are made", () => {
  for (const rank of [
    [1, 2, 2],
    [2, 1, 2],
    [2, 2, 1],
  ]) {
    const run = runFactory(ranked(...rank));
    checkRun(run, () => run.config);
    const c = rank.indexOf(1);
    assert.ok(customerBill(run)[c].late <= customerBill(same)[c].late, "customer " + c);
  }
  assert.ok(customerBill(first)[0].late < customerBill(same)[0].late);
});

test("sales, fees and margin add up, per customer and in total", () => {
  for (const run of [same, first]) {
    checkRun(run, () => run.config);
    const bill = customerBill(run);
    const total = (key) => bill.reduce((all, one) => all + one[key], 0);
    const lines = Object.fromEntries(costs(run).lines.map(({ key, amount }) => [key, amount]));
    near(total("fees"), lines.late + lines.missing, "fees");
    near(total("packs"), run.kpi.total, "ordered");
    near(total("late"), run.kpi.late, "late");
    near(total("open"), run.kpi.backlog, "open");
    near(run.kpi.revenue - run.kpi.siteCost, run.kpi.margin, "margin");
    run.snap.forEach(({ owed, backlog }, day) => near(owed[0] + owed[1] + owed[2], backlog, "D" + (day + 1)));
  }
});

test("one order by hand: 40 packs in stock bring the price of its customer", () => {
  for (const [c, price] of [
    [undefined, 24],
    [1, 31],
  ]) {
    const config = opening((plan) => {
      plan.orders = [{ id: "SO-1", type: 0, m: 0, d: 4, q: 40, locked: true, ...(c && { c }) }];
      plan.mats.forEach((mat, m) => Object.assign(mat, { ss: 0, quality: 0, stock: m ? 0 : 40 }));
      plan.site.pickup.missed = [];
      Object.assign(plan.world, { sales: [], gaps: [], stops: [] });
    });
    const run = runFactory(config);
    near(run.kpi.revenue, 40 * price, "sales");
    assert.equal(customerBill(run)[c ?? 0].arrived, 40);
  }
});

test("a new turn at 10:00 leaves everything before it as it was, prices stay fixed", () => {
  const t = 11 * DAY + 10 * 3600;
  const play = (config) => runFactory(opening(), { decisions: [{ t, type: "replan", config }] });
  const kept = play(opening());
  const run = play(ranked(1, 3, 2));
  checkRun(run, () => run.config);
  const before = ({ des }) => des.events.filter((event) => event.t < t);
  assert.deepEqual(before(run), before(kept));
  assert.deepEqual(before(run), before(same));
  assert.notDeepEqual(run.des.moves, kept.des.moves);
  assert.throws(() => play(opening(({ customers }) => (customers[0].late = 9))), /Prices and fees/);
});

test("a late order says who got its packs, and never names one whose turn is later", () => {
  const config = withWorld(ranked(2, 3, 1), drawWorld(createScenario(9).world.dial, 7));
  const run = runFactory(config);
  const reason = (id) =>
    lateReason(
      run.sales.find((sale) => sale.id === id),
      null,
      run,
    );
  assert.equal(reason("SO-W3"), "The packs went to Wholesaler first");
  for (const sale of run.sales.filter(({ c, late }) => c === 2 && late > 0)) {
    assert.doesNotMatch(reason(sale.id), /went to/);
  }
  for (const sale of same.sales.filter(({ late }) => late > 0)) {
    assert.doesNotMatch(lateReason(sale, null, same), /went to/);
  }
});

test("Compare tells the turn apart, gives the margin a verdict and refuses other prices", () => {
  const [base, plan] = [opening(), ranked(1, 3, 2)];
  assert.deepEqual(describePlan(base, plan), [
    "Clinics: turn 3 instead of 1",
    "Wholesaler: turn 2 instead of 1",
  ]);
  assert.equal(refusePlans([base, plan]), null);
  const dear = opening(({ customers }) => (customers[1].price[0] = 40));
  assert.match(refusePlans([base, dear]), /prices and fees of the customers/);
  const cards = [same, first].map(scorecard);
  assert.equal(cards[0].world, cards[1].world);
  const { margin } = against([cards[0]], [cards[1]]);
  near(margin.mean, cards[1].margin - cards[0].margin, "margin");
  const { customers: _c, ...month } = scorecard(runFactory(prepareConfig(createScenario(8))));
  assert.ok(!("margin" in against([month], [month])));
});

test("harsh futures still finish with any turn", () => {
  const { dial } = createScenario(9).world;
  for (const seed of [3, 11]) {
    const config = withWorld(ranked(3, 1, 2), drawWorld({ ...HARSH, customers: dial.customers }, seed));
    const run = runFactory(config);
    checkRun(run, () => run.config);
  }
});

test("a saved game keeps its customers, and damaged ones are refused", () => {
  const start = opening();
  start.orders.push({ id: "SO-900", type: 0, m: 0, d: 9, q: 20, locked: true, c: 2 });
  start.lastLine = 900;
  const game = {
    opening: start,
    decisions: [{ t: 36000, type: "replan", config: { ...start, site: { ...start.site, rank: [1, 3, 2] } } }],
  };
  const file = () => JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  assert.deepEqual(unpackGames(file()).game, game);
  const damage = {
    "no customers": (config) => delete config.customers,
    "two customers": (config) => config.customers.pop(),
    "a name": (config) => (config.customers[0].name = "<b>"),
    "a price as text": (config) => (config.customers[0].price[0] = "<b>"),
    "a price below 0": (config) => (config.customers[0].price[6] = -1),
    "no price for vitamin": (config) => delete config.customers[1].price[6],
    "a fee that is missing": (config) => delete config.customers[2].late,
    "no turn": (config) => delete config.site.rank,
    "turn 4": (config) => (config.site.rank[1] = 4),
    "turn 1.5": (config) => (config.site.rank[1] = 1.5),
    "shares that are not 100": (config) => (config.world.dial.customers = [50, 50, 50]),
    "an order for customer 3": (config) => (config.world.sales[0].c = 3),
    "an order for nobody": (config) => delete config.world.sales[0].c,
    "a line for customer -1": (config) => (config.orders.at(-1).c = -1),
    "a forecast with a customer": (config) => (config.orders.find(({ type }) => type === 1).c = 1),
  };
  for (const [name, change] of Object.entries(damage)) {
    const saved = file();
    change(saved.pool[saved.game.opening]);
    assert.throws(() => unpackGames(saved), /Not a valid Lineworks file/, name);
  }
});
