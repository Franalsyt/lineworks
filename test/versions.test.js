// Production versions that MRP chooses itself, and wait time that runs around the clock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { documents } from "../src/engine/documents.js";
import { createPlanner, versionFor } from "../src/engine/planning.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";

const DAY = 86400;
const END = 28 * DAY;
const plant = (change, scene = 0) => {
  const config = createScenario(scene);
  change(config);
  return prepareConfig(config);
};
/** Antibiotic vials: version A for small lots, B for the rest. */
const byLot = (config) => {
  const [small, large] = Object.assign(config.mats[1], { anyVersion: true }).versions;
  small.max = 300;
  large.min = 301;
};

test("the first version that allows date and quantity is taken, else the one that is set", () => {
  const range = (from, to, min, max) => ({ from, to, min, max });
  const versions = [range(0, 9, 1, 300), range(5, 27, 200, 999)];
  const mat = { versions, version: 0, anyVersion: true };
  assert.deepEqual(versionFor(mat, 7, 250), { index: 0, isFit: true }, "both allow it");
  assert.deepEqual(versionFor(mat, 7, 301), { index: 1, isFit: true });
  assert.deepEqual(versionFor(mat, 10, 250), { index: 1, isFit: true });
  assert.deepEqual(versionFor({ ...mat, version: 1 }, 7, 250), { index: 0, isFit: true });
  assert.deepEqual(versionFor(mat, 2, 500), { index: 0, isFit: false }, "nobody allows it");
  assert.deepEqual(versionFor({ ...mat, anyVersion: false }, 7, 301), { index: 0, isFit: false });
  assert.deepEqual(versionFor({ ...mat, anyVersion: undefined, version: 1 }, 7, 301), {
    index: 1,
    isFit: true,
  });
});

test("MRP chooses the version of each order by its quantity, and the plant works by it", () => {
  const config = plant(byLot);
  const run = runFactory(config);
  const made = run.orders.filter(({ m, ops, invalid }) => m === 1 && ops && !invalid);
  const [small, large] = [made.filter(({ q }) => q <= 300), made.filter(({ q }) => q > 300)];
  assert.ok(small.length > 0 && large.length > 5, `${small.length} and ${large.length}`);
  const { versions } = config.mats[1];
  for (const [orders, version, k] of [
    [small, undefined, 0],
    [large, 1, 1],
  ]) {
    for (const order of orders) {
      assert.equal(order.version, version, order.no);
      assert.equal(order.ops[0].rate, versions[k].ops[0].rate, order.no);
    }
  }
  assert.deepEqual(
    run.issues.filter(({ msg }) => /ersion/.test(msg)),
    [],
  );
  const coded = documents(run, END).filter(({ type, m }) => ["pl", "mo"].includes(type) && m === 1);
  assert.ok(coded.length > 10 && coded.every(({ q, version }) => version === Number(q > 300)));
});

test("one set version still excludes a lot; with a choice only a lot nobody allows is refused", () => {
  const issues = (change) =>
    runFactory(
      plant((config) => {
        byLot(config);
        change(config.mats[1]);
      }),
    ).issues.filter(({ m }) => m === 1);
  const fixed = issues((mat) => (mat.anyVersion = false));
  assert.ok(fixed.length > 0 && fixed.every(({ msg }) => msg.startsWith("Version A excludes ")));
  const nobody = issues((mat) => (mat.versions[1].max = 400));
  assert.ok(nobody.length > 0 && nobody.every(({ msg }) => msg.startsWith("No version allows ")));
});

test("an order moved to a larger quantity changes to the version that allows it", () => {
  const config = plant((c) => {
    byLot(c);
    c.manual = { buy: false, make: true };
  });
  const isSmall = ({ m, ops, q, invalid }) => m === 1 && ops && q <= 300 && !invalid;
  const order = runFactory(config).orders.find(isSmall);
  const move = (q) => {
    const decisions = [{ t: 0, type: "move", order: order.no, d: order.d, q }];
    return runFactory(config, { decisions }).orders.find(
      ({ no, dropped }) => no === order.no && dropped == null,
    );
  };
  const [small, large] = [move(280), move(450)];
  assert.deepEqual([small.q, small.version], [280, undefined]);
  assert.deepEqual([large.q, large.version, large.ops[0].setup], [450, 1, 1.5]);
  assert.throws(() => move(5_000_000), /does not allow this quantity/);
});

/** The work planned for packs that need `wait` hours after packing: [{ q, d, ready }]. */
const packing = (wait) => {
  const config = plant((c) => {
    c.mats[0].schedule = "Routing";
    c.mats[0].versions[0].ops[0].wait = wait;
  });
  const { plan } = createPlanner(config, { numbered: true });
  return plan.filter(({ m, d, ops, invalid }) => m === 0 && d > 2 && ops && !invalid);
};

test("wait time runs around the clock: ten hours fit in a night, a day of waiting is one day", () => {
  const start = (wait) => packing(wait).map(({ ready }) => ready);
  const none = packing(0);
  const isOpen = (day) => day % 7 < 5;
  assert.ok(none.length > 10);
  // The shift is from 06:00 to 14:00. What must wait is packed on the working day before the due day.
  for (const wait of [10, 16, 24]) {
    start(wait).forEach((ready, k) => {
      const earlier = none[k].ready - ready;
      const isMonday = none[k].d % 7 === 0 || none[k].ready % 7 < 1;
      const expected = !isOpen(none[k].d) ? [0] : isMonday ? [1, 3] : [1];
      assert.ok(
        expected.some((days) => Math.abs(earlier - days) < 1e-9),
        `${wait} h for D${none[k].d + 1}: ${earlier} days earlier`,
      );
    });
  }
  // Two hours are taken from the shift itself.
  start(2).forEach((ready, k) => {
    const [before, after] = [none[k].ready, ready].map((point) => Math.floor(point) * 8 + (point % 1) * 8);
    const gap = before - after;
    assert.ok(!isOpen(none[k].d) || Math.abs((gap % 16) - 2) < 1e-6, `D${none[k].d + 1}: ${gap} h`);
  });
});

test("an order planned with a wait is ready on its due day, not days before", () => {
  const config = plant((c) => {
    c.orders = [{ type: 0, m: 0, d: 17, q: 120, locked: true }];
    c.mats.forEach((mat, m) => Object.assign(mat, { ss: 0, quality: 0, stock: m ? 100000 : 0 }));
    c.mats[0].schedule = "Routing";
    c.mats[0].versions[0].ops[0].wait = 30;
    c.limits = [100000, 200000, 200000];
  });
  const run = runFactory(config);
  const order = run.orders.find(({ m }) => m === 0);
  assert.ok(order.finishAt <= 18 * DAY && order.finishAt > 17 * DAY, "done at " + order.finishAt / DAY);
  assert.equal(run.kpi.service, 100);
});

test("two operations: the first one's wait is over when the second one starts", () => {
  const config = plant((c) => {
    c.mats[0].schedule = "Routing";
    c.mats[0].versions[0].ops = [
      { line: 2, setup: 0.5, rate: 60, wait: 20 },
      { line: 2, setup: 0.5, rate: 60, wait: 0 },
    ];
  });
  const planner = createPlanner(config, { numbered: true });
  const orders = planner.plan.filter(({ m, d, ops, invalid }) => m === 0 && d > 4 && ops && !invalid);
  assert.ok(orders.length > 10);
  const hour = (point) => Math.floor(point) * 24 + 6 + (point % 1) * 8; // a shift from 06:00 to 14:00
  for (const { d, q, ready } of orders) {
    const work = 0.5 + q / 60;
    const needed = 2 * work + 20; // without weekends and nights that are longer than the wait
    const window = d * 24 + 14 - hour(ready);
    assert.ok(window >= needed - 1e-6, `D${d + 1}: ${window} h for ${needed} h`);
  }
});
