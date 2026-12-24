import { LINE_NAMES, MATERIAL_NAMES } from "./catalog.js";
import { openQty } from "./util.js";

const EPS = 1e-6;
const NEVER = 99;
const DAY = 86400;

/**
 * Which customer promises changed between two runs, and why.
 *
 * before, after: results of runFactory with the same past up to `time`.
 * Returns one entry per sale whose last shipment (with a site: arrival) or late or missing quantity changed:
 * { id, m, d, q, was, is: { day, late, left }, later, why, order }. day is null if it is never complete.
 */
export function movedPromises(before, after, time) {
  const old = new Map(before.sales.map((sale) => [sale.id, sale]));
  const outcome = (sale, { config }) => ({
    day: sale.finished ?? null,
    late: sale.late ?? 0,
    left: openQty(sale, config.site),
  });
  const { site } = after.config;
  const moved = [];
  for (const sale of after.sales) {
    const was = old.get(sale.id);
    if (!was || was.d !== sale.d || was.q !== sale.q) {
      continue; // new or changed by the player: not an existing promise
    }
    const [a, b] = [outcome(was, before), outcome(sale, after)];
    const changes = [b.late - a.late, (b.day ?? NEVER) - (a.day ?? NEVER), b.left - a.left];
    const worse = changes.some((change) => change > EPS);
    const better = changes.some((change) => change < -EPS);
    if (worse || better) {
      const reason = !worse
        ? { why: site ? "Its packs arrive sooner" : "Its packs are ready sooner" }
        : changes[0] < -EPS
          ? {
              why:
                "Fewer packs are late, but " +
                (changes[1] > EPS
                  ? `the last ones ${site ? "arrive" : "leave"} later`
                  : "more are never delivered"),
            }
          : (takenBy(before, after, sale) ?? findCause(before, after, time, sale));
      moved.push({
        id: sale.id,
        m: sale.m,
        d: sale.d,
        q: sale.q,
        was: a,
        is: b,
        later: worse,
        ...reason,
      });
    }
  }
  return moved.sort((a, b) => b.later - a.later || a.d - b.d);
}

/** Customers an order is for, in a few words. */
const purpose = (order) => {
  const sales = [...new Set((order?.covers ?? []).filter((cover) => cover.id).map((cover) => cover.id))];
  return sales.length
    ? " for " + sales.slice(0, 2).join(" and ") + (sales.length > 2 ? " and others" : "")
    : "";
};

/** Tells whether a job has had less running time at a moment than it had before the change. */
function lag(before, after) {
  const pieces = (run, id) =>
    run.des.periods.flat().filter((period) => period.job === id && period.state === "Running");
  const until = (list, t) => list.reduce((sum, { a, b }) => sum + Math.max(0, Math.min(b, t) - a), 0);
  const known = new Map();
  return (job, t) => {
    if (!known.has(job.no)) {
      const now = after.orders.find((order) => order.no === job.no && order.dropped == null);
      known.set(job.no, { now, was: pieces(before, job.id), is: now ? pieces(after, now.id) : [] });
    }
    const { now, was, is } = known.get(job.no);
    // Behind for a moment, but done in time all the same: not the cause.
    if (now?.finishAt <= Math.max(t, job.finishAt ?? 0) && !now.closedFrom) {
      return false;
    }
    return until(is, t) < until(was, t) - 1;
  };
}

/** The ends of the days on which a sale was due and, before the change, complete. */
function checkTimes(before, sale) {
  const was = before.sales.find(({ id }) => id === sale.id);
  return [sale.d + 1, was.finished == null ? 28 : was.finished + 1].map((day) => day * DAY);
}

/** True if fewer packs of its product were made in time than before. */
function madeLess(before, after, sale) {
  const received = (run, t) =>
    run.des.series[sale.m].reduce((sum, { t: at, q }) => sum + (at <= t && q > 0 ? q : 0), 0);
  return checkTimes(before, sale).some((t) => received(after, t) < received(before, t) - EPS);
}

/** If no fewer packs were made in time, another sale took them: names it, else null. */
function takenBy(before, after, sale) {
  if (madeLess(before, after, sale)) {
    return null;
  }
  const shipped = (run, t) => {
    const perSale = new Map();
    for (const truck of run.des.trucks) {
      for (const item of truck.kind === "Outbound" && (truck.arrive ?? truck.t) <= t ? truck.items : []) {
        if (item.m === sale.m && item.sale) {
          perSale.set(item.sale, (perSale.get(item.sale) ?? 0) + item.q);
        }
      }
    }
    return perSale;
  };
  for (const t of checkTimes(before, sale)) {
    const old = shipped(before, t);
    const gains = [...shipped(after, t)]
      .map(([id, q]) => [id, q - (old.get(id) ?? 0)])
      .filter(([id, gain]) => id !== sale.id && gain > EPS)
      .sort((a, b) => b[1] - a[1]);
    if (gains.length) {
      return { why: gains[0][0] + " takes its packs" };
    }
  }
  return null;
}

/** What a line that stands still has to do with a job. */
const STANDS = {
  "No crew": (name, no) => `${name} has no crew for ${no}`,
  "No cleaner": (name, no) => `${name} has no cleaning unit for ${no}`,
  "No power": (name, no) => `${name} has no power for ${no}`,
  "No technician": (name) => `${name} waits for a technician`,
  Repair: (name) => `${name} is under repair`,
  Service: (name) => `${name} is in service`,
};

/** The first moment its work should have gone on, and what the line did instead. */
function findCause(before, after, time, sale) {
  const jobs = before.orders.filter(
    (order) => order.ops && order.dropped == null && order.covers?.some((cover) => cover.id === sale.id),
  );
  const isBehind = lag(before, after);
  // From the packs down to the blend: what stopped the packs is the nearest cause.
  let first = null;
  for (const job of jobs) {
    before.des.periods.forEach((list, line) => {
      for (const period of list) {
        if (
          period.job !== job.id ||
          period.b <= time ||
          period.state !== "Running" ||
          !isBehind(job, period.b)
        ) {
          continue;
        }
        const at = Math.max(period.a, time) + 0.01;
        const now = after.des.at(at).stations[line];
        const same = now.job && after.orderNo(now.job) === job.no;
        if (!same || now.state !== "Running") {
          if (!first || at < first.at) {
            first = { at, line, now, job, same };
          }
          break;
        }
      }
    });
  }
  if (!first) {
    const rival = after.sales.find(
      (other) =>
        other.m === sale.m &&
        other.d <= sale.d &&
        !before.sales.some((was) => was.id === other.id && was.q >= other.q),
    );
    const isMade = after.config.site && !madeLess(before, after, sale);
    return {
      why: rival
        ? `${rival.id} is due first and takes its packs`
        : isMade
          ? "Its packs go out on a later truck"
          : "Its packs are ready later",
    };
  }
  const { line, now, job, same } = first;
  const name = LINE_NAMES[line];
  const other = now.job ? after.orders[now.job - 1] : null;
  const closed = after.orders.some((order) => order.no === job.no && order.closedFrom > order.q);
  const why = closed
    ? `${job.no} was closed early`
    : now.state === "Starved"
      ? `${name} waits for ${MATERIAL_NAMES[now.m]} instead of making ${job.no}`
      : STANDS[now.state]
        ? STANDS[now.state](name, other?.no ?? job.no)
        : now.state === "Blocked"
          ? `${name} is blocked: ${MATERIAL_NAMES[now.m]} has no room`
          : other && !same
            ? `${name} works on ${other.no}${purpose(other)} instead of ${job.no}`
            : `${name} makes ${job.no} later`;
  return { why, order: other && !same ? other.no : job.no, at: Math.floor(first.at) };
}
