// How far an order is at a moment, and whether it is late.
import { dayCode, sum } from "../engine/util.js";
import { MATERIAL_NAMES } from "../engine/catalog.js";
import { DAY } from "./format.js";

/** What SAP calls an order at a moment: what MRP proposed, or once it is released or placed, a firm order. */
export function elementName({ ops, kind, placed }, time) {
  if (placed == null || placed > time) {
    return kind;
  }
  return ops ? "Process order" : kind === "Purchase req." ? "Purchase order" : kind;
}

/** What an order has brought into stock, or into its test, up to a moment. */
export function madeSoFar(order, run, time) {
  const mine = run.des.series[order.m].filter(({ lot, t }) => lot === order.id && t <= time);
  // A batch enters quarantine first and is booked again when it is released: count it once.
  return (
    sum(mine, ({ quarantined }) => Math.max(0, quarantined ?? 0)) || sum(mine, ({ q }) => Math.max(0, q))
  );
}

/** The day an order is or will be complete in this run, null if not within the 28 days. */
const endDay = (order) => order.finish ?? (order.ops ? null : order.arrival);

export const daysText = (days) => days + (days === 1 ? " day" : " days");

/**
 * "Arrives 2 days late: due D03, expected D05." or "" for an order that is not late. With `hidden` nothing
 * is told that nobody can know at `time`: only the day the supplier promised, and what is late by now.
 */
export function lateText(order, time, hidden = false) {
  if (order.planning) {
    return ""; // nothing is ever made for it, so it cannot be late
  }
  if (hidden && !(order.finishAt <= time) && order.dropped == null && !order.invalid) {
    const today = Math.floor(time / DAY);
    if (today > order.d) {
      return `${daysText(today - order.d)} late: due ${dayCode(order.d)}, not ${order.ops ? "finished" : "arrived"} yet.`;
    }
    return !order.ops && order.arrival > order.d
      ? `Arrives ${daysText(order.arrival - order.d)} late: due ${dayCode(order.d)}, expected ${dayCode(order.arrival)}.`
      : "";
  }
  const end = endDay(order);
  if (order.dropped != null || order.invalid || (end != null && end <= order.d)) {
    return "";
  }
  const done = order.finishAt != null && order.finishAt <= time;
  const verb = order.ops ? (done ? "Finished" : "Finishes") : done ? "Arrived" : "Arrives";
  let text =
    end == null
      ? `Due ${dayCode(order.d)}, but not finished by day 28.`
      : `${verb} ${daysText(end - order.d)} late: due ${dayCode(order.d)}, ${done ? "done" : "expected"} ${dayCode(end)}.`;
  const uses = new Set((order.feeds ?? []).map(({ id }) => id)).size;
  if (order.ops && order.shortage) {
    const past = order.shortage.d <= Math.floor(time / DAY);
    text += ` ${past ? "Waited" : "Will wait"} for ${MATERIAL_NAMES[order.shortage.m]}.`;
  } else if (!order.ops && uses) {
    text += ` Goes into ${uses === 1 ? "1 order" : uses + " orders"}.`;
  }
  return text;
}
