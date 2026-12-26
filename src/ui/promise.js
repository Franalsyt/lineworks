// What the availability check says, in the dialog of a customer order and in the stock ledger.
import { dayCode, formatNumber, isToOrder } from "../engine/util.js";
import { availability, firstDay } from "./atp.js";
import { button } from "./dom.js";
import { DAY_LABELS } from "./format.js";
import { note, pane, statRow, table, tableRow } from "./parts.js";

/** Customer orders in the draft that no run knows yet. They have a claim on the packs too. */
const unplanned = (run, draft, m, skip) =>
  draft.orders.filter(
    (line, k) =>
      k !== skip && line.type === 0 && line.m === m && !run.sales.some((sale) => sale.id === line.id),
  );

const TO_ORDER = "Made to order: nothing is promised from stock. Each order gets its own planned order.";

/** For the dialog of a customer order: how much can be promised for its day, and when all of it. */
export function checkText({ run, time, draft, editing }) {
  const { m, d, q, id, index } = editing;
  if (isToOrder(draft.mats[m])) {
    return "<h3>Availability check</h3>" + note(TO_ORDER);
  }
  const check = availability(run, m, time, { without: id, extra: unplanned(run, draft, m, index) });
  const wanted = Math.max(check.today, d);
  const first = firstDay(check, wanted, q);
  let answer = `All ${formatNumber(q)} by ${dayCode(wanted)}`;
  if (first !== wanted) {
    const can = Math.min(q, Math.floor(check.free[wanted]));
    const when = first == null ? "not all by D28" : "all by " + dayCode(first);
    answer = `${formatNumber(can)} by ${dayCode(wanted)}, ${when}`;
  }
  const later =
    first != null && first !== wanted
      ? button("promise:" + first, "Ask for " + dayCode(first) + " instead", "link")
      : "";
  return (
    "<h3>Availability check</h3>" +
    pane(statRow("Can be promised", answer) + later) +
    note(
      "Stock, safety stock included, and planned production, less the orders already taken. It counts packs in the plant: the truck and the drive come on top. It does not reserve anything.",
    )
  );
}

/** For the stock ledger of a finished product: the same day by day, from the day on the clock. */
export function promiseTable(run, draft, m, time) {
  if (isToOrder(draft.mats[m])) {
    return note(TO_ORDER);
  }
  const check = availability(run, m, time, { extra: unplanned(run, draft, m, -1) });
  return (
    note(
      `Stock now: ${formatNumber(check.stock)} packs. A day's figure is what a new order for that day can get.`,
    ) +
    table(
      ["Day", "Coming in", "Promised to customers", "Free to promise"],
      DAY_LABELS.flatMap((label, d) =>
        d < check.today
          ? []
          : [
              tableRow([
                label,
                formatNumber(check.coming[d]),
                formatNumber(check.taken[d]),
                formatNumber(Math.floor(check.free[d])),
              ]),
            ],
      ),
    )
  );
}
