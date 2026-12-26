// Every quantity has a batch: opening stock, what a process order makes, what a purchase brings. For each one:
// where it is, what went into it, and what it went into. Read from a finished run; it steers nothing.
import { manualIssues } from "./reservations.js";
import { round6 } from "./util.js";

const EPS = 1e-6;
const HOUR = 3600;

/**
 * The batches that exist at `time`, the oldest first:
 * { no, m, lot, order?, t, got, free, test, dock, used, out, own, scrapped, back, rejected, from, to, sales }.
 *
 * lot is the id of the order that made or brought it, 0 for opening stock; order is that order. t is when the
 * batch came to be: with the release of a process order, else with the first receipt. got is what was received
 * in all. It is now free to use, in its test, on the dock, used in production, out of the plant for customers,
 * taken for the plant's own use, or scrapped. back is what customers returned, which is free again; rejected
 * are pieces that inspection took out before the receipt. from and to are Maps: the batches that went into it,
 * and those it went into, with the quantity issued. sales maps a sales order to { q, t, arrive }: what left for
 * it, when at first, and with a site when the last of it arrives. A number never changes: later batches only
 * come after it.
 */
export function batchesAt(run, time) {
  const { des, orders, config } = run;
  const found = new Map();
  const batch = (m, lot, t) => {
    const name = m + "|" + lot;
    if (!found.has(name)) {
      const stock = { got: 0, free: 0, test: 0, dock: 0, used: 0, out: 0, own: 0, scrapped: 0 };
      const links = { back: 0, rejected: 0, from: new Map(), to: new Map(), sales: new Map() };
      found.set(name, { m, lot, ...(lot && { order: orders[lot - 1] }), t, ...stock, ...links });
    }
    return found.get(name);
  };
  const add = (map, key, q) => map.set(key, (map.get(key) ?? 0) + q);

  des.series.forEach(([opening], m) => {
    if (config.mats[m].stock > 0) {
      const own = batch(m, 0, 0);
      own.got = config.mats[m].stock; // what found no room yet waits in staging
      own.free = opening.q;
    }
  });
  for (const { id, m, q, kind, ops, placed } of orders) {
    if (kind === "Quality release") {
      const own = batch(m, id, 0); // opening stock that is still in its test
      own.got = own.test = q;
    } else if (ops && placed != null && placed <= time) {
      batch(m, id, placed); // from its release, so that everything about it can be filed there
    }
  }
  let last = null;
  for (const { t, m, q, why, lot, inputs, quarantined, rejected, order } of des.events) {
    if (t > time) {
      break;
    }
    const isBack = last?.why === "Back to quarantine" && last.lot === lot && last.t === t;
    last = { why, lot, t };
    if (why === "Rejected at inspection") {
      batch(m, lot, t).rejected += rejected ?? 1;
    } else if (quarantined) {
      const own = batch(m, lot, t);
      own.test += quarantined;
      if (why === "Scrapped") {
        own.scrapped -= quarantined;
      } else if (quarantined > 0 && !isBack) {
        own.got += quarantined;
      }
    } else if (why === "Returned from order") {
      // Issued by hand and not needed: it is free again, and never went into that order.
      const own = batch(m, lot, t);
      const target = batch(orders[order - 1].m, order, t);
      own.free += q;
      own.used -= q;
      for (const [map, key] of [
        [own.to, target],
        [target.from, own],
      ]) {
        const left = map.get(key) - q;
        if (left > EPS) {
          map.set(key, left);
        } else {
          map.delete(key);
        }
      }
    } else if (q > 0) {
      const own = batch(m, lot, t);
      own.free += q;
      if (why === "Returned") {
        own.back += q;
        own.out -= q;
      } else if (why === "Quality release") {
        own.test -= q;
      } else if (why !== "Batch released" && why !== "Staged opening") {
        own.got += q;
      }
    } else if (why !== "Reserved") {
      for (const input of inputs ?? []) {
        const own = batch(m, input.lot, t);
        own.free -= input.q;
        if (why === "Component issue") {
          const target = batch(orders[lot - 1].m, lot, t);
          own.used += input.q;
          add(own.to, target, input.q);
          add(target.from, own, input.q);
        } else if (why === "To the dock" || why === "Shipped") {
          own.dock += input.q;
        }
      }
    }
  }
  // What is reserved by hand leaves its batch when it is issued, not before.
  for (const { t, m, lots } of manualIssues(run, time).issues) {
    for (const { lot, q } of lots) {
      const own = batch(m, lot, t);
      own.free -= q;
      own.own += q;
    }
  }
  for (const truck of des.trucks) {
    if (truck.kind === "Outbound" && truck.t <= time) {
      for (const { sale, m, src } of truck.items) {
        for (const { lot, q } of src) {
          const own = batch(m, lot, truck.t);
          own.dock -= q;
          own.out += q;
          const known = own.sales.get(sale) ?? { q: 0, t: truck.t };
          known.q += q;
          known.arrive = truck.arrive; // only with a site
          own.sales.set(sale, known);
        }
      }
    }
  }
  const list = [...found.values()].sort((a, b) => a.t - b.t || a.lot - b.lot || a.m - b.m);
  list.forEach((own, k) => {
    own.no = String(k + 1).padStart(10, "0");
    for (const key of ["got", "free", "test", "dock", "used", "out", "own", "scrapped", "back"]) {
      own[key] = Math.abs(own[key]) < EPS ? 0 : round6(own[key]);
    }
  });
  return list;
}

/**
 * The batch where-used list: every batch that this one went into ("to") or is made of ("from"), at all levels,
 * each with what it took or gave: [{ batch, m, q }], q of material m. As in SAP it follows whole batches.
 */
export function whereUsed(batch, way) {
  const found = new Map();
  const queue = [batch];
  for (const one of queue) {
    for (const [other, q] of one[way]) {
      if (!found.has(other)) {
        found.set(other, { batch: other, m: way === "to" ? one.m : other.m, q: 0 });
        queue.push(other);
      }
      const entry = found.get(other);
      entry.q = round6(entry.q + q);
    }
  }
  return [...found.values()];
}

const WORK = { Cleaning: "Cleaning", Setup: "Setup", Running: "Running", Indexing: "Running" };
const REST = new Set(["Off shift", "Idle"]);

/**
 * What the lines did for an order up to `time`, for its batch record, one entry per line in the order of their
 * work: { line, a, b, work: [{ state, hours }], stops: [{ state, m, hours }] }. a and b are its first and last
 * moment at work, null before it starts; m is the material that a stop is about. Closed hours do not count.
 */
export function workLog({ des }, { id }, time) {
  const log = [];
  des.periods.forEach((list, line) => {
    const own = { line, a: null, b: null, work: [], stops: [] };
    for (const { a, b, job, state, m } of list) {
      if (a >= time) {
        break;
      }
      if (job !== id || REST.has(state)) {
        continue;
      }
      const end = Math.min(b, time);
      const about = ["Blocked", "Starved"].includes(state) ? m : null;
      const kind = WORK[state] ?? state;
      const entries = WORK[state] ? own.work : own.stops;
      let entry = entries.find((one) => one.state === kind && (one.m ?? null) === about);
      if (!entry) {
        entry = { state: kind, ...(!WORK[state] && { m: about }), hours: 0 };
        entries.push(entry);
      }
      entry.hours += (end - a) / HOUR;
      if (WORK[state]) {
        own.a ??= a;
        own.b = end;
      }
    }
    if (own.work.length || own.stops.length) {
      log.push(own);
    }
  });
  return log.sort((one, other) => (one.a ?? Infinity) - (other.a ?? Infinity));
}
