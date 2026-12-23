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

/**
 * The site: forklifts, door, pallets and store places are never used twice, and a delivery is stock
 * only after a forklift has brought it in. Times are compared to a millisecond, because a move can
 * start a millionth of a second before another one ends.
 */
function checkSite(run, configAt) {
  const ms = (t) => Math.round(t * 1000);
  const { moves, waits, trucks, limit } = run.des;
  const { site } = configAt(0);
  const visits = new Map(trucks.filter(({ no }) => no).map((truck) => [truck.no, truck]));
  for (const move of moves) {
    const name = "move " + move.no;
    const hour = (move.a % DAY) / HOUR;
    assert.ok(move.a < move.b && move.q > 0, name + " takes no time or moves nothing");
    assert.ok(
      move.q <= (site.pallet[move.m] || Math.ceil(limit[move.m] / 4)),
      name + " is more than a pallet",
    );
    assert.ok(
      hour >= site.hours[0] - 1e-6 && hour < site.hours[1],
      name + " starts while the dock is closed",
    );
    const { in: from, out } = visits.get(move.from) ?? {};
    assert.ok(move.to === "Store" && from != null, `${name} goes from ${move.from} to ${move.to}`);
    assert.ok(ms(move.a) >= ms(from) && ms(move.b) <= ms(out), name + " is not while its truck is here");
    // Who else is under way when this one starts, itself included.
    const same = moves.filter(({ a, b }) => ms(a) <= ms(move.a) && ms(move.a) < ms(b));
    const lifts = Math.max(...[move.a, move.a - 0.001].map((t) => configAt(t).site.forklifts));
    assert.ok(same.length <= lifts, `${same.length} moves at once with ${lifts} forklifts`);
    assert.equal(new Set(same.map(({ lift }) => lift)).size, same.length, name + " shares its forklift");
    assert.equal(new Set(same.map(({ from }) => from)).size, 1, "two trucks at the door at " + move.a);
  }
  checkPlaces(run, moves, ms);
  checkDeliveries(run, moves, visits, ms);
  const open = new Map();
  for (const { a, b, what, why } of waits) {
    assert.ok(["No free place in the store", "No free door"].includes(why), what + " waits: " + why);
    assert.ok((b == null || a < b) && a >= (open.get(what) ?? 0) - 1e-6, what + " waits twice at " + a);
    open.set(what, b ?? Infinity);
  }
}

/** Stock, quarantine and what a forklift is bringing never exceed a store. */
function checkPlaces(run, moves, ms) {
  run.des.series.forEach((events, m) => {
    const steps = [
      ...events.map(({ t, after, inTest }) => ({ t: ms(t), after, inTest })),
      ...moves.filter((move) => move.m === m).map(({ a, q }) => ({ t: ms(a), coming: q })),
      ...moves.filter((move) => move.m === m).map(({ b, q }) => ({ t: ms(b), coming: -q })),
    ].sort((x, y) => x.t - y.t);
    let [stock, tested, coming] = [0, 0, 0];
    steps.forEach(({ t, after, inTest, coming: more = 0 }, k) => {
      stock = after ?? stock;
      tested = inTest ?? tested;
      coming += more;
      if (steps[k + 1]?.t !== t) {
        const all = stock + tested + coming;
        assert.ok(
          all <= run.des.limit[m] + 1e-5,
          `${all} in the store of ${MATERIALS[m].name} at ${t / 1000}`,
        );
      }
    });
  });
}

/** Each delivery enters stock by its moves alone, piece by piece, and is finished when all is in. */
function checkDeliveries(run, moves, visits, ms) {
  const key = ({ m, q }, order, t) => [m, q, order, ms(t)].join();
  const stored = run.des.events.filter(({ q, lot, m, why }) => {
    const order = q > 0 && lot && run.orders[lot - 1];
    return order && !order.ops && order.m === m && why !== "Quality release";
  });
  const ended = moves.filter(({ b }) => ms(b) < ms(28 * DAY));
  assert.deepEqual(
    stored.map((event) => key(event, event.lot, event.t)).sort(),
    ended.map((move) => key(move, move.order, move.b)).sort(),
    "stock and forklifts do not agree on what came in",
  );
  const sum = (list) => list.reduce((all, { q }) => all + q, 0);
  for (const order of run.orders.filter(({ ops, kind }) => !ops && kind !== "Quality release")) {
    const pieces = stored.filter(({ lot }) => lot === order.id);
    const inside = sum(pieces);
    pieces.forEach(({ index }, k) => near(index, sum(pieces.slice(0, k)), order.no + " piece " + k));
    near(inside, order.posted ?? 0, order.no + " in the store");
    assert.ok(inside <= order.q + 1e-6, order.no + " came in twice");
    assert.ok(order.finish == null || order.finishAt === pieces.at(-1).t, order.no + " was not all in yet");
    assert.equal(
      order.finish != null,
      inside > order.q - 1e-6,
      order.no + " is finished too early or too late",
    );
  }
  for (const { no, items, out } of visits.values()) {
    const left = sum(items) - sum(moves.filter(({ from, b }) => from === no && ms(b) < ms(28 * DAY)));
    assert.equal(out < Infinity, left < 1e-6, no + " left with goods, or stayed empty");
  }
}

/** automatic: nothing waits for the player. */
export function checkRun(run, configAt, automatic = false) {
  checkBatches(run, configAt, automatic);
  checkStock(run);
  checkOrders(run);
  checkLines(run, configAt);
  if (configAt(0).site) {
    checkSite(run, configAt);
  }
  for (const sale of run.sales) {
    assert.ok(sale.left > -1e-6 && sale.left <= sale.q + 1e-6, sale.id + " shipped more than ordered");
  }
}
