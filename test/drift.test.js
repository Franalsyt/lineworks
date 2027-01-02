// A month in which the records drift from the floor, and what a count does.
import assert from "node:assert/strict";
import { test } from "node:test";
import { documents } from "../src/engine/documents.js";
import { asBooked, countedIn, driftMonth, lostIn, recordsAt } from "../src/engine/drift.js";
import { runFactory } from "../src/engine/simulate.js";
import { clone } from "../src/engine/util.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";

const DAY = 86400;
const HOUR = 3600;
const CARTON = 5;
const play = (opening, decisions = []) => runFactory(clone(opening), { decisions });
const count = (m, day, hour = 12) => ({ t: day * DAY + hour * HOUR, type: "count", m });
const leakOf = (run, opening) => lostIn(run, opening).sort((a, b) => b.share - a.share)[0].m;
const honest = ({ hidden, ...opening }) => opening;
const mean = (list) => list.reduce((total, value) => total + value, 0) / list.length;

test("one store leaks, the others hardly do, and every store gets its turn", () => {
  const leaks = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    const opening = driftMonth(seed);
    const [most, ...rest] = lostIn(play(opening), opening).sort((a, b) => b.share - a.share);
    assert.ok(most.share > 0.1 && rest.every(({ share }) => share < 0.03), `month ${seed}`);
    leaks.add(most.m);
    assert.deepEqual(driftMonth(seed), opening);
  }
  assert.deepEqual([...leaks].sort(), countedIn(driftMonth(1)));
});

test("counting the store that leaks brings back most of what drift costs, counting the others nothing", () => {
  const rows = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((seed) => {
    const opening = driftMonth(seed);
    const none = play(opening);
    const leak = leakOf(none, opening);
    const others = countedIn(opening).filter((m) => m !== leak);
    const served = (stores) =>
      play(opening, [2, 7, 14, 21].flatMap((day) => stores.map((m) => count(m, day)))).kpi.service;
    return [play(honest(opening)).kpi.service, none.kpi.service, served([leak]), served(others)];
  });
  const [right, none, leak, others] = [0, 1, 2, 3].map((k) => mean(rows.map((row) => row[k])));
  assert.ok(right - none > 10, `drift costs ${right - none}`);
  assert.ok(leak - none > 0.6 * (right - none), `${leak} of ${right}, from ${none}`);
  assert.ok(Math.abs(others - none) < 2, `${others} against ${none}`);
});

test("a count waits for people, closes the store while it lasts and puts the record right", () => {
  const opening = driftMonth(1);
  const run = play(opening, [count(CARTON, 7, 2)]); // at night
  const [{ t, a, b, booked, real }] = run.counts;
  assert.equal(t, 7 * DAY + 2 * HOUR);
  assert.ok(a >= 7 * DAY + 5 * HOUR && b === a + HOUR);
  assert.ok(booked > real);
  const issued = run.events.filter(({ m, why, t }) => m === CARTON && why === "Component issue" && t >= a && t < b);
  assert.deepEqual(issued, []);
  assert.equal(run.des.bookedAt(CARTON, b - 1) - run.des.stockAt(CARTON, b - 1), booked - real);
  assert.equal(run.des.bookedAt(CARTON, b), run.des.stockAt(CARTON, b));
});

test("what cannot be counted is refused", () => {
  const opening = driftMonth(1);
  assert.throws(() => play(opening, [count(0, 3)]), /nothing to count/);
  assert.throws(() => play(honest(opening), [count(CARTON, 3)]), /nothing to count/);
  assert.throws(() => play(opening, [count(CARTON, 3), count(CARTON, 3, 12.5)]), /on its way/);
  assert.throws(() => play(opening, [count(CARTON, 27)]), /No working day/);
});

test("the system's picture adds up, and tells nothing about the floor", () => {
  const opening = driftMonth(1);
  const floor = play(opening, [count(CARTON, 7), count(4, 9)]);
  const system = asBooked(floor);
  assert.ok(floor.events.some(({ why }) => why === "Unseen"));
  assert.ok(!system.events.some(({ why }) => why === "Unseen"));
  assert.equal(system.events.filter(({ why }) => why === "Count difference").length, 2);
  system.des.series.forEach(([first, ...moves], m) => {
    let stock = first.after;
    for (const { q, after, t } of moves) {
      stock += q;
      assert.ok(Math.abs(stock - after) < 1e-4, `material ${m} at ${t}`);
    }
    assert.ok(Math.abs(stock - floor.des.bookedAt(m, 28 * DAY)) < 1e-4);
  });
  for (const t of [0, 5.3 * DAY, 7.6 * DAY, 20 * DAY]) {
    const { stock, index, last } = system.des.at(t);
    assert.deepEqual(stock, stock.map((_, m) => floor.des.bookedAt(m, t)));
    assert.equal(last, system.events[index - 1]);
  }
});

test("a line that waits for stock only the records have is a clue", () => {
  const opening = driftMonth(1);
  const run = play(opening);
  const leak = leakOf(run, opening);
  const rows = recordsAt(run, 28 * DAY);
  assert.ok(rows.find(({ m }) => m === leak).ghost > 1);
  assert.ok(recordsAt(run, 0).every(({ ghost, last, coming }) => !ghost && !last && !coming));
});

test("the difference is a 702 posting, and the books still balance", () => {
  const opening = driftMonth(1);
  const end = 28 * DAY;
  const docs = documents(asBooked(play(opening, [count(CARTON, 7)])), end);
  const [doc, ...more] = docs.filter(({ movement }) => movement === "702");
  assert.ok(doc && !more.length);
  const entry = docs.find(({ type, lines }) => type === "fi" && lines.some(({ account }) => account === 560000));
  assert.ok(entry);
  assert.ok(Math.abs(entry.lines.reduce((total, { amount }) => total + amount, 0)) < 1e-6);
});

test("it can be saved and opened, and a file with odd losses cannot", () => {
  const pack = (opening) => {
    const game = { opening, decisions: [count(CARTON, 7)] };
    return JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [], imports: [] })));
  };
  const opening = driftMonth(3);
  assert.deepEqual(unpackGames(pack(opening)).game.opening.hidden, opening.hidden);
  for (const change of [{ losses: [{ t: 5, m: 0, q: 3 }] }, { found: 5 }, { countHours: "<b>" }]) {
    const odd = clone(opening);
    Object.assign(odd.hidden, change);
    assert.throws(() => unpackGames(pack(odd)));
  }
});

test("without drift nothing changes", () => {
  const run = play(honest(driftMonth(1)));
  assert.equal(run.counts, undefined);
  assert.equal(run.des.bookedAt, undefined);
});
