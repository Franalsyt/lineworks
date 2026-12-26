// What waits for the player to post it: goods issues of released process orders, and output that is made but
// not confirmed. Read from the events of a finished run, so it says what the plant would do with a posting.
import { openIssues, quantityAt, rulesAt } from "./prepare.js";
import { minus, round6 } from "./util.js";

/** What has moved for the orders up to `time`. */
function bookedSoFar(events, time) {
  const taken = new Map(); // order id and material → what left stock for the order
  const output = new Map(); // order id → made and not confirmed
  const rejected = new Map(); // order id → rejected pieces
  const closed = new Set(); // order ids that take nothing more
  const add = (map, key, qty) => map.set(key, (map.get(key) ?? 0) + qty);
  for (const event of events) {
    const { t, m, q, why, lot, order } = event;
    if (t > time) {
      break;
    }
    if (why === "Component issue") {
      add(taken, lot + "|" + m, -q);
    } else if (why === "Returned from order") {
      add(taken, order + "|" + m, -q);
    } else if (why === "Output") {
      add(output, lot, event.output);
    } else if (why === "Confirmed") {
      add(output, lot, -event.confirmed);
    } else if (why === "Rejected at inspection") {
      add(rejected, lot, event.rejected);
    } else if (why === "Issues complete") {
      closed.add(lot);
    }
  }
  return { taken, output, rejected, closed };
}

/** What the player does by hand at `time`, as set in the planning data then in force. */
export const byHandAt = (run, time) => run.planningData().findLast(({ t }) => t <= time).config.manual ?? {};

/** True if a line that lacks `q` of a material at `t` only waits for its goods issue to be posted. */
export const awaitsIssue = (run, m, t, q = 1e-3) =>
  !!byHandAt(run, t).issue && run.des.stockAt(m, t) >= q - 1e-6;

/**
 * The postings that are open at `time`: { issues, confirms }.
 * issues: [{ order, items: [{ m, q, stock }] }], released orders that still have components to get: q is what
 *   they need of one, stock what is there to give. Only with goods issue by hand.
 * confirms: [{ order, q }], orders with output that waits for its confirmation.
 */
export function postingsAt(run, time) {
  const { issue } = byHandAt(run, time);
  const { taken, output, rejected, closed } = bookedSoFar(run.des.events, time);
  const rules = rulesAt(run, time);
  const open = run.orders.filter(
    ({ ops, placed, finishAt, dropped }) =>
      // null is "never": it must not count as a time.
      ops && placed != null && placed <= time && !(finishAt != null && finishAt <= time) && dropped == null,
  );
  const issues = issue
    ? open
        .filter(({ id }) => !closed.has(id))
        .map((order) => {
          const own = (m) => taken.get(order.id + "|" + m) ?? 0;
          const wanted = openIssues(order, quantityAt(order, time), own, rejected.get(order.id) ?? 0, rules);
          const items = wanted.map(({ m, q }) => ({ m, q, stock: Math.max(0, run.des.stockAt(m, time)) }));
          return { order, items };
        })
        .filter(({ items }) => items.length)
    : [];
  const confirms = open
    .map((order) => ({ order, q: round6(output.get(order.id) ?? 0) }))
    .filter(({ q }) => minus(q, 0) > 1e-4);
  return { issues, confirms };
}
