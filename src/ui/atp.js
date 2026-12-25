// Availability check: how many packs can still be promised to a customer, and from which day.
import { orderStatus } from "../engine/prepare.js";
import { minus, round6, salesAt, sum, times } from "../engine/util.js";
import { saleAt } from "./dock.js";
import { DAY } from "./format.js";

/** The packs of a sale that are still to be taken from the rack at `time`. */
function toTake(run, sale, time) {
  if (run.config.site) {
    return saleAt(run, sale, time).toTake;
  }
  const shipped = sum(run.des.trucks, ({ kind, t, items }) =>
    kind === "Outbound" && t <= time ? sum(items, (item) => (item.sale === sale.id ? item.q : 0)) : 0,
  );
  return minus(sale.q, shipped);
}

/** What has come in of an order by `time`. */
const received = (run, order, time) =>
  sum(run.des.events, ({ lot, m, q, t, why }) =>
    lot === order.id && m === order.m && q > 0 && t <= time && why !== "Returned" ? q : 0,
  );

/**
 * The check for product `m` as the plant stands at `time`: stock in the rack, plus what orders will bring,
 * less the customer orders already taken. Proposals count too: they are the plan.
 * `without`: a customer order to leave out, the one being checked.
 * `extra`: orders that are entered but not planned yet.
 *
 * Returns { today, stock, coming, taken, free }, the last three per day. free[d] is what can be promised for
 * day d without taking packs from an order that is due then or later.
 */
export function availability(run, m, time, { without, extra = [] } = {}) {
  const today = Math.floor(time / DAY);
  const day = (d) => Math.min(27, Math.max(today, d));
  const coming = times(28);
  for (const order of run.orders) {
    const status = order.m === m && orderStatus(order, time);
    if (status && status !== "Invalid" && status !== "Received" && order.d < 28) {
      coming[day(order.d)] += Math.max(0, order.q - received(run, order, time));
    }
  }
  const taken = times(28);
  for (const sale of salesAt(run, time)) {
    if (sale.m === m && sale.id !== without) {
      taken[day(sale.d)] += toTake(run, sale, time);
    }
  }
  for (const sale of extra) {
    taken[day(sale.d)] += sale.q;
  }
  const stock = run.des.stockAt(m, time);
  let balance = stock;
  const balances = times(28, (d) => (d < today ? 0 : (balance = round6(balance + coming[d] - taken[d]))));
  const free = times(28);
  for (let d = 27, least = Infinity; d >= today; d--) {
    least = Math.min(least, balances[d]);
    free[d] = Math.max(0, least);
  }
  return { today, stock, coming: coming.map(round6), taken: taken.map(round6), free };
}

/** The first day from `wanted` on by which all `q` packs can be promised, null if there is none. */
export function firstDay({ today, free }, wanted, q) {
  for (let d = Math.max(today, wanted); d < 28; d++) {
    if (free[d] >= q - 1e-6) {
      return d;
    }
  }
  return null;
}
