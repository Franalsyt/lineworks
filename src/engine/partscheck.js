// The material availability check: whether the components of a process order can be there when it starts.
// Read from a finished run. As in SAP it only informs: a line starts with what lies in stock.
import { componentsOf, quantityAt, rulesAt } from "./prepare.js";
import { dayCode, minus, round6, times } from "./util.js";

const DAY = 86400;
const DAYS = 28;
const EPS = 1e-6;

/**
 * What has moved up to `time`: received and rejected per order, issued per order and material, set aside per
 * material and day.
 */
function movedSoFar({ des, orders }, time) {
  const received = {};
  const rejected = {};
  const issued = {};
  const aside = {};
  for (const { t, m, q, why, lot, ref, rejected: pieces = 1, order } of des.events) {
    if (t > time) {
      break;
    }
    if (why === "Component issue") {
      const key = lot + "|" + m;
      issued[key] = (issued[key] ?? 0) - q;
    } else if (why === "Returned from order") {
      const key = order + "|" + m;
      issued[key] -= q;
    } else if (why === "Reserved") {
      const key = m + "|" + ref;
      aside[key] = (aside[key] ?? 0) - q;
    } else if (why === "Rejected at inspection") {
      rejected[lot] = (rejected[lot] ?? 0) + pieces;
    } else if (lot && why !== "Returned" && orders[lot - 1].m === m) {
      received[lot] = (received[lot] ?? 0) + q;
    }
  }
  return { received, rejected, issued, aside };
}

/**
 * Checks the components of all process orders that are released and not finished at `time`, the one released
 * first before the others: order id → [{ m, q, confirmed, day }]. q is what the order needs in all, confirmed
 * what it has taken or can count on by its start day, and day the first day with everything, null if there
 * is none.
 *
 * Counted are stock, bulk in its test, and orders placed or released, each on its planned day. Proposals do
 * not count: nobody has ordered them yet. `proposals` are checked as if each were released now, alone.
 */
export function partsCheck(run, time, proposals = []) {
  const { orders, des, config } = run;
  const { received, rejected, issued, aside } = movedSoFar(run, time);
  const today = Math.min(DAYS - 1, Math.floor(time / DAY));
  const dayOf = (d) => Math.min(DAYS - 1, Math.max(today, d));
  const { quarantine } = des.at(time);
  const free = config.mats.map(() => times(DAYS)); // per day: first what comes and goes, then what is left
  free.forEach((row, m) => (row[today] = des.stockAt(m, time) + (quarantine?.[m] ?? 0)));
  const isOpen = ({ placed, finishAt, invalid }) =>
    placed != null && placed <= time && !invalid && !(finishAt != null && finishAt <= time);
  const open = orders.filter(isOpen);
  for (const order of open) {
    const { id, m, d, arrival } = order;
    free[m][dayOf(arrival ?? d)] += Math.max(0, quantityAt(order, time) - (received[id] ?? 0));
  }
  const rules = rulesAt(run, time);
  for (const { type, m, q, d } of rules.orders) {
    if (type === 2) {
      free[m][dayOf(d)] -= Math.max(0, q - (aside[m + "|" + dayCode(d)] ?? 0));
    }
  }
  for (const row of free) {
    row.forEach((qty, d) => (row[d] = d > today ? row[d - 1] + qty : qty));
  }
  const least = (m, from) => Math.min(...free[m].slice(from)); // what nobody else needs later
  const take = (m, from, qty) => {
    for (let d = from; d < DAYS; d++) {
      free[m][d] -= qty;
    }
  };
  function check(order, isFirm) {
    const { id, release } = order;
    const start = dayOf(release ?? today);
    const taken = (m) => issued[id + "|" + m] ?? 0;
    return componentsOf(order, time, rules, taken, rejected[id]).map(({ m, q, left: rest }) => {
      const now = Math.min(rest, Math.max(0, least(m, start)));
      let day = start;
      while (day < DAYS && least(m, day) < rest - EPS) {
        day++;
      }
      if (isFirm) {
        take(m, start, now);
        take(m, day, rest - now); // the rest is promised to it for the day when it comes
      }
      return { m, q, confirmed: minus(q, rest - now), day: day < DAYS ? day : null };
    });
  }
  const firstReleased = open
    .filter(({ ops, closedAt }) => ops && !(closedAt <= time)) // closing early deletes the reservation
    .sort((a, b) => a.placed - b.placed || a.release - b.release || a.id - b.id);
  return new Map([
    ...firstReleased.map((order) => [order.id, check(order, true)]),
    ...proposals.map((order) => [order.id, check(order, false)]),
  ]);
}

/** What is missing of a component, 0 if all of it is confirmed. */
export const shortOf = ({ q, confirmed }) => (q - confirmed > 1e-3 ? minus(q, confirmed) : 0);
