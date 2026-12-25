// Lot sizes, safety time and time fence: the settings that calm a plan or make it nervous.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fenceEnd, lotSizes } from "../src/engine/planning.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { describePlan } from "../src/engine/study.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";
import { checkRun } from "./checks.js";
import { HARSH, worldOpening } from "./helpers.js";

const DAY = 86400;
const sandbox = (change = () => {}) => {
  const config = createScenario(0);
  change(config);
  return prepareConfig(config);
};
const all = (settings) => (config) => config.mats.forEach((mat) => Object.assign(mat, settings));
const proposals = (run, m) =>
  run.versions[0].lines.filter((line) => line.m === m && /Purchase req|Planned/.test(line.kind));

test("a need is cut into lots within the limits and rounded", () => {
  const mat = { lot: "EX", mrp: "PD", size: 100 };
  const sizes = (limits, qty) => lotSizes({ ...mat, ...limits }, qty);
  assert.deepEqual(sizes({}, 130), [130]);
  assert.deepEqual(sizes({ least: 200 }, 130), [200]);
  assert.deepEqual(sizes({ round: 48 }, 130), [144]);
  assert.deepEqual(sizes({ round: 48 }, 144), [144]);
  assert.deepEqual(sizes({ round: 48, least: 150 }, 130), [192]);
  assert.deepEqual(sizes({ most: 60 }, 130), [60, 60, 10]);
  assert.deepEqual(sizes({ most: 60 }, 120), [60, 60]);
  assert.deepEqual(sizes({ most: 60, least: 40 }, 130), [60, 60, 40]);
  assert.deepEqual(sizes({ most: 100, round: 48 }, 130), [96, 48]);
  assert.deepEqual(sizes({ lot: "FX", round: 48, least: 500 }, 130), [100, 100]);
  assert.deepEqual(sizes({ mrp: "M0", round: 48 }, 130), [130]);
});

test("settings at 0 change nothing", () => {
  const plain = runFactory(sandbox());
  const zero = runFactory(sandbox(all({ least: 0, most: 0, round: 0, early: 0, fence: 0 })));
  assert.deepEqual(zero.des.events, plain.des.events);
  assert.deepEqual(zero.plan, plain.plan);
});

test("a weekly lot covers its calendar week in one order, a monthly lot the whole plan", () => {
  const plan = (lot) => {
    const run = runFactory(sandbox(({ mats }) => Object.assign(mats[0], { lot })));
    checkRun(run, () => run.config);
    return proposals(run, 0);
  };
  const [daily, weekly, monthly] = ["EX", "WB", "MB"].map(plan);
  const total = (list) => list.reduce((sum, { q }) => sum + q, 0);
  const week = ({ d }) => Math.floor(d / 7);
  assert.equal(new Set(weekly.map(week)).size, weekly.length, "two orders in a week");
  for (const order of weekly) {
    const same = daily.filter((other) => week(other) === week(order));
    assert.equal(order.q, total(same));
    assert.equal(order.d, same[0].d, "due on the first day of need");
  }
  assert.equal(total(weekly), total(daily));
  assert.deepEqual([monthly.length, monthly[0].q, monthly[0].d], [1, total(daily), daily[0].d]);
});

test("a safety time plans the same quantities some workdays sooner", () => {
  const days = (early) => {
    const run = runFactory(sandbox(({ mats }) => (mats[0].early = early)));
    checkRun(run, () => run.config);
    return proposals(run, 0);
  };
  const back = (day, count) => {
    let date = day;
    for (let left = count; left > 0; ) {
      date--;
      left -= ((date % 7) + 7) % 7 < 5 ? 1 : 0;
    }
    return Math.max(0, date);
  };
  const perDay = (list, move = (d) => d) => {
    const map = {};
    list.forEach(({ d, q }) => (map[move(d)] = (map[move(d)] ?? 0) + q));
    return map;
  };
  assert.deepEqual(
    perDay(days(2)),
    perDay(days(0), (d) => back(d, 2)),
  );
});

test("the fence counts workdays and is for demand planning only", () => {
  assert.equal(fenceEnd({ mrp: "PD" }, 3), 3);
  assert.equal(fenceEnd({ mrp: "PD", fence: 2 }, 0), 2);
  assert.equal(fenceEnd({ mrp: "PD", fence: 3 }, 3), 8, "Thursday, Friday, Monday");
  assert.equal(fenceEnd({ mrp: "VB", fence: 3 }, 3), 3);
});

test("a replan leaves the proposals in the fence alone and adds none there", () => {
  const t = 7 * DAY + 10 * 3600;
  const urgent = (config) => config.orders.push({ type: 0, m: 0, d: 9, q: 300, locked: true, id: "SO-900" });
  const play = (fence) => {
    const opening = sandbox(({ mats }) => (mats[0].fence = fence));
    const config = structuredClone(opening);
    urgent(config);
    config.lastLine = 900;
    const run = runFactory(opening, { decisions: [{ t, type: "replan", config }] });
    checkRun(run, () => run.config);
    return run;
  };
  const lines = (version, until) =>
    version.lines.filter(({ m, d }) => m === 0 && d >= 7 && d < until).map(({ no, d, q }) => [no, d, q]);
  const [free, calm] = [0, 5].map(play);
  const end = fenceEnd({ mrp: "PD", fence: 5 }, 7);
  assert.equal(end, 12);
  const [before, after] = [calm.versions[0], calm.versions.at(-1)];
  assert.deepEqual(lines(after, end), lines(before, end));
  assert.notDeepEqual(lines(free.versions.at(-1), end), lines(free.versions[0], end));
  const total = ({ versions }) => lines(versions.at(-1), 28).reduce((sum, [, , q]) => sum + q, 0);
  assert.equal(total(calm), total(free), "what is missing in the fence comes after it");
  const past = (run) => run.des.events.filter((event) => event.t < t);
  assert.deepEqual(past(calm), past(free));
});

test("all rules together finish harsh futures", () => {
  for (const [seed, rules] of [
    [3, { lot: "WB", early: 2, fence: 5, round: 24 }],
    [8, { lot: "EX", least: 50, most: 400, round: 10, fence: 10, early: 1 }],
    [5, { lot: "MB", most: 500, fence: 20, early: 10 }],
  ]) {
    const run = runFactory(worldOpening({ seed, dial: HARSH, change: all(rules) }));
    checkRun(run, () => run.config);
  }
});

test("Compare names the rules, and a saved game keeps them", () => {
  const base = sandbox();
  const plan = sandbox(({ mats }) =>
    Object.assign(mats[1], { lot: "WB", round: 240, most: 720, early: 1, fence: 3 }),
  );
  assert.deepEqual(describePlan(base, plan), [
    "Antibiotic vial: lot size Weekly instead of Lot-for-lot",
    "Antibiotic vial: largest lot 720 instead of none",
    "Antibiotic vial: rounding value 240 instead of 0",
    "Antibiotic vial: safety time 1 workdays instead of 0 workdays",
    "Antibiotic vial: time fence 3 workdays instead of 0 workdays",
  ]);
  const game = { opening: plan, decisions: [] };
  const file = () => JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  assert.deepEqual(unpackGames(file()).game, game);
  for (const [key, values] of Object.entries({
    lot: ["TB", 1],
    least: [-1, 0.5, "5", 721],
    most: [100000, 100],
    round: [-1, 721],
    early: [11, 0.5],
    fence: [21, -1],
  })) {
    for (const value of values) {
      const saved = file();
      saved.pool[saved.game.opening].mats[1][key] = value;
      assert.throws(() => unpackGames(saved), /Not a valid Lineworks file/, key + " " + value);
    }
  }
});

test("limits that contradict each other are refused in words", () => {
  const refuse = (settings, what) =>
    assert.throws(() => sandbox(({ mats }) => Object.assign(mats[1], settings)), what);
  refuse({ most: 100, round: 240 }, /Antibiotic vial: The rounding value is larger/);
  refuse({ most: 300, round: 240, least: 250 }, /smallest lot, rounded up/);
});
