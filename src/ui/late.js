// Why a customer order is late: which job was to fill it, and what held up that job's line.
import { LINE_NAMES, MATERIALS, MATERIAL_NAMES } from "../engine/catalog.js";
import { dayCode, sum } from "../engine/util.js";
import { DAY, oneDecimal } from "./format.js";

/** The order that covers the last part of a sale, null if there is none. */
export function makerOf(sale, run) {
  const makers = run.orders.filter(
    (order) =>
      order.m === sale.m && order.dropped == null && order.covers?.some((piece) => piece.id === sale.id),
  );
  const end = (order) => order.finishAt ?? Infinity;
  return makers.reduce((last, order) => (!last || end(order) >= end(last) ? order : last), null);
}

const LOST = {
  Blocked: (name, hours, m) =>
    `${name} blocked ${hours} h, ${MATERIALS[m].finished ? "warehouse" : MATERIALS[m].store.toLowerCase()} full`,
  Starved: (name, hours, m) => `${name} waited ${hours} h for ${MATERIAL_NAMES[m]}`,
  Cleaning: (name, hours) => `Cleaning for ${name.toLowerCase()}, ${hours} h`,
  "No crew": (name, hours) => `No crew for ${name.toLowerCase()}, ${hours} h`,
  "No cleaner": (name, hours) => `No cleaning unit for ${name.toLowerCase()}, ${hours} h`,
};

/** What took the most time on the last line of `order`, from its release to the departure of the truck. */
export function lateReason(sale, order, run) {
  if (!order) {
    return "No order covers it";
  }
  if (order.placed == null) {
    return order.ops ? "Its order is not released" : "Its purchase is not placed";
  }
  if (!order.ops) {
    return "The delivery arrives on " + dayCode(order.arrival);
  }
  const { line } = order.ops.at(-1);
  const from = Math.max(0, order.release ?? 0) * DAY;
  const to = sale.d * DAY + 17 * 3600;
  const lost = run.des.periods[line].filter(
    (period) => LOST[period.state] && period.b > from && period.a < to,
  );
  const hours = (list) => sum(list, ({ a, b }) => Math.min(b, to) - Math.max(a, from)) / 3600;
  const largest = (key, list) =>
    [...new Set(list.map((period) => period[key]))]
      .map((value) => list.filter((period) => period[key] === value))
      .sort((a, b) => hours(b) - hours(a))[0] ?? [];
  const main = largest("state", lost);
  if (hours(main) < 2) {
    return LINE_NAMES[line] + " was busy with other orders";
  }
  return LOST[main[0].state](LINE_NAMES[line], oneDecimal(hours(main)), largest("m", main)[0].m);
}
