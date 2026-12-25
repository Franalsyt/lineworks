// Stage 1 of the plan: stable numbers, manual release, replanning, checkpoints, demand links.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decisionsUntil, orderStatus, prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory, simulate } from "../src/engine/simulate.js";
import { randomConfig, workedExample } from "./helpers.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
const EPS = 1e-4;
const TEN = 10 * HOUR;

const opening = (scene = 0, manual = {}) =>
  prepareConfig({ ...createScenario(scene), manual: { buy: false, make: false, ...manual } });
const manualOpening = (scene = 0) => opening(scene, { buy: true, make: true });
const proposals = (run, t) =>
  run.orders.filter((order) => ["Proposal", "Fixed proposal"].includes(orderStatus(order, t)));
const numbers = (orders) => orders.map((order) => order.no);

/** Everything visible on the floor before `time`; a period still open at `time` is cut there. */
function past(run, time) {
  return {
    events: run.events.filter((event) => event.t < time),
    trucks: run.des.trucks.filter((truck) => truck.t < time),
    periods: run.des.periods.map((list) =>
      list
        .filter((period) => period.a < time)
        .map(({ a, b, state, job, m, q, part }) => [a, Math.min(b, time), state, job, m, q, part?.id]),
    ),
    days: run.snap.slice(0, Math.floor(time / DAY)),
  };
}

function checkPhysics(run, name) {
  const received = new Map();
  run.config.mats.forEach((_, material) => {
    let balance = 0;
    for (const move of run.des.series[material]) {
      balance += move.q;
      assert.ok(Math.abs(balance - move.after) < EPS, `${name}: stock of ${material} at ${move.t}`);
      assert.ok(move.after > -EPS && move.after <= (run.des.limit[material] ?? Infinity) + EPS, name);
      if (move.q > 0 && move.lot) received.set(move.lot, (received.get(move.lot) || 0) + move.q);
    }
  });
  for (const order of run.orders) {
    const qty = received.get(order.id) || 0;
    assert.ok(qty <= order.q + EPS, `${name}: ${order.no} received twice`);
    if (qty)
      assert.ok(order.placed != null && order.dropped == null, `${name}: ${order.no} was never placed`);
    if (order.startAt != null) assert.ok(order.startAt >= order.placed, `${name}: ${order.no} ran early`);
    if (order.docked != null) assert.ok(order.docked >= order.placed, `${name}: ${order.no} came early`);
  }
}

function checkNumbers(run, name) {
  const active = numbers(run.orders.filter((order) => order.dropped == null));
  assert.equal(new Set(active).size, active.length, `${name}: duplicate order numbers`);
}

function checkLinks(run, name) {
  const demand = new Map(run.config.orders.map((line) => [line.id, line]));
  for (const order of run.orders) {
    if (order.invalid) continue;
    const total = (order.covers || []).reduce((sum, piece) => sum + piece.q, 0);
    if (order.finish == null && order.dropped == null) {
      assert.ok(Math.abs(total - order.q) < 1e-3, `${name}: ${order.no} links ${total} of ${order.q}`);
    }
    for (const piece of order.covers || []) {
      if (piece.id && order.dropped == null && order.finish == null) assert.ok(demand.has(piece.id), name);
    }
  }
}

const checkAll = (run, name) => [checkPhysics, checkNumbers, checkLinks].forEach((check) => check(run, name));

test("automatic mode gives the same run with and without the Stage 1 records", () => {
  const cases = [0, 1, 2, 3, 4].map((scene) => [`scenario ${scene}`, () => createScenario(scene)]);
  for (let seed = 201; seed <= 208; seed++) cases.push([`seed ${seed}`, () => randomConfig(seed)]);
  for (const lot of ["EX", "FX"])
    for (const cartons of [0, 180]) cases.push([lot + cartons, () => workedExample({ lot, cartons })]);
  // The plan of the game counts waiting around the clock, the original counts eight hours of it as a day.
  const withoutWaits = (config) => {
    config.mats.forEach((mat) => mat.versions.forEach(({ ops }) => ops.forEach((op) => (op.wait = 0))));
    return config;
  };
  const same = (a, b, name) => assert.ok(JSON.stringify(a) === JSON.stringify(b), name); // too long for a diff
  for (const [name, make] of cases) {
    const before = simulate(withoutWaits(make()));
    const after = runFactory(prepareConfig(withoutWaits(make())));
    const facts = (run) => run.events.map(({ ref, inputs, ...event }) => event);
    same(facts(after), facts(before), name + ": events");
    assert.deepEqual(after.kpi, before.kpi, name);
    same(after.snap, before.snap, name + ": evenings");
    checkAll(after, name);
    checkAll(runFactory(prepareConfig(make())), name + " with its waits");
  }
});

test("manual mode: a purchase not placed never arrives, a job not released never runs", () => {
  for (let scene = 0; scene < 5; scene++) {
    const run = runFactory(manualOpening(scene));
    const waiting = run.orders.filter((order) => order.placed == null);
    assert.ok(waiting.some((order) => order.ops) && waiting.some((order) => order.vendor != null));
    const lots = new Set(waiting.map((order) => order.id));
    assert.ok(!run.events.some((move) => move.q > 0 && lots.has(move.lot)));
    assert.ok(!run.des.trucks.some((truck) => truck.items.some((item) => lots.has(item.id))));
    assert.ok(run.des.periods.flat().every((period) => !period.job));
    assert.equal(run.kpi.packed, 0);
    checkAll(run, `scenario ${scene}`);
  }
});

test("manual mode: fixed requisitions and fixed jobs also wait for the player", () => {
  const config = manualOpening();
  for (const [type, m] of [
    [4, 5],
    [7, 0],
    [8, 1],
    [9, 2],
  ])
    config.orders.push({ type, m, d: 3, q: 50, locked: true });
  const run = runFactory(prepareConfig(config));
  for (const kind of ["Purchase req.", "Planned order", "Production order", "Process order"]) {
    const order = run.orders.find((entry) => entry.kind === kind && entry.fixed);
    assert.equal(order.placed, null, kind);
    assert.equal(order.finish, null, kind);
  }
});

test("each decision type can be manual on its own", () => {
  const buying = runFactory(opening(0, { buy: true }));
  assert.ok(buying.orders.every((order) => !order.ops || order.placed != null));
  assert.ok(buying.orders.some((order) => order.vendor != null && order.placed == null));
  const making = runFactory(opening(0, { make: true }));
  assert.ok(making.orders.every((order) => order.ops || order.placed != null));
  assert.ok(making.des.periods.flat().every((period) => !period.job));
});

test("manual mode with every proposal placed at the start equals automatic mode", () => {
  for (let scene = 0; scene < 5; scene++) {
    const start = manualOpening(scene);
    const orders = numbers(proposals(runFactory(start), 0));
    const manual = runFactory(start, { decisions: [{ t: 0, type: "place", orders }] });
    const automatic = runFactory(opening(scene));
    assert.deepEqual(manual.events, automatic.events);
    assert.deepEqual(manual.kpi, automatic.kpi);
  }
});

test("a late purchase arrives late by its full lead time", () => {
  const start = manualOpening();
  const first = proposals(runFactory(start), 0).find((order) => order.vendor != null && order.release === 0);
  const t = 5 * DAY + TEN;
  const run = runFactory(start, { decisions: [{ t, type: "place", orders: [first.no] }] });
  const order = run.orders.find((entry) => entry.no === first.no);
  assert.equal(order.placed, t);
  assert.equal(order.arrival, 5 + start.mats[order.m].lead);
  assert.equal(order.finish, order.arrival);
});

/** Edits a planner could make at `day`. */
const EDITS = {
  "nothing changed": () => {},
  "rush order": (config, day) => config.orders.push({ type: 0, m: 0, d: day + 2, q: 300, locked: true }),
  "smaller order": (config) => (config.orders.findLast((line) => line.type === 0).q = 5),
  "cancelled order": (config) =>
    config.orders.splice(
      config.orders.findLastIndex((l) => l.type === 0),
      1,
    ),
  "new lot size": (config) => Object.assign(config.mats[1], { lot: "FX", size: 1440 }),
  "reorder point": (config) => (config.mats[5].mrp = "VB"),
  "shutdown and shifts": (config, day) => {
    Object.assign(config.shifts[1], { out: day + 1, span: 2 });
    config.shifts[2].hours = 24;
  },
  "fast version": (config) => config.mats.forEach((mat) => (mat.version = 1)),
  "more safety stock": (config) => config.mats.forEach((mat) => (mat.ss += 100)),
  "take over by hand": (config) => (config.manual = { buy: true, make: true }),
};

test("replanning at 10:00 leaves every event before 10:00 identical", () => {
  for (const manual of [false, true]) {
    const start = manual ? manualOpening() : opening();
    const orders = manual ? numbers(proposals(runFactory(start), 0)) : [];
    const before = manual ? [{ t: 0, type: "place", orders: orders.filter((_, k) => k % 4) }] : [];
    const original = runFactory(start, { decisions: before });
    for (const day of [0, 3, 9]) {
      const t = day * DAY + TEN;
      for (const [name, edit] of Object.entries(EDITS)) {
        const config = structuredClone(start);
        edit(config, day);
        prepareConfig(config);
        const run = runFactory(start, { decisions: [...before, { t, type: "replan", config }] });
        assert.deepEqual(past(run, t), past(original, t), `${name}, day ${day + 1}`);
        checkAll(run, `${name}, day ${day + 1}, ${manual ? "manual" : "automatic"}`);
      }
    }
  }
});

test("replanning changes the future: a rush order at 10:00 is made and shipped", () => {
  const start = opening();
  const config = structuredClone(start);
  config.orders.push({ type: 0, m: 0, d: 5, q: 60, locked: true });
  prepareConfig(config);
  const run = runFactory(start, { decisions: [{ t: TEN, type: "replan", config }] });
  assert.equal(run.kpi.total, simulate(createScenario()).kpi.total + 60);
  assert.equal(run.sales.find((sale) => sale.id === config.orders.at(-1).id).left, 0);
});

test("replanning at the start without changes proposes the same orders", () => {
  const plain = (lines) => lines.map(({ no, q }) => `${no} ${q}`).sort();
  for (let scene = 0; scene < 5; scene++) {
    const run = runFactory(manualOpening(scene), { decisions: [{ t: 0, type: "replan" }] });
    assert.deepEqual(plain(run.versions[1].lines), plain(run.versions[0].lines));
  }
});

test("order numbers stay the same when demand changes", () => {
  const key = (order) => [order.m, order.d, order.q, order.kind].join();
  const before = runFactory(opening());
  // Identical lots on one day are listed together: the first keep the first numbers.
  const listed = (run) => {
    const groups = new Map();
    for (const order of run.orders) groups.set(key(order), [...(groups.get(key(order)) ?? []), order]);
    return groups;
  };
  for (const [day, qty] of [
    [2, 40],
    [12, 50],
    [26, 300],
  ]) {
    const config = opening();
    config.orders.unshift({ type: 0, m: 0, d: day, q: qty, locked: true });
    const after = runFactory(prepareConfig(config));
    const now = listed(after);
    let same = 0;
    for (const [what, was] of listed(before)) {
      const count = Math.min(was.length, now.get(what)?.length ?? 0);
      assert.deepEqual(numbers((now.get(what) ?? []).slice(0, count)), numbers(was.slice(0, count)));
      same += count;
    }
    assert.ok(same > 30);
    checkNumbers(after, `day ${day}`);
  }
});

test("placed orders survive a replan with their number, date and quantity", () => {
  const start = manualOpening();
  const placed = numbers(proposals(runFactory(start), 0)).filter((_, k) => k % 3 === 0);
  const config = structuredClone(start);
  config.orders = config.orders.filter((line) => line.type !== 0);
  const t = TEN;
  const run = runFactory(start, {
    decisions: [
      { t: 0, type: "place", orders: placed },
      { t, type: "replan", config },
    ],
  });
  const first = run.versions[0].lines;
  for (const no of placed) {
    const order = run.orders.find((entry) => entry.no === no && entry.dropped == null);
    const was = first.find((line) => line.no === no);
    assert.deepEqual([order.d, order.q], [was.d, was.q], no);
  }
});

test("a proposal can be moved or rejected, and only while it is a proposal", () => {
  const start = manualOpening();
  const [order] = proposals(runFactory(start), 0).filter((entry) => entry.m === 0 && entry.d > 6);
  const moved = runFactory(start, {
    decisions: [{ t: TEN, type: "move", order: order.no, d: order.d + 1, q: order.q + 7 }],
  });
  const after = moved.orders.find((entry) => entry.no === order.no && entry.dropped == null);
  assert.deepEqual([after.d, after.q, after.fixed, after.placed], [order.d + 1, order.q + 7, true, null]);
  checkAll(moved, "moved");

  const reject = { t: TEN, type: "reject", orders: [order.no] };
  const rejected = runFactory(start, { decisions: [reject] });
  const open = (run) => run.orders.some((entry) => entry.no === order.no && entry.dropped == null);
  assert.ok(!open(rejected), "not proposed again by itself");
  assert.ok(
    open(runFactory(start, { decisions: [reject, { t: TEN, type: "replan" }] })),
    "back after a replan",
  );
  checkAll(rejected, "rejected");

  const place = { t: TEN, type: "place", orders: [order.no] };
  for (const type of ["place", "reject", "move"]) {
    const again = { ...place, type, order: order.no, d: 9, q: 5 };
    assert.throws(() => runFactory(start, { decisions: [place, again] }), /already placed/);
  }
});

test("replanning refuses to rewrite what already happened", () => {
  const start = opening();
  const t = 4 * DAY + TEN;
  const attempts = [
    [/opening stock/, (config) => (config.mats[0].stock += 1)],
    [/capacities/, (config) => (config.limits[1] = 999)],
    [/which is over/, (config) => (config.orders[0].q += 1)],
    [/which is over/, (config) => config.orders.shift()],
    [/which is over/, (config) => config.orders.push({ type: 0, m: 0, d: 1, q: 9, locked: true })],
    [/which is over/, (config) => (config.orders.find((line) => line.type === 3).q = 5)],
  ];
  for (const [message, edit] of attempts) {
    const config = structuredClone(start);
    edit(config);
    prepareConfig(config);
    assert.throws(() => runFactory(start, { decisions: [{ t, type: "replan", config }] }), message);
  }
});

test("restoring a checkpoint gives back the exact factory state, and the same future", () => {
  const start = manualOpening();
  const orders = numbers(proposals(runFactory(start), 0));
  const config = structuredClone(start);
  config.orders.push({ type: 0, m: 0, d: 8, q: 90, locked: true });
  prepareConfig(config);
  const decisions = [
    { t: 0, type: "place", orders: orders.filter((_, k) => k % 2) },
    { t: 2 * DAY + TEN, type: "replan", config },
  ];
  for (const t of [0, TEN, 2 * DAY + TEN, 6 * DAY + 14 * HOUR + 0.123]) {
    const saved = JSON.parse(JSON.stringify({ start, decisions: decisionsUntil(decisions, t) }));
    const original = runFactory(start, { decisions, capture: [t] });
    const restored = runFactory(saved.start, { decisions: saved.decisions, capture: [t] });
    assert.deepEqual(restored.captured[0].state, original.captured[0].state);
    assert.equal(restored.captured[0].fingerprint, original.captured[0].fingerprint);
    assert.deepEqual(past(restored, t), past(original, t));
    const later = decisions.filter((decision) => decision.t > t);
    const resumed = runFactory(saved.start, { decisions: [...saved.decisions, ...later] });
    assert.deepEqual(resumed.events, original.events);
  }
});

test("a different state has a different fingerprint", () => {
  const print = (config, t = TEN) => runFactory(config, { capture: [t] }).captured[0].fingerprint;
  const other = opening();
  other.mats[3].stock += 1;
  assert.notEqual(print(opening()), print(other));
  assert.notEqual(print(opening()), print(opening(), TEN + 1));
});

test("recording a checkpoint does not disturb the run", () => {
  const capture = [0, 1234.5, TEN, 9 * DAY + TEN + 0.37];
  assert.deepEqual(runFactory(opening(), { capture }).events, runFactory(opening()).events);
});

test("each proposal shows the demand it is for", () => {
  const start = prepareConfig(workedExample({ lot: "FX", cartons: 0 }));
  const run = runFactory(start);
  const of = (material) =>
    run.orders
      .filter((order) => order.m === material)
      .map((order) => order.covers.map((piece) => `${piece.kind} ${piece.q}`));
  // 40 packs on hand: 20 stay as safety stock, 20 go to the sale of 120.
  assert.deepEqual(of(0), [["Sales order 100", "Forecast 80"]]);
  // 120 bottles on hand go to the sale, two lots of 720 cover the other 960.
  assert.deepEqual(of(1), [
    ["Sales order 480", "Forecast 240"],
    ["Forecast 240", "Extra stock 480"],
  ]);
  assert.deepEqual(of(5), [["Sales order 100", "Forecast 80"]]);
  assert.deepEqual(run.orders.find((order) => order.m === 5).feeds, [
    { kind: "Order", id: "FG100-D01-1", d: 0, q: 180 },
  ]);
});

test("no demand is covered twice", () => {
  for (let scene = 0; scene < 5; scene++) {
    const start = manualOpening(scene);
    const run = runFactory(start);
    const lines = new Map(start.orders.map((line) => [line.id, line]));
    const covered = new Map();
    for (const order of run.orders.filter((entry) => entry.m === 0)) {
      for (const { id, q } of order.covers) if (id) covered.set(id, (covered.get(id) || 0) + q);
    }
    assert.ok(covered.size > 5);
    for (const [id, qty] of covered) assert.ok(qty <= lines.get(id).q + EPS, id);
  }
});

test("random plants: random decisions keep the rules", () => {
  let ran = 0;
  for (let seed = 301; seed <= 308; seed++) {
    const start = prepareConfig({
      ...randomConfig(seed),
      manual: { buy: seed % 2 === 0, make: seed % 3 === 0 },
    });
    try {
      let run = runFactory(start);
      const decisions = [];
      for (let k = 0; k < 4; k++) {
        const t = (k * 2 + (seed % 3)) * DAY + TEN;
        const open = numbers(proposals(run, t).filter((order) => !order.invalid));
        if (open.length) decisions.push({ t, type: "place", orders: open.filter((_, i) => (i + seed) % 3) });
        const config = structuredClone(start);
        config.orders.push({ type: 0, m: 0, d: 20, q: 10 * (k + 1), locked: true, id: "SO-900" });
        decisions.push({ t, type: "replan", config });
        const next = runFactory(start, { decisions });
        assert.deepEqual(past(next, t), past(run, t), `seed ${seed}`);
        run = next;
        checkAll(run, `seed ${seed}, step ${k}`);
      }
      ran++;
    } catch (error) {
      if (!/^(Over 2,500 proposals|This run exceeds)/.test(error.message)) throw error;
    }
  }
  assert.ok(ran >= 5);
});
