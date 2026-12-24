import { MATERIALS } from "./catalog.js";
import { orderStatus } from "./prepare.js";
import { sum } from "./util.js";

const LEVELS = ["Packs", "Bottles", "Blend", "Bought"];

/**
 * All orders at `time` that work for one customer order, by step of the recipe: { name, list: [{ order,
 * status, q }] }. q: the part of the order for this customer. A customer order still to come has none.
 */
export function chainOf(sale, run, time) {
  const isKnown = sale.known === undefined || sale.known <= time;
  const list = (isKnown ? run.orders : []).flatMap((order) => {
    const status = orderStatus(order, time);
    const mine =
      status && status !== "Invalid" ? (order.covers ?? []).filter(({ id }) => id === sale.id) : [];
    return mine.length ? [{ order, status, q: sum(mine, ({ q }) => q) }] : [];
  });
  return LEVELS.map((name, level) => ({
    name,
    list: list
      .filter(({ order }) => MATERIALS[order.m].level === level)
      .sort((a, b) => a.order.d - b.order.d || a.order.m - b.order.m),
  }));
}
