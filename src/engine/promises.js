import { LINE_NAMES, MATERIAL_NAMES } from "./catalog.js";

const EPS = 1e-6;
const NEVER = 99;

/**
 * Which customer promises changed between two runs, and why.
 *
 * before, after: results of runFactory with the same past up to `time`.
 * Returns one entry per sale whose last shipment or late quantity changed:
 * { id, m, d, q, was, is: { day, late }, later, why, order }. day is null if it is never complete.
 */
export function movedPromises(before, after, time) {
  const old = new Map(before.sales.map((sale) => [sale.id, sale]));
  const outcome = (sale) => ({ day: sale.finished ?? null, late: sale.late ?? 0 });
  const moved = [];
  for (const sale of after.sales) {
    const was = old.get(sale.id);
    if (!was || was.d !== sale.d || was.q !== sale.q) {
      continue; // new or changed by the player: not an existing promise
    }
    const [a, b] = [outcome(was), outcome(sale)];
    const change = b.late - a.late || (b.day ?? NEVER) - (a.day ?? NEVER);
    if (Math.abs(change) > EPS) {
      const reason =
        change > 0 ? findCause(before, after, time, sale) : { why: "Its packs are ready sooner" };
      moved.push({
        id: sale.id,
        m: sale.m,
        d: sale.d,
        q: sale.q,
        was: a,
        is: b,
        later: change > 0,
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

/** The first moment its work should have gone on, and what the line did instead. */
function findCause(before, after, time, sale) {
  const jobs = before.orders.filter(
    (order) => order.ops && order.dropped == null && order.covers?.some((cover) => cover.id === sale.id),
  );
  // From the packs down to the blend: what stopped the packs is the nearest cause.
  let first = null;
  for (const job of jobs) {
    before.des.periods.forEach((list, line) => {
      for (const period of list) {
        if (
          period.job !== job.id ||
          period.b <= time ||
          !["Running", "Setup", "Cleaning"].includes(period.state)
        ) {
          continue;
        }
        const at = Math.max(period.a, time) + 0.01;
        const now = after.des.at(at).stations[line];
        const same = now.job && after.orderNo(now.job) === job.no;
        if (!same || now.state !== period.state) {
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
    return { why: rival ? `${rival.id} is due first and takes its packs` : "Its packs are ready later" };
  }
  const { line, now, job, same } = first;
  const name = LINE_NAMES[line];
  const other = now.job ? after.orders[now.job - 1] : null;
  const why =
    now.state === "Starved"
      ? `${name} waits for ${MATERIAL_NAMES[now.m]} instead of making ${job.no}`
      : now.state === "No crew" || now.state === "No cleaner"
        ? `${name} has no ${now.state === "No crew" ? "crew" : "cleaning unit"} for ${other?.no ?? job.no}`
        : now.state === "Blocked"
          ? `${name} is blocked: ${MATERIAL_NAMES[now.m]} has no room`
          : other && !same
            ? `${name} works on ${other.no}${purpose(other)} instead of ${job.no}`
            : `${name} makes ${job.no} later`;
  return { why, order: other && !same ? other.no : job.no, at: Math.floor(first.at) };
}
