// Stage 2: two medicines share the empty vials, the three lines and the belts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MATERIALS, planningOrder } from "../src/engine/catalog.js";
import { orderStatus, prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { hashText } from "../src/engine/util.js";

const EPS = 1e-4;
const HOUR = 3600;
const DAY = 24 * HOUR;
const VIAL = 4;
const [ANTIBIOTIC, VITAMIN] = [0, 6];
const total = (list, measure) => list.reduce((sum, item) => sum + measure(item), 0);
const mix = (change = () => {}) => {
  const config = createScenario(4);
  change(config);
  return prepareConfig(config);
};
/** Varied but repeatable: stores, shifts, demand, stock and lot rules. */
function variant(seed) {
  let state = seed * 7919;
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  return mix((config) => {
    config.limits = config.limits.map((limit) => limit && int(Math.ceil(limit * 0.2), limit * 2));
    config.shifts.forEach((shift) => (shift.hours = [5, 8, 12, 24][int(0, 3)]));
    config.orders.forEach((order) => {
      order.q = Math.max(1, Math.round(order.q * (0.3 + next())));
      order.d = Math.min(27, Math.max(0, order.d + int(-2, 2)));
    });
    config.mats.forEach((mat) => {
      mat.stock = Math.round(mat.stock * next() * 2);
      mat.lot = next() < 0.5 ? "EX" : "FX";
      mat.mrp = next() < 0.8 ? "PD" : "VB";
      mat.version = int(0, 1);
      mat.versions.forEach((version) => (version.ops[0].setup = [0, 0.5, 2][int(0, 2)]));
    });
  });
}
const plain = runFactory(mix());
const runs = [["scenario", plain]];
for (let seed = 1; seed <= 12; seed++) {
  runs.push([`variant ${seed}`, runFactory(variant(seed))]);
}
const each = (check) => () => runs.forEach(([name, run]) => check(run, name));

test("every recipe uses materials that are planned later", () => {
  for (const count of [6, 11]) {
    const order = planningOrder(count);
    assert.equal(new Set(order).size, count);
    createScenario(count === 6 ? 0 : 4).mats.forEach((mat, material) =>
      mat.versions.forEach((version) =>
        version.bom.forEach((item) => assert.ok(order.indexOf(item.m) > order.indexOf(material))),
      ),
    );
  }
  assert.deepEqual(planningOrder(6), [0, 1, 2, 3, 4, 5]);
});

test(
  "both medicines use the same empty vials, and no vial twice",
  each((run, name) => {
    const used = new Map(); // lot -> [from, to] pieces
    const medicines = new Set();
    for (const move of run.events) {
      if (move.m !== VIAL || move.q >= 0) {
        continue;
      }
      if (move.why === "Component issue") {
        medicines.add(MATERIALS[run.orders[move.lot - 1].m].medicine);
      }
      for (const { lot, index, q } of move.inputs) {
        used.set(lot, [...(used.get(lot) ?? []), [index, index + q]]);
      }
    }
    assert.deepEqual([...medicines].sort(), ["Antibiotic", "Vitamin"], name);
    for (const [lot, pieces] of used) {
      pieces.sort((a, b) => a[0] - b[0]);
      pieces.forEach(([from], k) => assert.ok(!k || from >= pieces[k - 1][1] - EPS, `${name}: lot ${lot}`));
    }
  }),
);

test("the plan promises every vial to one order only", () => {
  const { captured } = runFactory(mix(), { capture: [0, 5 * DAY] });
  for (const { state } of captured) {
    const lives = state.orders.filter((life) => life.dropped == null);
    const promised = new Map();
    for (const { order, feeds = [], spare = 0 } of lives.filter(({ order }) => order.m === VIAL)) {
      const open = order.finish == null ? order.q - (order.posted || 0) : 0;
      if (open > EPS && order.kind !== "Quality release") {
        assert.ok(total(feeds, (feed) => feed.q) <= open + EPS);
      }
      feeds.forEach((feed) => promised.set(feed.id, (promised.get(feed.id) ?? 0) + feed.q));
      assert.ok(spare >= 0);
    }
    const medicines = new Set();
    for (const [no, qty] of promised) {
      const { order } = lives.find((life) => life.no === no);
      medicines.add(MATERIALS[order.m].medicine);
      const need = order.bom.find((item) => item.m === VIAL).q;
      assert.ok(qty <= need + EPS, `${no} is promised ${qty} of ${need} vials`);
    }
    assert.equal(medicines.size, 2);
  }
});

test(
  "stock reconciles, stores keep to their capacity, recipes are respected",
  each((run, name) => {
    const balance = run.config.mats.map(() => 0);
    const issued = new Map();
    for (const list of run.des.series) {
      for (const move of list) {
        balance[move.m] += move.q;
        assert.ok(Math.abs(balance[move.m] - move.after) < EPS, `${name}: ${move.m} at ${move.t}`);
        assert.ok(move.after > -EPS && move.after <= (run.des.limit[move.m] ?? Infinity) + EPS, name);
        if (move.why === "Component issue") {
          issued.set(move.lot, (issued.get(move.lot) ?? new Set()).add(move.m));
        }
      }
    }
    for (const [id, materials] of issued) {
      const allowed = run.orders[id - 1].bom.map((item) => item.m);
      assert.ok(
        [...materials].every((m) => allowed.includes(m)),
        name,
      );
    }
  }),
);

test(
  "a belt carries both medicines in one row and never too many",
  each((run, name) => {
    for (const pair of [
      [0, 6],
      [1, 7],
    ]) {
      const units = pair.flatMap((m) => run.des.units[m]).filter((unit) => unit.enter != null);
      units.sort((a, b) => a.enter - b.enter);
      const slots = run.des.slots[pair[0]];
      units.forEach((unit, k) => {
        assert.ok(!k || unit.enter > units[k - 1].enter, `${name}: two units enter at once`);
        assert.ok(!k || (unit.out ?? Infinity) >= (units[k - 1].out ?? Infinity), `${name}: overtaking`);
        const ahead = units[k - slots];
        assert.ok(!ahead || ahead.out <= unit.enter, `${name}: belt overfull`);
      });
    }
  }),
);

test(
  "a line does one job at a time, and pays for the setup when it comes back",
  each((run, name) => {
    run.des.periods.forEach((list) => {
      list.forEach((period, k) => assert.ok(!k || period.a >= list[k - 1].b - EPS, name));
      let last = 0;
      for (const period of list) {
        if (period.state === "Running" && period.job !== last && last) {
          const { setup } = run.orders[period.job - 1].ops[period.step];
          assert.ok(
            !setup || list.some((p) => p.state === "Setup" && p.job === period.job && p.b <= period.a),
          );
        }
        if (period.state === "Running" || period.state === "Setup") {
          last = period.job;
        }
      }
    });
  }),
);

test("a belt blocked by one medicine does not stop the plant for good", () => {
  // Packing starts vitamin with few vitamin vials; antibiotic vials then fill their rack and the belt.
  const config = mix((config) => {
    config.limits[1] = 60;
    config.limits[7] = 30;
    config.mats[1].stock = 60;
    config.mats[7].stock = 8;
  });
  const run = runFactory(config);
  const days = run.snap.filter((_, day) => day % 7 < 5);
  const still = days.filter((snap, day) => day > 1 && day < 18 && snap.lines[2].done === 0);
  assert.ok(still.length < 4, `${still.length} working days without a single pack`);
  assert.ok(run.des.units[ANTIBIOTIC].length && run.des.units[VITAMIN].length);
});

test("a sale moved to another week consumes its own forecast once, and the other product's never", () => {
  const FRIDAY = 4;
  const MONDAY = 7;
  const plan = (day) =>
    runFactory(
      mix((config) => {
        config.orders = [
          [1, ANTIBIOTIC, FRIDAY, 100],
          [1, VITAMIN, FRIDAY, 100],
          [0, VITAMIN, day, 60],
        ].map(([type, m, d, q]) => ({ type, m, d, q, locked: true }));
        config.mats.forEach((mat) => (mat.back = 3));
      }),
    );
  for (const day of [FRIDAY, MONDAY]) {
    const run = plan(day);
    const forecast = (m) =>
      total(
        run.req.filter((need) => need.m === m && need.why === "Net forecast"),
        (need) => need.q,
      );
    assert.equal(forecast(VITAMIN), 40);
    assert.equal(forecast(ANTIBIOTIC), 100);
    assert.equal(
      total(run.gross[VITAMIN], (q) => q),
      100,
    );
  }
});

test("replanning at 10:00 leaves every earlier event of both medicines identical", () => {
  const opening = mix();
  for (const day of [1, 8, 16]) {
    const t = day * DAY + 10 * HOUR;
    const next = structuredClone(opening);
    next.orders.push({ type: 0, m: VITAMIN, d: day + 2, q: 150, locked: true });
    prepareConfig(next);
    const run = runFactory(opening, { decisions: [{ t, type: "replan", config: next }] });
    const before = (list) => list.filter((event) => event.t < t);
    assert.deepEqual(before(run.events), before(plain.events));
    const periods = (source) =>
      source.des.periods.map((list) =>
        list.filter((p) => p.b < t).map(({ a, b, state, job }) => [a, b, state, job]),
      );
    assert.deepEqual(periods(run), periods(plain));
    const antibiotic = (source) =>
      source.orders.filter((o) => o.m === ANTIBIOTIC && o.made === 0).map((o) => [o.no, o.d, o.q]);
    assert.deepEqual(antibiotic(run), antibiotic(plain));
  }
});

test("by hand: nothing of either medicine moves before it is placed or released", () => {
  const run = runFactory(Object.assign(mix(), { manual: { buy: true, make: true } }));
  assert.ok(run.des.units.every((list) => !list.length));
  assert.ok(run.orders.every((order) => order.fixed || order.placed == null));
});

test("a run rebuilt from its decisions gives the same factory state, also while a job is put aside", () => {
  const times = Array.from({ length: 40 }, (_, k) => 5 * HOUR + k * 16.5 * HOUR);
  const opening = variant(3);
  const first = runFactory(opening, { capture: times }).captured.map((point) => point.fingerprint);
  times.forEach((t, k) => {
    if (k % 8 === 0) {
      assert.equal(runFactory(structuredClone(opening), { capture: [t] }).captured[0].fingerprint, first[k]);
    }
  });
});

test("a job that is put aside says so, and no line has two running jobs", () => {
  let pauses = 0;
  for (const [name, run] of runs) {
    for (const order of run.orders.filter((order) => order.aside)) {
      for (const { from, to } of order.aside) {
        pauses++;
        assert.equal(orderStatus(order, from), "Put aside", name);
        assert.ok(to == null || orderStatus(order, to) === "Running", name);
        const busy = run.des.periods[order.ops[0].line].some(
          (period) =>
            ["Running", "Setup"].includes(period.state) &&
            period.job === order.id &&
            period.a >= from &&
            period.b <= (to ?? Infinity),
        );
        assert.ok(!busy || order.ops.length > 1, `${name}: ${order.no} works while put aside`);
      }
    }
  }
  assert.ok(pauses > 0);
});

test("a blocked line names a store without room or a belt that is still moving", () => {
  const run = runFactory(
    mix((config) => {
      config.limits[1] = 300;
      [1, 7].forEach((m) => Object.assign(config.mats[m], { lot: "FX", size: 240 }));
    }),
  );
  let other = 0;
  for (const stop of run.des.blocks.filter((stop) => stop.b - stop.a > 60)) {
    assert.ok(run.des.stockAt(stop.m, stop.a) >= run.des.limit[stop.m] - 10, `at ${stop.a}`);
    other += stop.m !== run.orders[stop.job - 1].m;
  }
  assert.ok(other > 0, "no stop caused by the other medicine");
});

test("replanning with nothing changed does not change which medicine goes first", () => {
  const opening = Object.assign(mix(), { manual: { buy: false, make: true } });
  const jobs = runFactory(opening).orders.filter((order) => order.ops);
  const numbers = (medicine) =>
    jobs.filter((order) => MATERIALS[order.m].medicine === medicine).map((order) => order.no);
  const release = (hour, medicine) => ({ t: hour * HOUR, type: "place", orders: numbers(medicine) });
  const go = (between) =>
    runFactory(opening, { decisions: [release(1, "Vitamin"), ...between, release(3, "Antibiotic")] });
  const again = { t: 2 * HOUR, type: "replan", config: structuredClone(opening) };
  const course = (run) => {
    const work = run.des.periods.map((list) =>
      list.map(({ a, b, state, job }) => [a, b, state, job && run.orderNo(job)]),
    );
    const shipped = run.events.filter((move) => move.why === "Shipped").map(({ t, m, q }) => [t, m, q]);
    return hashText(JSON.stringify([work, shipped]));
  };
  assert.equal(course(go([again])), course(go([])));
});
