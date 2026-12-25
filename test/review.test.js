// Stage 6: what a run says about itself. How much of the plan was made, why packs were late, and the
// few numbers by which two plans are compared.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MATERIALS } from "../src/engine/catalog.js";
import { costs } from "../src/engine/costs.js";
import * as review from "../src/engine/review.js";
import { runFactory } from "../src/engine/simulate.js";
import { DAY, HOUR, checkRun, dice } from "./checks.js";
import { drawWorld, withWorld } from "../src/engine/world.js";
import { DIAL, HARSH, siteOpening, worldOpening } from "./helpers.js";

const { CAUSES, goodUntil, lateCauses, plannedUntil, planAgainstResult, scorecard, worldCode } = review;
const total = (list) => list.reduce((sum, n) => sum + n, 0);
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-3, `${text}: ${a} and ${b}`);
const play = (opening, decisions) => runFactory(opening, { decisions });
const ANTIBIOTIC = 0;
const VITAMIN = 6;

// ---- Records made by hand ----
const line = (d, q, more) => ({ m: ANTIBIOTIC, d, q, kind: "Production", ...more });
/** Good packs that came into the store at noon. */
const made = (d, q, more) => ({
  t: d * DAY + 12 * HOUR,
  m: ANTIBIOTIC,
  q,
  lot: 1,
  why: "Production",
  ...more,
});
/** A run of which only plans, packs and customer orders are known. */
function record({ plans, orders = [], packs = [], sales = [], pickups = [], change }) {
  const config = siteOpening((plan) => {
    Object.assign(plan.mats[ANTIBIOTIC], { stock: 0, quality: 0 });
    change?.(plan);
  });
  const series = config.mats.map((_, m) => packs.filter((move) => move.m === m));
  const versions = plans.map(({ t, lines }) => ({ t, why: "", lines }));
  return { config, versions, orders, sales, des: { series, pickups } };
}
const month = (run) => planAgainstResult(run).find(({ m, day }) => m === ANTIBIOTIC && day === 27);

test("what is missing was taken out of the plan or not made, and what was added stands apart", () => {
  const cases = [
    // opening, current, good: shortfall, removed, missed, added
    [200, 170, 150, 50, 30, 20, 0],
    [200, 230, 190, 10, 0, 10, 30],
    [200, 170, 180, 20, 20, 0, 0], // more was made than the last plan asked for
    [200, 150, 220, 0, 0, 0, 0],
    [200, 200, 200, 0, 0, 0, 0],
  ];
  for (const [opening, current, good, shortfall, removed, missed, added] of cases) {
    const plans = [
      { t: 0, lines: [line(2, opening)] },
      { t: DAY, lines: [line(2, current)] },
    ];
    const run = record({ plans, packs: [made(2, good)] });
    const expected = { opening, current, good, shortfall, removed, missed, added };
    assert.deepEqual(month(run), { m: ANTIBIOTIC, day: 27, ...expected });
  }
});

test("packs made one week late are missing in the first week and not in the month", () => {
  const run = record({ plans: [{ t: 0, lines: [line(4, 100), line(9, 50)] }], packs: [made(8, 100)] });
  const rows = planAgainstResult(run).filter(({ m }) => m === ANTIBIOTIC);
  assert.deepEqual(
    rows.map(({ day, opening, shortfall }) => [day, opening, shortfall]),
    [
      [6, 100, 100],
      [13, 150, 50],
      [20, 150, 50],
      [27, 150, 50],
    ],
  );
  run.des.series[ANTIBIOTIC].push(made(15, 50));
  assert.equal(month(run).shortfall, 0);
  // Sunday at midnight the next week has begun, for packs and for plans.
  run.des.series[ANTIBIOTIC] = [{ ...made(7, 100), t: 7 * DAY }];
  run.versions.push({ t: 7 * DAY, why: "", lines: [] });
  const { good, current, shortfall } = planAgainstResult(run)[0];
  assert.deepEqual([good, current, shortfall], [0, 100, 100]);
});

test("the plan at a moment: the last version, what the mornings added, and nothing that cannot come", () => {
  const order = (d, q, more) => line(d, q, { made: 2 * DAY, dropped: null, ...more });
  const run = record({
    plans: [
      { t: 0, lines: [line(2, 100), line(3, 7, { kind: "Quality release" })] },
      { t: DAY, lines: [line(2, 80), line(2, 9, { kind: "No source" }), line(2, 9, { m: VITAMIN })] },
      { t: 5 * DAY, lines: [line(2, 60)] },
    ],
    orders: [
      order(2, 80, { made: 0 }), // in the version already
      order(3, 10),
      order(3, 20, { dropped: 3 * DAY }),
      order(3, 4, { closedFrom: 12, made: 4 * DAY }), // ended early by the player later on
      order(3, 5, { kind: "Invalid version" }),
    ],
    packs: [
      made(1, 40),
      made(1, 5, { lot: 0 }), // opening stock
      made(2, 6, { why: "Returned" }),
      made(2, 7, { why: "Quality release" }),
      made(2, 0, { why: "Rejected at inspection" }),
      made(3, -30, { why: "To the dock", lot: 0 }),
      made(3, 10),
    ],
  });
  const plan = (day, t) => plannedUntil(run, ANTIBIOTIC, day, t);
  assert.equal(plan(27), 100);
  assert.equal(plan(27, 0), 100);
  assert.equal(plan(27, DAY), 80);
  assert.equal(plan(27, 2 * DAY), 110);
  assert.equal(plan(2, 2 * DAY), 80);
  assert.equal(plan(27, 3 * DAY), 90);
  assert.equal(plan(27, 4 * DAY), 102);
  assert.equal(plan(27, 5 * DAY), 60);
  assert.equal(goodUntil(run, ANTIBIOTIC, 3 * DAY), 40);
  assert.equal(goodUntil(run, ANTIBIOTIC, 4 * DAY), 50);
});

test("each late pack has the first cause that explains it", () => {
  const truck = (d, state = "Gone") => ({ d, state, leave: d * DAY + 16.5 * HOUR });
  const sale = (d, q, late, m = ANTIBIOTIC) => ({ id: "SO-" + d, m, d, q, late });
  const plans = [
    { t: 0, lines: [line(1, 100), line(3, 60)] },
    { t: DAY, lines: [line(1, 100), line(3, 40)] },
    { t: 4 * DAY, lines: [line(1, 100)] }, // after the truck: too late to be the reason
  ];
  const causesOf = (more) => {
    const { total: all, orders } = lateCauses(record({ plans, ...more }));
    assert.deepEqual(
      all,
      CAUSES.map((_, k) => total(orders.map(({ causes }) => causes[k]))),
    );
    return orders.map(({ causes }) => causes);
  };
  // 10 in stock, 100 for the first order, so 60 are left for the second in the opening plan and 40 later.
  const change = ({ mats }) => (mats[ANTIBIOTIC].stock = 10);
  const sales = [sale(2, 110, 0), sale(3, 90, 80)];
  const packs = [made(1, 100), made(3, 25)];
  const pickups = [truck(2), truck(3), truck(4)];
  assert.deepEqual(causesOf({ change, sales, packs, pickups }), [[30, 20, 15, 15]]);
  // More came in time than the last plan asked for: those packs need no cause.
  const emptied = [
    { t: 0, lines: [line(3, 60)] },
    { t: DAY, lines: [] },
  ];
  assert.deepEqual(causesOf({ plans: emptied, sales: [sale(3, 90, 65)], packs: [made(1, 25)], pickups }), [
    [30, 35, 0, 0],
  ]);
  // The truck that stays away is still the one that should have brought them.
  assert.deepEqual(causesOf({ change, sales, packs, pickups: [truck(2), truck(3, "Missed")] }), [
    [30, 20, 15, 15],
  ]);
  // Made after the truck left is not made in time.
  const evening = [made(1, 100), { ...made(3, 25), t: 3 * DAY + 17 * HOUR }];
  assert.deepEqual(causesOf({ change, sales, packs: evening, pickups }), [[30, 20, 30, 0]]);
  // A truck that is at the customer only the next morning does not count for this day.
  const slow = (plan) => {
    change(plan);
    plan.site.delivery.drive = 8;
  };
  assert.deepEqual(causesOf({ change: slow, sales, packs, pickups }), [[30, 20, 30, 0]]);
  // Quality stock counts from its release on, and the other product has a queue of its own.
  const tested = (release) => (plan) => {
    change(plan);
    Object.assign(plan.mats[ANTIBIOTIC], { quality: 30, release });
  };
  assert.deepEqual(causesOf({ change: tested(3), sales, packs, pickups }), [[0, 20, 15, 45]]);
  assert.deepEqual(causesOf({ change: tested(4), sales, packs, pickups }), [[30, 20, 15, 15]]);
  assert.deepEqual(causesOf({ change, sales: [sale(1, 500, 0, VITAMIN), ...sales], packs, pickups }), [
    [30, 20, 15, 15],
  ]);
});

// ---- Real runs ----
/** Every rule of the review, for any run with a site. */
function checkReview(run) {
  for (const row of planAgainstResult(run)) {
    const { m, day, opening, current, good, shortfall, removed, missed, added } = row;
    const text = MATERIALS[m].name + " until day " + day;
    assert.ok(
      [opening, current, good, shortfall, removed, missed, added].every((n) => n >= 0),
      text,
    );
    near(removed + missed, shortfall, text);
    near(shortfall, Math.max(0, opening - good), text);
    assert.ok(!added || !removed, text + " is added and removed at once");
  }
  const { total: all, orders } = lateCauses(run);
  const late = run.sales.filter((sale) => sale.late > 0);
  assert.deepEqual(orders.map(({ id }) => id).sort(), late.map(({ id }) => id).sort());
  for (const { id, late: packs, causes } of orders) {
    assert.ok(
      causes.every((n) => n >= 0),
      id + " has a cause below zero: " + causes,
    );
    near(total(causes), packs, id);
  }
  near(total(all), run.kpi.late, "causes and late packs");

  const card = scorecard(run);
  const { value, bought, process, packs, cost, lines, hours } = card;
  assert.deepEqual(card.causes, all);
  near(bought + process + packs, value, "stock groups");
  near(total(Object.values(lines)), cost, "cost lines");
  near(cost - lines.used, costs(run).total, "the bill");
  assert.ok(Object.values(hours).every((n) => n >= 0));
  assert.ok(JSON.stringify(card).length < 1024, "a card is too large to keep many");
  assert.deepEqual(JSON.parse(JSON.stringify(card)), card, "a card is not plain data");
}

test("30 random games: every late pack has one cause, and every sum adds up", () => {
  const seen = CAUSES.map(() => 0);
  for (let number = 1; number <= 30; number++) {
    const { whole, chance, pick } = dice(number);
    const change = ({ mats, plant, shifts, site }) => {
      mats.forEach((mat) => (mat.ss = Math.round(mat.ss * pick(0, 1, 1, 3))));
      plant.crew = whole(3, 8);
      shifts.forEach((shift) => (shift.hours = pick(8, 10, 10, 12)));
      site.lanes = pick(3, 8);
      site.returns.every = pick(2, 25);
      if (chance(0.3)) {
        Object.assign(mats[ANTIBIOTIC], { quality: 50, release: whole(0, 10) });
      }
      if (chance(0.3)) {
        Object.assign(mats[VITAMIN], { mrp: "M0", weeks: [0, 0, 0, 0].map(() => whole(0, 300)) });
      }
      if (chance(0.2)) {
        Object.assign(mats[VITAMIN], { source: "X", buy: true });
      }
    };
    const opening = worldOpening({ seed: number, dial: chance(0.5) ? DIAL : HARSH, change });
    const next = structuredClone(opening);
    next.plant.crew = whole(1, 8);
    next.orders = next.orders.filter(({ type }) => type !== 1 || chance(0.7));
    const today = whole(2, 15);
    next.orders = [
      ...opening.orders.filter(({ d }) => d <= today),
      ...next.orders.filter(({ d }) => d > today),
    ];
    const run = play(opening, [
      { t: today * DAY + 10 * HOUR, type: "replan", config: next },
      { t: today * DAY + 11 * HOUR, type: "truck", d: today + 7 - (today % 7) },
    ]);
    checkReview(run);
    lateCauses(run).total.forEach((packs, k) => (seen[k] += packs));
  }
  assert.ok(
    seen.every((packs) => packs > 100),
    "a cause hardly ever comes up: " + seen,
  );
});

const CALM = { ...DIAL, gapOf: [], stops: 0, missed: 0 };
/** A calm month in which the player says how many antibiotic packs each week makes. */
const byWeek = (weeks) =>
  worldOpening({
    dial: CALM,
    change: ({ mats }) => Object.assign(mats[ANTIBIOTIC], { mrp: "M0", weeks }),
  });

test("a third week that is made smaller during the run shows up as removed", () => {
  const opening = byWeek([600, 700, 800, 650]);
  const less = structuredClone(opening);
  less.mats[ANTIBIOTIC].weeks[2] = 300;
  const [kept, cut] = [
    play(opening),
    play(opening, [{ t: 3 * DAY + 10 * HOUR, type: "replan", config: less }]),
  ];
  checkRun(cut, (t) => (t < 3 * DAY + 10 * HOUR ? opening : less));
  [kept, cut].forEach(checkReview);
  const REMOVED = 1;
  assert.equal(lateCauses(kept).total[REMOVED], 0);
  assert.ok(lateCauses(cut).total[REMOVED] > 200, String(lateCauses(cut).total));
  const row = (run, day) => planAgainstResult(run).find((one) => one.m === ANTIBIOTIC && one.day === day);
  assert.equal(row(cut, 13).removed, 0);
  assert.equal(row(cut, 20).opening - row(cut, 20).current, 500);
  assert.deepEqual([row(cut, 27).removed, row(cut, 27).missed], [500, 0]);
  // The same small week from the start was never in the plan.
  const [never, removed] = lateCauses(play(less)).total;
  assert.ok(never > 200 && removed === 0, never + " and " + removed);
  // A later replan does not change what could be read at that time.
  const then = 3 * DAY + 9 * HOUR;
  for (const day of [6, 27]) {
    assert.equal(plannedUntil(cut, ANTIBIOTIC, day, then), plannedUntil(kept, ANTIBIOTIC, day, then));
  }
  assert.equal(goodUntil(cut, ANTIBIOTIC, then), goodUntil(kept, ANTIBIOTIC, then));
});

test("a truck that stays away gives packs that were made and not delivered in time", () => {
  const opening = byWeek([900, 700, 800, 650]); // enough packs are made early
  const alone = structuredClone(opening);
  alone.site.pickup.missed = [9, 10]; // Wednesday and Thursday
  const DELIVERY = 3;
  const [calm, missed] = [opening, alone].map((config) => {
    const run = play(config);
    checkReview(run);
    return lateCauses(run).total;
  });
  assert.equal(calm[DELIVERY], 0);
  // Most of what it costs. The rest: the pack store is full, so the lines wait too.
  const more = total(missed) - total(calm);
  assert.ok(more > 0 && missed[DELIVERY] > more / 2, missed + " against " + calm);
});

// ---- The scorecard ----
test("the card of a month in which 40 packs leave and nothing is made", () => {
  const run = play(
    siteOpening((config) => {
      config.orders = [{ type: 0, m: ANTIBIOTIC, d: 4, q: 40, locked: true }];
      config.mats.forEach((mat, m) => Object.assign(mat, { ss: 0, quality: 0, stock: m ? 0 : 40 }));
      config.site.pickup.missed = [];
    }),
  );
  const card = scorecard(run);
  assert.deepEqual([card.service, card.late, card.causes], [100, 0, [0, 0, 0, 0]]);
  // 6 vials of 0.5 L bulk (0.25 L broth at 2.40) and glass at 0.16, and a carton at 0.32
  const pack = 6 * (0.5 * 0.25 * 2.4 + 0.16) + 0.32;
  near(card.packs, (3 * 40 * pack) / 28, "packs on the evenings of D01 to D03");
  assert.deepEqual([card.bought, card.process], [0, 0]);
  near(card.lines.used, 40 * pack, "stock used up");
  near(card.cost, 33600 + 5600 + 5600 + 3600 + 4.8 + 40 * pack, "cost");
  assert.deepEqual(card.hours, { waiting: 0, repair: 0, people: 0, blocked: 0 });
});

test("stock counts wherever it stands, and what is still in inspection is not used up", () => {
  const still = (quality) =>
    play(
      siteOpening((config) => {
        config.orders = [];
        config.mats.forEach((mat) => Object.assign(mat, { ss: 0, quality: 0, stock: 0 }));
        config.mats[ANTIBIOTIC].release = 28;
        config.mats[ANTIBIOTIC].quality = quality;
        config.mats[3].stock = 10; // broth at 2.40
        config.mats[2].stock = 20; // bulk at 0.60
        config.site.pickup.missed = [];
      }),
    );
  const [without, tested] = [0, 30].map((quality) => scorecard(still(quality)));
  near(without.bought, 24, "bought");
  near(without.process, 12, "in process");
  assert.deepEqual([without.lines.used, tested.lines.used], [0, 0]);
  assert.equal(without.service, null, "nobody ordered anything");
  // Packs on the dock and bulk under test are on the site too.
  const run = still(0);
  Object.assign(run.snap[0], { dock: run.snap[0].dock.map((q, m) => (m === ANTIBIOTIC ? 28 : q)) });
  Object.assign(run.snap[1], { quarantine: run.snap[1].stock.map((_, m) => (m === 2 ? 280 : 0)) });
  const card = scorecard(run);
  near(card.packs, 3.08, "a pack on the dock");
  near(card.process, 12 + 6, "bulk under test");
});

test("the code of a world says whether two plans had the same one", () => {
  const plan = siteOpening();
  const codeOf = (config, dial, seed) => worldCode(withWorld(config, drawWorld(dial, seed)));
  const code = codeOf(plan, CALM, 5);
  const other = siteOpening(({ mats, plant }) => {
    mats[4].ss = 900;
    plant.crew = 7;
  });
  assert.equal(codeOf(other, CALM, 5), code, "the plan is not part of the world");
  // The seed and the dial only say where the lists came from.
  assert.equal(codeOf(plan, { ...CALM, gapChance: [1, 1] }, 5), code);
  const nothing = { ...CALM, demand: [] };
  assert.equal(codeOf(plan, nothing, 6), codeOf(plan, nothing, 5));
  const changes = [{ swing: 36 }, { stops: 1 }, { missed: 1 }, { gapOf: [4], gapChance: [100, 100] }];
  const codes = [
    code,
    codeOf(plan, CALM, 6),
    ...changes.map((dial) => codeOf(plan, { ...CALM, ...dial }, 5)),
  ];
  assert.equal(new Set(codes).size, codes.length);
  assert.notEqual(worldCode(siteOpening()), worldCode(siteOpening(({ site }) => (site.pickup.missed = []))));
});
