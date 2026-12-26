// What the floor does and no record shows.
import assert from "node:assert/strict";
import { test } from "node:test";
import { countedBy } from "../src/engine/hidden.js";
import { runFactory } from "../src/engine/simulate.js";
import { clone, sum } from "../src/engine/util.js";
import { makeCase, plantOf } from "../src/enquete/draw.js";

const DAY = 86400;
const play = (hidden) => runFactory(Object.assign(clone(plantOf()), hidden && { hidden }));
const late = (run) => sum(run.sales, ({ late = 0 }) => late);

test("nothing hidden changes nothing", () => {
  const [plain, empty] = [play(), play({})];
  assert.deepEqual(empty.snap, plain.snap);
  assert.deepEqual(empty.sales, plain.sales);
  assert.equal(plain.des.bookedAt, undefined);
});

test("a loss leaves the store and stays in the books until somebody counts", () => {
  const losses = [{ t: 3 * DAY, m: 5, q: 50 }];
  const run = play({ losses, found: 10 * DAY });
  const gap = (t) => run.des.bookedAt(5, t) - run.des.stockAt(5, t);
  assert.equal(gap(2 * DAY), 0);
  assert.equal(gap(3 * DAY + 1), 50);
  assert.equal(gap(9.9 * DAY), 50);
  assert.equal(gap(10 * DAY + 1), 0);
});

test("a short delivery is booked in full", () => {
  const run = play({ shorts: [{ m: 4, factor: 0.5, from: 0 }], found: 12 * DAY });
  const gap = (t) => run.des.bookedAt(4, t) - run.des.stockAt(4, t);
  assert.ok(gap(11.9 * DAY) > 100);
  assert.equal(gap(12 * DAY + 1), 0);
});

test("a line that confirms too much fills only the books, and its counter knows", () => {
  const honest = play();
  const run = play({ claims: [{ line: 1, m: 1, factor: 0.5, from: 0 }], found: 9 * DAY });
  assert.ok(run.des.bookedAt(1, 8 * DAY) - run.des.stockAt(1, 8 * DAY) > 100);
  assert.equal(run.des.bookedAt(1, 9 * DAY + 1), run.des.stockAt(1, 9 * DAY + 1));
  const evening = (d) => (d + 1) * DAY - 1;
  for (const line of [0, 1, 2, 3]) {
    for (const d of [0, 1, 4, 7]) {
      const { done } = honest.snap[d].lines[line];
      assert.ok(Math.abs(countedBy(honest, line, evening(d)) - done) < 0.01, `line ${line}, day ${d}`);
    }
  }
  assert.ok(countedBy(run, 1, evening(1)) < 0.9 * run.snap[1].lines[1].done);
});

test("a store never gives more than it has", () => {
  const run = play({ losses: [{ t: 2 * DAY, m: 5, q: 1e6 }] });
  assert.ok(run.snap.every(({ stock }) => stock.every((qty) => qty > -1e-6)));
});

test("a slow line and a rich dose are felt, and only until they are found", () => {
  const honest = late(play());
  const slow = { paces: [{ line: 1, factor: 0.45, from: 3 * DAY }] };
  const rich = { doses: [{ line: 1, m: 2, factor: 1.4, from: 3 * DAY }] };
  for (const hidden of [slow, rich]) {
    const [never, soon] = [late(play(hidden)), late(play({ ...hidden, found: 4 * DAY }))];
    assert.ok(never > honest + 100, `${never} against ${honest}`);
    assert.ok(soon < never / 2, `${soon} against ${never}`);
  }
});

test("the same number is the same case", async () => {
  const [one, two] = [await makeCase(5), await makeCase(5)];
  assert.deepEqual(
    [one.answer.place, one.answer.day, one.clues, one.says],
    [two.answer.place, two.answer.day, two.clues, two.says],
  );
});
