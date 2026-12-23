// Batches, inspection, rejects, early closing and the trace of a batch to its customers.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { MATERIALS } from "../src/engine/catalog.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { runFactory } from "../src/engine/simulate.js";
import { traceBatch } from "../src/engine/trace.js";
import { packGames, unpackGames } from "../src/ui/savefile.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
const TEN = 2 * DAY + 10 * HOUR;
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-3, `${text}: ${a} and ${b}`);
const plantWith = (change = () => {}) => {
  const config = prepareConfig(createScenario(6));
  change(config);
  return config;
};
const past = (run, time) => {
  const hash = createHash("sha256");
  run.des.events.filter((event) => event.t < time).forEach((event) => hash.update(JSON.stringify(event)));
  return hash.digest("hex");
};

/** Stock, tanks, batches and orders add up, and nothing under quarantine is ever used. */
function reconcile(run, config) {
  const last = run.snap.at(-1);
  config.mats.forEach((mat, m) => {
    const events = run.des.series[m].slice(1);
    const limit = run.des.limit[m] ?? Infinity;
    let quarantine = 0;
    for (const event of events) {
      quarantine = event.inTest ?? quarantine;
      assert.ok(event.after >= -1e-6 && quarantine >= -1e-6);
      assert.ok(event.after + quarantine <= limit + 1e-6, `${MATERIALS[m].name} above its capacity`);
    }
    near(
      last.stock[m],
      run.des.series[m][0].q + events.reduce((sum, { q }) => sum + q, 0),
      MATERIALS[m].name,
    );
    near(
      last.quarantine[m],
      run.batches.reduce((sum, batch) => sum + (batch.m === m ? batch.q : 0), 0),
      "quarantine",
    );
  });
  const usable = new Map();
  for (const event of run.des.events) {
    if (event.why === "Batch released") usable.set(event.lot, (usable.get(event.lot) ?? 0) + event.q);
    for (const input of event.inputs ?? []) {
      if (MATERIALS[input.m].level === 2 && input.lot) {
        usable.set(input.lot, usable.get(input.lot) - input.q);
        assert.ok(usable.get(input.lot) >= -1e-6, "used before its release");
      }
    }
  }
  for (const batch of run.batches) {
    near(
      batch.made,
      batch.q + (batch.scrapped ?? 0) + (["Released"].includes(batch.state) ? batch.made : 0),
      batch.no,
    );
  }
  for (const job of run.orders.filter((order) => order.ops && order.posted)) {
    assert.ok(job.posted <= job.q + 1e-6);
  }
  const bottles = run.orders.filter((order) => MATERIALS[order.m].level === 1 && order.issued);
  const rejected = bottles.reduce((sum, job) => sum + (job.rejected ?? 0), 0);
  assert.equal(rejected, run.kpi.rejected);
}

test("material reconciles under every rule for failed batches", () => {
  for (const change of [
    () => {},
    (c) => (c.quality.onFail = "Scrap"),
    (c) => Object.assign(c.quality, { onFail: "Ask", hours: 0 }),
    (c) => Object.assign(c.quality, { rejectEvery: 7, allowance: 0, failEvery: 2 }),
    (c) => Object.assign(c.quality, { rejectEvery: 1000, allowance: 20, most: 640, least: 300 }),
  ]) {
    const config = plantWith(change);
    reconcile(runFactory(config), config);
  }
});

test("batches keep to the size limits, and a cycle lost to a reject is made again", () => {
  const run = runFactory(plantWith());
  for (const batch of run.batches) {
    assert.ok(batch.made <= 320 + 1e-6);
    assert.ok(run.orders[batch.id - 1].q >= 80);
  }
  const done = run.orders.filter((order) => order.m === 1 && order.finish != null && order.rejected > 3);
  assert.ok(done.length > 3);
  done.forEach((job) => {
    near(job.posted, job.q, job.no);
    near(job.issued, job.q + job.rejected, job.no);
  });
});

test("a batch under test cannot be used; it frees its tank only when it is used or scrapped", () => {
  const run = runFactory(plantWith());
  for (const { log, bad, reworked } of run.batches.filter((batch) => batch.state === "Released")) {
    const at = (state) => log.find((entry) => entry.state === state)?.t;
    const wait = at("Released") - at("Testing");
    near(wait, (reworked ? 10 : 4) * HOUR, "test time");
    assert.ok(!bad);
  }
  const failed = run.batches.filter((batch) => batch.log.some((entry) => entry.state === "Failed"));
  assert.ok(failed.length >= 5 && failed.every((batch) => batch.reworked));
});

test("holding a tank makes the filler wait; releasing it restores the flow", () => {
  const config = plantWith((c) => (c.quality.failEvery = 0));
  const before = runFactory(config);
  const batch = before.batches.find((one) => one.m === 2 && one.log[0].t > TEN);
  const start = batch.log.find((entry) => entry.state === "Testing").t + HOUR;
  const hold = { t: start, type: "batch", order: batch.no, action: "hold" };
  const waiting = (run, from, to) =>
    run.des.periods[1]
      .filter((p) => p.state === "Starved" && [2, 8].includes(p.m) && p.b > from && p.a < to)
      .reduce((sum, p) => sum + Math.min(p.b, to) - Math.max(p.a, from), 0) / HOUR;
  const held = runFactory(config, { decisions: [hold] });
  assert.equal(past(held, start), past(before, start));
  reconcile(held, config);
  assert.equal(held.batches.find((one) => one.no === batch.no).state, "Held");
  assert.ok(
    !held.des.events.some((event) => event.inputs?.some((input) => input.lot === batch.id && input.m === 2)),
  );
  const later = start + 6 * DAY;
  assert.ok(waiting(held, start, later) > waiting(before, start, later) + 1);
  const free = { ...hold, t: start + 2 * DAY, action: "release" };
  const freed = runFactory(config, { decisions: [hold, free] });
  reconcile(freed, config);
  assert.equal(past(freed, free.t), past(held, free.t));
  assert.equal(freed.batches.find((one) => one.no === batch.no).state, "Released");
  assert.ok(waiting(freed, free.t, 28 * DAY) < waiting(held, free.t, 28 * DAY));
  assert.ok(freed.kpi.service > held.kpi.service);
});

test("a released batch can be recalled: only what is left goes back, and it can be scrapped", () => {
  const config = plantWith();
  const before = runFactory(config);
  const used = before.des.events.filter((event) => event.inputs?.some((input) => input.m === 2 && input.lot));
  const [first] = used;
  const { lot } = first.inputs.find((input) => input.m === 2);
  const batch = before.batches.find((one) => one.id === lot);
  const t = first.t + 0.5 * HOUR;
  const decisions = [{ t, type: "batch", order: batch.no, action: "hold" }];
  const held = runFactory(config, { decisions });
  reconcileRecalled(held, batch.no, t);
  decisions.push({ t: t + HOUR, type: "batch", order: batch.no, action: "scrap" });
  const gone = runFactory(config, { decisions }).batches.find((one) => one.no === batch.no);
  assert.ok(gone.state === "Scrapped" && gone.scrapped > 0 && gone.scrapped < gone.made);
});
function reconcileRecalled(run, no, t) {
  const batch = run.batches.find((one) => one.no === no);
  assert.equal(batch.state, "Held");
  assert.ok(batch.q > 0 && batch.q < batch.made);
  assert.ok(!run.des.events.some((e) => e.t > t && e.inputs?.some((i) => i.m === 2 && i.lot === batch.id)));
}

test("a scrapped batch is proposed again the next morning", () => {
  const config = plantWith((c) => (c.quality.onFail = "Scrap"));
  const run = runFactory(config);
  const scrapped = run.batches.filter((batch) => batch.state === "Scrapped");
  assert.ok(scrapped.length > 2);
  assert.ok(
    run.orders.some((order) => MATERIALS[order.m].level === 2 && order.why === "New component demand"),
  );
});

test("a job closed early keeps what it made; the rest is planned again", () => {
  const config = plantWith();
  const before = runFactory(config);
  for (const m of [0, 1, 2]) {
    const job = before.orders.find(
      (order) => order.m === m && order.startAt > TEN && order.finishAt - order.startAt > 1.5 * HOUR,
    );
    const t = job.startAt + HOUR;
    const run = runFactory(config, { decisions: [{ t, type: "close", order: job.no }] });
    const closed = run.orders.find((order) => order.no === job.no);
    assert.equal(past(run, t), past(before, t));
    assert.ok(closed.q < closed.closedFrom && closed.finish != null);
    near(closed.posted, closed.q, job.no);
    assert.ok(run.orders.some((order) => order.m === m && order.made === t && order.dropped == null));
    reconcile(run, config);
  }
  const done = before.orders.find((order) => order.m === 1 && order.finishAt < TEN).no;
  assert.throws(
    () => runFactory(config, { decisions: [{ t: TEN, type: "close", order: done }] }),
    /finished/,
  );
});

test("a batch is traced through its packs to named customer orders", () => {
  const run = runFactory(plantWith());
  const shipped = new Map();
  for (const batch of run.batches.filter((one) => one.m === 2 && one.state === "Released")) {
    const trace = traceBatch(run, batch.id);
    // By hand, the slow way: every shipped pack with a bottle that has blend of this batch.
    const holds = (list, lot, index, test) =>
      list
        .find(
          (unit) => unit.j.id === lot && !unit.rejected && unit.index <= index && index < unit.index + unit.q,
        )
        ?.inputs.some(test);
    let packs = 0;
    for (const truck of run.des.trucks.filter((one) => one.kind === "Outbound")) {
      for (const item of truck.items.filter((one) => one.m === 0)) {
        for (const input of item.src) {
          for (let k = 0; k < input.q && shipped.size < 3; k++) {
            const hit = holds(run.des.units[0], input.lot, input.index + k, (bottles) => {
              if (bottles.m !== 1) return false;
              for (let n = 0; n < bottles.q; n++) {
                if (
                  holds(
                    run.des.units[1],
                    bottles.lot,
                    bottles.index + n,
                    (i) => i.m === 2 && i.lot === batch.id,
                  )
                ) {
                  return true;
                }
              }
              return false;
            });
            packs += hit ? 1 : 0;
          }
        }
      }
    }
    if (shipped.size < 3 && trace.sales.length) {
      const total = trace.sales.reduce((sum, sale) => sum + sale.q, 0);
      assert.equal(packs, total);
      shipped.set(batch.no, total);
      assert.ok(trace.sales.every((sale) => run.sales.some((one) => one.id === sale.id && one.m === 0)));
    }
  }
  assert.equal(shipped.size, 3);
});

test("decisions on batches are refused when they make no sense", () => {
  const config = plantWith();
  const { batches } = runFactory(config);
  const testing = batches.find((batch) => batch.log[0].t > TEN);
  const t = testing.log.find((entry) => entry.state === "Testing").t + 60;
  const act =
    (action, order = testing.no) =>
    () =>
      runFactory(config, { decisions: [{ t, type: "batch", order, action }] });
  assert.throws(act("release"), /not on hold/);
  assert.throws(act("scrap"), /must be on hold/);
  assert.throws(act("rework"), /did not fail/);
  assert.throws(act("hold", "NONE"), /not in a tank/);
  assert.throws(act("eat"), /Unknown/);
});

test("the state is exact after a reload, and a damaged quality rule is refused", () => {
  const opening = plantWith();
  const [batch] = runFactory(opening).batches.filter((one) => one.log[0].t > TEN);
  const t = batch.log[0].t + 600;
  const decisions = [
    { t, type: "batch", order: batch.no, action: "hold" },
    { t: t + DAY, type: "batch", order: batch.no, action: "release" },
  ];
  const game = { opening, decisions };
  const pack = () => JSON.parse(JSON.stringify(packGames({ game, base: game, checkpoints: [] })));
  const saved = unpackGames(pack()).game;
  const state = (one) =>
    runFactory(one.opening, { decisions: one.decisions, capture: [t + 2 * DAY] }).captured[0].fingerprint;
  assert.equal(state(saved), state(game));
  const damaged = pack();
  damaged.pool.find((entry) => entry.quality).quality.most = 0;
  assert.throws(() => unpackGames(damaged));
});

// ---- Found by trying to break it ----
const lastWork = (run) =>
  Math.max(...run.des.periods.flat().map((p) => (p.state === "Running" ? p.b : 0))) / DAY;

test("two half-filled batches never lock the tank", () => {
  const config = plantWith((c) => (c.quality.onFail = "Scrap"));
  for (const [t, rule] of [
    [4 * DAY + 10 * HOUR, "short"],
    [TEN, "lemon"],
  ]) {
    const run = runFactory(config, { decisions: [{ t, type: "dispatch", rule }] });
    assert.ok(lastWork(run) > 25, rule + " stops on day " + lastWork(run));
  }
});

test("a batch is never larger than its tank", () => {
  assert.ok(lastWork(runFactory(plantWith((c) => (c.limits[8] = 240)))) > 25);
  const large = (c) => Object.assign(c.quality, { most: 640, least: 330 });
  assert.ok(lastWork(runFactory(plantWith(large))) > 25);
  const lot = (c) => Object.assign(c.mats[8], { lot: "FX", size: 400 });
  assert.throws(() => runFactory(plantWith(lot)), /does not fit its tank/);
});

test("the morning check respects the master schedule and does not repeat invalid proposals", () => {
  const none = runFactory(plantWith((c) => Object.assign(c.mats[0], { mrp: "M0", weeks: [0, 0, 0, 0] })));
  assert.equal(none.plan.filter((order) => order.m === 0 && order.ops).length, 0);
  const invalid = runFactory(
    plantWith((c) => c.mats[5].vendors.forEach((vendor) => (vendor.allowed = false))),
  );
  assert.ok(invalid.plan.filter((order) => order.invalid).length < 20);
});

test("a wait after blending does not hold back the next batch", () => {
  const wait = runFactory(plantWith((c) => (c.mats[2].versions[0].ops[0].wait = 0.25)));
  assert.ok(wait.kpi.service > 85, "service " + wait.kpi.service);
});

test("a need is ordered again once its version or supplier is valid", () => {
  const version = runFactory(plantWith((c) => (c.mats[1].versions[0].from = 4)));
  assert.ok(
    version.orders.some((order) => order.m === 1 && !order.invalid && Math.floor(order.made / DAY) === 4),
  );
  const vendor = runFactory(plantWith((c) => c.mats[3].vendors.forEach((entry) => (entry.from = 5))));
  assert.ok(
    vendor.orders.some((order) => order.m === 3 && !order.invalid && Math.floor(order.made / DAY) === 5),
  );
});

test("a shorter wait in the middle of a batch does not lock the tank", () => {
  const config = plantWith((c) => {
    c.limits[2] = 320;
    c.mats[2].versions.forEach((version) => (version.ops[0].wait = 8));
  });
  const next = structuredClone(config);
  next.mats[2].versions.forEach((version) => (version.ops[0].wait = 0));
  for (const t of [23400, 276067, 364413]) {
    const run = runFactory(config, { decisions: [{ t, type: "replan", config: next }] });
    const released = run.batches.filter((batch) => batch.m === 2 && batch.state === "Released").length;
    assert.ok(released > 18, `only ${released} batches after a replan at ${t}`);
  }
});

test("a product that could not be made yet is ordered in full once its version is valid", () => {
  const lemon = (sales, change) =>
    plantWith((c) => {
      c.orders = c.orders.filter((line) => line.m !== 6);
      sales.forEach(([d, q]) => c.orders.push({ type: 0, m: 6, d, q, locked: true }));
      change(c.mats[6]);
      prepareConfig(c);
    });
  const late = runFactory(lemon([[5, 200]], (mat) => (mat.versions[0].from = 8)));
  assert.equal(late.sales.find((sale) => sale.m === 6).left, 0);
  const weeks = { mrp: "M0", weeks: [200, 0, 0, 0] };
  const master = lemon([[9, 200]], (mat) => Object.assign(mat, weeks, { versions: mat.versions }));
  master.mats[6].versions[0].from = 5;
  assert.equal(runFactory(master).sales.find((sale) => sale.m === 6).left, 0);
  const small = runFactory(
    lemon(
      [
        [5, 70],
        [9, 90],
      ],
      (mat) => (mat.versions[0].min = 100),
    ),
  );
  const shown = small.plan
    .filter((order) => order.m === 6 && order.invalid)
    .reduce((sum, { q }) => sum + q, 0);
  assert.ok(shown >= 100, `only ${shown} of the missing packs are shown`);
  assert.ok(small.issues.length < 20, small.issues.length + " messages");
});
