// The cost of a run with a dock on the screens: the sheet in the Schedule view and a part of the order dialog.
import { UNITS } from "../engine/catalog.js";
import { formatNumber, sum } from "../engine/util.js";
import {
  billOf,
  billText,
  cents,
  extras,
  furthestAbove,
  isWhole,
  listed,
  moneyChange,
  orderBill,
} from "./bill.js";
import { button } from "./dom.js";
import { money, percent, euroGap, signedMoney } from "./format.js";
import { note, pane, sheet, statRow, table, tableRow } from "./parts.js";
import { state } from "./state.js";

const SHOWN = 10;

/** The baseline if it is another run that has a bill, else null. */
const otherRun = () => (state.baseRun !== state.run && state.baseRun.config.site ? state.baseRun : null);

const PIECE = { packs: "pack", btls: "bottle", L: "litre" };

const total = (name, ...amounts) =>
  tableRow(
    [name, ...amounts].map((text) => `<b>${text}</b>`),
    "",
    "total",
  );

/** With customers: what the packs that arrived were sold for, less the bill. */
function marginPart() {
  const { revenue, margin, siteCost } = state.run.kpi;
  return revenue === undefined
    ? ""
    : pane(
        statRow("Sales, packs that arrived", money(revenue)) +
          statRow("Total cost", money(siteCost)) +
          statRow("Margin", signedMoney(margin)),
      );
}

function lineTable(base) {
  const bill = billOf(state.run);
  const before = base && billOf(base);
  const last = (amount, was) =>
    base ? moneyChange(euroGap(amount, was)) : percent((100 * amount) / bill.total);
  return (
    table(
      ["Cost", "28 days", base ? "Change" : "Share"],
      [
        ...bill.lines.map(({ name, amount }, k) =>
          tableRow([name, money(amount), last(amount, before?.lines[k].amount)]),
        ),
        total("Total", money(bill.total), last(bill.total, before?.total)),
      ],
    ) +
    marginPart() +
    note(
      `Bought in the 28 days: ${money(bill.purchases)}. This is not in the total, because materials count when they are used. Amounts are rounded to whole euros.`,
    )
  );
}

function orderTable() {
  const { orders, rest, total: all } = billOf(state.run);
  const above = furthestAbove(state.run);
  return (
    `<h3>Production orders furthest above standard</h3>` +
    table(
      ["Order", "Cost", "Standard", "Above"],
      above
        .slice(0, SHOWN)
        .map((order) =>
          tableRow([
            button("order:" + order.no, order.no, "link"),
            money(order.total),
            money(order.standard),
            moneyChange(euroGap(order.total, order.standard)),
          ]),
        ),
      "No order cost more than its standard.",
    ) +
    pane(
      statRow(`All ${orders.length} production orders`, money(sum(orders, (order) => order.total))) +
        statRow("Not on an order", money(rest)) +
        statRow("Total", money(all)),
    ) +
    note(
      (above.length > SHOWN
        ? `The first ${SHOWN} of ${above.length} are shown. Export orders has them all. `
        : "") +
        "Not on an order: waiting time, dock, trucks, power connection, stock and late packs. An order for packs does not hold the cost of its bottles, because they have their own order.",
    ) +
    button("ordercsv", "Export orders", "link")
  );
}

/** For the Schedule view, after the dock. */
export function costSheet() {
  if (!state.config.site) {
    return "";
  }
  const base = otherRun();
  return (
    '<div id="costs">' +
    sheet(
      "What the 28 days cost",
      `<p class="lead">${billText(state.run, base)}</p>` +
        `<div class="siteparts"><section><h3>By kind</h3>${lineTable(base)}</section><section>${orderTable()}</section></div>`,
      button("costcsv", "Export costs", "secondary"),
    ) +
    "</div>"
  );
}

/** For the order dialog: what a production order costs by the end of the plan, against its standard. */
export function costPane(order) {
  const bill = state.config.site && order.ops && orderBill(state.run, order.id);
  if (!bill) {
    return "";
  }
  const { materials, people, energy, made, q, unit, standard, dearer } = bill;
  const pieces = (n) => formatNumber(n) + " " + UNITS[order.m];
  const above = euroGap(bill.total, standard);
  const { more, free } = extras(state.run, order.id);
  const why = [
    isWhole(bill) ? "" : `Only ${pieces(made)} of ${pieces(q)} are made by the end of D28.`,
    more.length ? `Not in the standard: ${listed(more)}.` : "",
    dearer >= 0.5 ? `${money(dearer)} of it is for materials from a dearer supplier.` : "",
    free ? "Some of its materials came with a stock transfer and have no price." : "",
  ];
  return (
    pane(
      `<h3>${order.finishAt <= state.time ? "Cost" : "Expected cost"}` +
        (!isWhole(bill)
          ? ""
          : above
            ? ` · ${money(Math.abs(above))} ${above > 0 ? "above" : "below"} standard`
            : " · as the standard") +
        "</h3>" +
        statRow("Materials", money(materials)) +
        statRow("People", money(people)) +
        statRow("Energy", money(energy)) +
        statRow("Total", money(bill.total)) +
        (unit == null ? "" : statRow("Per " + PIECE[UNITS[order.m]], cents(unit))) +
        statRow("Standard for " + pieces(q), money(standard)),
    ) + note(why.filter(Boolean).join(" ") || (above ? "" : "It cost what the recipe and the routing say."))
  );
}
