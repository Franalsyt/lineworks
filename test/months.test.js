// Stage 6: the month plan. Six months in rows of a few numbers, checked against lines, people and power.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultMonths,
  limitOf,
  monthConfig,
  monthOne,
  planMonths,
  publishMonth,
  roughCheck,
  scaleRow,
  split,
} from "../src/engine/months.js";
import { createPlanner } from "../src/engine/planning.js";
import { runFactory } from "../src/engine/simulate.js";
import { checkConfig } from "../src/ui/savefile.js";
import { checkRun, dice } from "./checks.js";
import { siteOpening, worldOpening } from "./helpers.js";

const PRODUCTS = [0, 6];
const total = (list) => list.reduce((sum, value) => sum + value, 0);
const forecast = (config, m) => config.orders.filter((line) => line.type === 1 && line.m === m);
const packs = (config, m) => total(forecast(config, m).map(({ q }) => q));
const opening = worldOpening();
const first = monthOne(opening);
const month4 = defaultMonths()[2];
const checkOf = (row, start) => roughCheck(monthConfig(opening, row, start));

test("a quantity is split into whole parts that add up, and a closed week gets nothing", () => {
  assert.deepEqual(split(10, [1, 1, 1]), [3, 4, 3]);
  const next = dice(11).whole;
  for (let k = 0; k < 1000; k++) {
    const weights = Array.from({ length: 1 + next(0, 20) }, () => next(0, 7));
    weights.push(1 + next(0, 5));
    const closed = next(0, weights.length - 2);
    weights[closed] = 0;
    const quantity = next(0, 200000);
    const parts = split(quantity, weights);
    assert.equal(total(parts), quantity);
    assert.ok(parts.every((part) => Number.isInteger(part) && part >= 0));
    assert.equal(parts[closed], 0);
  }
  assert.deepEqual(split(0, [0, 0]), [0, 0]);
});

test("month 1 is read from the planning data", () => {
  assert.deepEqual(first, { volume: 19846, make: null, mix: 85, hours: 10, crew: 6 });
  const weekly = structuredClone(opening);
  Object.assign(weekly.mats[0], { mrp: "M0", weeks: [600, 700, 800, 500] });
  assert.equal(monthOne(weekly).make, null, "vitamin still follows demand");
  Object.assign(weekly.mats[6], { mrp: "M0", weeks: [100, 100, 0, 50] });
  assert.equal(monthOne(weekly).make, 2600 * 6 + 250 * 4);
});

test("a row becomes planning data: quantities, hours and people, everything else as it was", () => {
  const before = structuredClone(opening);
  const row = { volume: 30000, make: 24000, mix: 80, hours: 12.5, crew: 7 };
  const config = monthConfig(opening, row);
  assert.deepEqual(opening, before, "the planning data were changed");
  assert.equal(config.world, undefined);
  assert.deepEqual([packs(config, 0), packs(config, 6)], [4000, 1500]);
  assert.deepEqual([total(config.mats[0].weeks), total(config.mats[6].weeks)], [3200, 1200]);
  assert.deepEqual(config.mats[0].weeks, [800, 800, 800, 800]);
  assert.ok(config.shifts.every(({ hours }) => hours === 12.5) && config.plant.crew === 7);
  const places = (list) => list.orders.map(({ id, d, m, type }) => [id, d, m, type]);
  assert.deepEqual(places(config), places(opening));
  forecast(config, 0).forEach((line, k) => {
    const share = forecast(opening, 0)[k].q / packs(opening, 0);
    assert.ok(Math.abs(line.q - 4000 * share) <= 1, "not in the proportions of the forecast");
  });
  // Back to following demand; a reorder level stays what it is.
  assert.equal(monthConfig(config, { ...row, make: null }).mats[0].mrp, "PD");
  const level = structuredClone(opening);
  level.mats[6].mrp = "VB";
  assert.equal(monthConfig(level, { ...row, make: null }).mats[6].mrp, "VB");
});

test("a week in which the last line is closed makes nothing", () => {
  const closed = structuredClone(opening);
  Object.assign(closed.shifts[2], { out: 7, span: 9 });
  const { weeks } = monthConfig(closed, { ...first, make: 18000 }).mats[0];
  assert.equal(weeks[1], 0);
  assert.equal(total(weeks), Math.round((18000 * 0.85) / 6));
  assert.ok(weeks[2] < weeks[3]);
});

test("a product without a share has no forecast lines, and gets some when its share comes back", () => {
  const antibiotic = monthConfig(opening, { ...first, mix: 100 });
  assert.equal(forecast(antibiotic, 6).length, 0);
  assert.equal(monthOne(antibiotic).mix, 100);
  const both = publishMonth(antibiotic, { ...monthOne(antibiotic), volume: 20000, mix: 80 });
  assert.deepEqual([packs(both, 0), packs(both, 6)], [Math.round(16000 / 6), 1000]);
  assert.deepEqual(
    forecast(both, 6).map(({ d, q }) => [d, q]),
    [4, 11, 18, 25].map((d) => [d, 250]),
  );
});

test("a row that was not changed leaves every quantity alone", () => {
  const weekly = structuredClone(opening);
  Object.assign(weekly.mats[0], { mrp: "M0", weeks: [600, 700, 800, 500] });
  Object.assign(weekly.mats[6], { mrp: "M0", weeks: [100, 100, 0, 50] });
  for (const config of [opening, weekly]) {
    assert.deepEqual(publishMonth(config, monthOne(config)), config);
  }
});

test("what is published is what was checked, in the same world", () => {
  for (const row of [month4, { ...month4, make: 27000, hours: 13 }, { ...first, volume: 0 }]) {
    const shown = roughCheck(monthConfig(opening, row));
    const draft = publishMonth(opening, row);
    assert.deepEqual(draft.world, opening.world);
    assert.deepEqual(roughCheck(draft), shown);
    checkConfig(JSON.parse(JSON.stringify(draft))); // and can be saved
  }
  const run = runFactory(publishMonth(opening, { ...month4, hours: 13 }));
  checkRun(run, () => run.config);
  assert.ok(!("world" in publishMonth(siteOpening(), first)));
});

test("month 4 is too much for 10 hours and not for 14", () => {
  const at = (hours) => checkOf({ ...month4, hours });
  const { word, text, peak, reserve } = at(10);
  assert.deepEqual([word, peak.line, reserve], ["Over", 2, 50]);
  assert.equal(text, "Packing " + Math.round(peak.share * 100) + "% in week " + (peak.week + 1));
  assert.notEqual(at(14).word, "Over");
  assert.equal(at(14).reserve, null);
});

test("load, people, power, purchases and closing stock follow from the plan", () => {
  // One order of 240 packs in week 2, stores empty, exact lots: every number by hand.
  const config = siteOpening(({ mats, orders, site }) => {
    orders.splice(0, orders.length, { type: 0, m: 0, d: 10, q: 240, locked: true });
    mats.forEach((mat) => Object.assign(mat, { stock: 0, quality: 0, ss: 0, lot: "EX", make: 1 }));
    site.power.limit = 20;
  });
  config.quality.allowance = 0;
  const { weeks, buy, spend, end, peak, word } = roughCheck(config);
  const rate = (m) => config.mats[m].versions[0].ops[0];
  // Bulk for 1,440 vials takes three batches of 240 L, each with its own setup.
  const hours = [
    3 * rate(2).setup + 720 / rate(2).rate,
    rate(1).setup + 1440 / rate(1).rate,
    rate(0).setup + 240 / rate(0).rate,
  ];
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} instead of ${b}`);
  weeks[1].lines.forEach((line, k) => {
    near(line.hours, hours[k], "hours of line " + k);
    near(line.load, hours[k] / 50, "load of line " + k);
  });
  near(weeks[1].people, (hours[0] * 1 + hours[1] * 2 + hours[2] * 2) / (50 * 6), "people");
  near(weeks[1].power, (hours[0] * 30 + hours[1] * 25 + hours[2] * 15) / (50 * 20), "power");
  assert.deepEqual([peak.what, peak.line, peak.week], ["Power", null, 1]);
  assert.equal(word, "Fits");
  for (const week of [0, 2, 3]) {
    assert.ok(weeks[week].lines.every(({ load }) => load === 0) && weeks[week].people === 0);
  }
  assert.deepEqual(
    buy.map(({ m, q }) => [m, q]),
    [
      [3, 180],
      [4, 1440],
      [5, 240],
      [9, 0],
      [10, 0],
    ],
  );
  near(spend, 180 * 2.4 + 1440 * 0.16 + 240 * 0.32, "purchases");
  assert.deepEqual(end, { 0: 0, 6: 0 });
});

test("the lowest and highest planned stock of a week stand next to the places", () => {
  const { weeks } = checkOf({ ...first, make: 12000 });
  const { m, low, places } = weeks[3].stock[0];
  assert.deepEqual([m, places], [0, opening.limits[0]]);
  assert.ok(low < 0, "making much less than is sold must leave packs missing");
  const [{ high }] = checkOf({ ...first, make: 30000 }).weeks[3].stock;
  assert.ok(high > opening.limits[0]);
});

test("a reorder level on filled vials does not hide the work on filling", () => {
  const level = structuredClone(opening);
  level.mats[1].mrp = "VB";
  const load = (config) => roughCheck(monthConfig(config, first)).weeks[2].lines[1].load;
  assert.ok(load(opening) > 0.5);
  assert.equal(load(level), load(opening));
});

test("a line that stays closed is over, not free", () => {
  const closed = structuredClone(opening);
  Object.assign(closed.shifts[1], { out: 0, span: 28 });
  const { word, text } = roughCheck(monthConfig(closed, first));
  assert.deepEqual([word, text], ["Over", "Filling is closed in week 1 but has work"]);
});

test("each month starts with what the one before leaves, below 0 as an order due on D01", () => {
  const rows = [{ ...first, make: 18000 }, ...defaultMonths()];
  const months = planMonths(opening, rows);
  assert.equal(months.length, 6);
  assert.equal(months[0].start, null);
  months.slice(1).forEach(({ start }, k) => assert.deepEqual(start, months[k].check.end));
  const { start, check } = months[1];
  assert.ok(start[0] < 0);
  const config = monthConfig(opening, rows[1], start);
  assert.deepEqual(
    config.orders.filter(({ type, m }) => type === 0 && m === 0).map(({ d, q }) => [d, q]),
    [[0, -start[0]]],
  );
  assert.ok(config.orders.every(({ type }) => type < 2));
  assert.deepEqual([config.mats[0].stock, config.mats[0].quality], [0, 0]);
  // The packs owed are made on top of the month's own demand, although orders use up a forecast nearby.
  const cartons = ({ buy }) => buy.find(({ m }) => m === 5).q;
  const even = checkOf(rows[1], { ...start, 0: 0 });
  assert.ok(Math.abs(cartons(check) - cartons(even) + start[0]) < 1e-6);
  // Packs in stock are made less.
  const stocked = checkOf(rows[1], { ...start, 0: 100 });
  assert.ok(Math.abs(cartons(even) - cartons(stocked) - 100) < 1e-6);
});

test("the closing stock counts the last day, and packs in quarantine do not come back every month", () => {
  const late = structuredClone(opening);
  Object.assign(late.mats[0], { mrp: "M0", weeks: [700, 700, 700, 700], quality: 40, release: 3 });
  const row = { ...monthOne(late), make: null };
  Object.assign(late.mats[0], { mrp: "VB", stock: 160 });
  const month = (start) => createPlanner(monthConfig(late, row, start));
  assert.equal(total(month(null).supply[0]), 40);
  assert.equal(total(month({ 0: 160, 6: 0 }).supply[0]), 0);

  const weekend = structuredClone(opening);
  weekend.mats[0].back = 0; // the order uses up no forecast
  const before = roughCheck(monthConfig(weekend, { ...first, make: 18000 })).end[0];
  weekend.orders.push({ type: 0, m: 0, d: 27, q: 15, locked: true });
  assert.equal(roughCheck(monthConfig(weekend, { ...first, make: 18000 })).end[0], before - 15);
});

test("a month MRP refuses says why, and the others are still planned", () => {
  const huge = structuredClone(opening);
  Object.assign(huge.mats[1], { lot: "FX", size: 40 });
  const rows = [first, { ...month4, volume: 200000 }, month4];
  const months = planMonths(huge, rows);
  assert.match(months[1].error, /Over 2,500 proposals/);
  assert.ok(months[0].check && months[2].check);
  assert.deepEqual(months[2].start, {});
});

test("the limit is the largest plan with nothing above it", () => {
  for (const make of [null, first.volume]) {
    const row = { ...first, make };
    const [comfortable, most] = [0.85, 1].map((share) => limitOf(opening, row, share));
    assert.ok(comfortable < most);
    for (const [factor, share] of [
      [comfortable, 0.85],
      [most, 1],
    ]) {
      assert.ok(checkOf(scaleRow(row, factor)).peak.share <= share);
      assert.ok(checkOf(scaleRow(row, factor + 0.01)).peak.share > share);
    }
  }
  assert.equal(limitOf(opening, { ...first, volume: 150000 }, 0.85), null);
  assert.ok(limitOf(opening, first, 1, { 0: -500, 6: -200 }) < limitOf(opening, first, 1));
});

/** Customers buy exactly the forecast, and nothing goes wrong outside the plant. */
function calm(row) {
  const config = structuredClone(monthConfig(opening, row));
  const sales = PRODUCTS.flatMap((m) => forecast(config, m))
    .sort((a, b) => a.d - b.d || a.m - b.m)
    .map(({ m, d, q }, k) => ({ id: "SO-W" + (k + 1), t: 0, m, d, q }));
  config.world = { seed: 1, dial: { ...opening.world.dial, swing: 0, level: 0 }, sales, gaps: [], stops: [] };
  config.site.pickup.missed = [];
  return runFactory(config).kpi.service;
}

test("in a calm world the check predicts the run: 85% volume is served, 130% is over and fails", () => {
  const [small, large] = [0.85, 1.3].map((factor) => scaleRow(first, factor));
  assert.equal(checkOf(small).word, "Fits");
  assert.equal(checkOf(large).word, "Over");
  const served = [calm(small), calm(large)];
  assert.ok(served[0] >= 98, "85% volume serves " + served[0]);
  assert.ok(served[1] < 60, "130% volume serves " + served[1]);
});

test("six months are planned quickly", () => {
  const plan = () => planMonths(opening, [first, ...defaultMonths()]);
  plan();
  const start = performance.now();
  plan();
  assert.ok(performance.now() - start < 200);
});
