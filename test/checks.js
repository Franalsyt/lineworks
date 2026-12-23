// What must hold in every run, whatever the settings and decisions. Used by the random games.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { MATERIALS } from "../src/engine/catalog.js";

export const HOUR = 3600;
export const DAY = 24 * HOUR;
const WORK = ["Cleaning", "Setup", "Running"];
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 2e-3, `${text}: ${a} and ${b}`);

/** Repeatable random numbers, so a failing game can be played again from its number. */
export function dice(seed) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const whole = (from, to) => from + Math.floor(next() * (to - from + 1));
  return {
    whole,
    chance: (share) => next() < share,
    pick: (...options) => options[whole(0, options.length - 1)],
    share: next,
  };
}

/** A fingerprint of everything that happened before `time`. */
export function past(run, time) {
  const hash = createHash("sha256");
  for (const event of run.des.events) {
    if (event.t < time) {
      hash.update(JSON.stringify(event));
    }
  }
  for (const { a, b, state, job } of run.des.periods.flat()) {
    if (a < time) {
      hash.update(JSON.stringify([a, Math.min(b, time), state, job]));
    }
  }
  return hash.digest("hex");
}

function checkStock(run) {
  const last = run.snap.at(-1);
  run.des.series.forEach((events, m) => {
    const { name } = MATERIALS[m];
    const limit = run.des.limit[m] ?? Infinity;
    let stock = 0;
    let quarantine = 0;
    for (const event of events) {
      stock += event.q;
      quarantine = event.inTest ?? quarantine;
      near(stock, event.after, `${name} is not the sum of its movements at ${event.t}`);
      assert.ok(event.after > -1e-5 && quarantine > -1e-5, `${name} is negative at ${event.t}`);
      assert.ok(event.after + quarantine <= limit + 1e-5, `${name} is above its capacity at ${event.t}`);
    }
    near(stock, last.stock[m], name + " on the last day");
    if (run.batches) {
      const inBatches = run.batches.reduce((sum, batch) => sum + (batch.m === m ? batch.q : 0), 0);
      near(quarantine, inBatches, name + " in quarantine");
    }
  });
}

/** Orders: nothing arrives unplaced or runs unreleased, and each took exactly its components. */
function checkOrders(run) {
  const issued = new Map();
  const free = new Map(); // litres per batch the filler may use
  const batches = new Map((run.batches ?? []).map((batch) => [batch.id, batch]));
  for (const event of run.des.events) {
    if (event.why === "Batch released") {
      free.set(event.lot, (free.get(event.lot) ?? 0) + event.q);
    } else if (event.q > 0 && event.lot) {
      const order = run.orders[event.lot - 1];
      assert.ok(order.placed != null && order.placed <= event.t + 1e-6, order.no + " arrived unplaced");
    }
    if (event.why === "Component issue") {
      const key = event.lot + "/" + event.m;
      issued.set(key, (issued.get(key) ?? 0) - event.q);
    }
    for (const input of event.inputs ?? []) {
      if (batches.has(input.lot) && MATERIALS[input.m].level === 2) {
        free.set(input.lot, (free.get(input.lot) ?? 0) - input.q);
        assert.ok(free.get(input.lot) > -1e-3, batches.get(input.lot).no + " was used before its release");
      }
    }
  }
  const open = run.orders.filter((order) => order.dropped == null).map((order) => order.no);
  assert.equal(new Set(open).size, open.length, "an order number is used twice");
  for (const order of run.orders.filter(({ ops }) => ops)) {
    if (order.startAt != null) {
      assert.ok(order.placed != null && order.placed <= order.startAt + 1e-6, order.no + " ran unreleased");
    }
    if (order.issued) {
      for (const item of order.bom) {
        const planned = (item.q / order.q) * order.issued;
        near(issued.get(order.id + "/" + item.m) ?? 0, planned, order.no + " components");
      }
      if (order.finish != null) {
        near(order.posted, order.q, order.no + " finished short");
      }
    }
  }
}

/** Lines: one job in one place, and never more people or cleaning units at work than there are. */
function checkLines(run, configAt) {
  const lines = run.des.periods;
  for (const list of lines) {
    list.forEach((period, k) => {
      assert.ok(!k || period.a >= list[k - 1].b - 1e-6, "a line does two things at " + period.a);
    });
  }
  const moments = [...new Set(lines.flat().map(({ a }) => a))].sort((a, b) => a - b);
  const at = lines.map(() => 0);
  for (const t of moments) {
    const now = lines.map((list, line) => {
      while (list[at[line] + 1]?.a <= t) {
        at[line]++;
      }
      const period = list[at[line]];
      return period && period.a <= t && t < period.b - 1e-6 ? period : null;
    });
    const busy = now.map((period) => WORK.includes(period?.state));
    const jobs = now.filter((_, line) => busy[line]).map(({ job }) => job);
    assert.equal(new Set(jobs).size, jobs.length, "a job is on two lines at " + t);
    const { plant } = configAt(t);
    if (plant) {
      const people = plant.needs.reduce(
        (sum, need, line) => sum + (busy[line] ? Math.min(need, plant.crew) : 0),
        0,
      );
      assert.ok(people <= plant.crew, `${people} people work at ${t}, the crew is ${plant.crew}`);
      const cleaning = now.filter((period) => period?.state === "Cleaning").length;
      assert.ok(cleaning <= plant.cleaners, `${cleaning} lines clean at ${t}`);
    }
  }
}

/** Batches: tested for the full time, rejects counted once, and no half-filled batch stuck for good. */
function checkBatches(run, configAt, automatic) {
  if (!run.batches) {
    return;
  }
  const rejected = run.des.units.flat().reduce((sum, unit) => sum + (unit.rejected ? unit.q : 0), 0);
  near(rejected, run.kpi.rejected, "bottles rejected");
  for (const { no, log } of run.batches) {
    log.forEach(({ t, state }, k) => {
      const next = log[k + 1];
      if (state === "Testing" && ["Released", "Failed", "Rework"].includes(next?.state)) {
        const hours = configAt(t).quality.hours;
        assert.ok(
          next.t - t >= hours * HOUR - 1,
          `${no} was tested for ${(next.t - t) / HOUR} of ${hours} h`,
        );
      }
    });
  }
  // Two batches of one blend that are both half full, for more than a week, never get finished.
  for (const m of [2, 8]) {
    const stuck = run.batches.filter(
      ({ m: blend, log }) => blend === m && log.at(-1).state === "Filling" && log.at(-1).t < 19 * DAY,
    );
    assert.ok(!automatic || stuck.length < 2, stuck.map(({ no }) => no).join(" and ") + " lock the tank");
  }
}

/** automatic: nothing waits for the player. */
export function checkRun(run, configAt, automatic = false) {
  checkBatches(run, configAt, automatic);
  checkStock(run);
  checkOrders(run);
  checkLines(run, configAt);
  for (const sale of run.sales) {
    assert.ok(sale.left > -1e-6 && sale.left <= sale.q + 1e-6, sale.id + " shipped more than ordered");
  }
}
