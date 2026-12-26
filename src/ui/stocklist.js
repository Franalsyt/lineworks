// The stock/requirements list on the screen (MD04), and the overview of all materials that leads to it (MD07).
import { MATERIAL_NAMES } from "../engine/catalog.js";
import { ELEMENTS, MESSAGES, PLANNING, stockList } from "../engine/stocklist.js";
import { dayCode, formatNumber, isToOrder, salesAt, sum } from "../engine/util.js";
import { documentLink, documentsNow } from "./docs.js";
import { saleAt } from "./dock.js";
import { button, chip } from "./dom.js";
import { amountTable, sheet, tableRow, under } from "./parts.js";
import { saleLink } from "./sale.js";
import { state } from "./state.js";
import { stockByLocation } from "./stock.js";

const short = (q) => formatNumber(Math.round(q * 10) / 10);

let kept = null; // { docs, picked, lists }: the lists at the clock, each made once
function listOf(m) {
  const { run, time } = state;
  const docs = documentsNow();
  if (kept?.docs !== docs) {
    const sales = run.config.site ? salesAt(run, time) : [];
    kept = { docs, picked: new Map(sales.map((sale) => [sale.id, saleAt(run, sale, time).dock])), lists: [] };
  }
  const { picked, lists } = kept;
  const stock = () => sum(stockByLocation(run, m, time), ({ unrestricted }) => unrestricted);
  return (lists[m] ??= stockList(run, m, time, { docs, picked, stock: stock() }));
}

const messageText = ({ message, to }) =>
  message + " " + MESSAGES[message] + (to == null ? "" : " " + dayCode(to));

function elementRow({ d, type, q, left, doc, order, ref, message, to }) {
  const isFirmed = order?.fixed && (type === "planned" || type === "request");
  const details = [
    order ? button("order:" + order.no, order.no, "link") : ref,
    message && `<span class="lacks">${messageText({ message, to })}</span>`,
  ];
  const number = doc ? documentLink(doc) + (isFirmed ? " * " : " ") : "";
  return tableRow([
    dayCode(d),
    under(ELEMENTS[type].short + " " + number, details.filter(Boolean).join(" <br>")),
    (q > 0 ? "+" : "") + short(q),
    left < -1e-3 ? `<b class="bad">${short(left)}</b>` : short(left),
  ]);
}

const mark = (day, text) => `<tr class="mark"><td>${dayCode(day)}</td><td colspan="3">${text}</td></tr>`;

/** Every open need and supply of a material at the clock, and what is left after each. */
export function stockListTable(m) {
  const { rows, fence, lead } = listOf(m);
  const marks = [
    [fence, "End of the planning time fence: up to here a replan changes nothing."],
    [lead, "End of the replenishment lead time: what you order now comes on this day at the earliest."],
  ].filter(([day]) => day != null && day < 28);
  const toOrder = isToOrder(state.run.config.mats[m]);
  const lines = rows.flatMap((row, k) => {
    const isFirst = toOrder && (!k || rows[k - 1].sale !== row.sale);
    const heading =
      row.sale === PLANNING
        ? "Planning segment: the forecast that orders the parts"
        : row.sale
          ? `Customer order ${saleLink(row.sale)}: its own stock`
          : "Stock of no customer order";
    return [
      ...(isFirst
        ? [{ day: -1, html: `<tr class="mark"><td></td><td colspan="3">${heading}</td></tr>` }]
        : []),
      // A customer order that has nothing in stock needs no row to say so.
      ...(row.sale && row.type === "stock" && !row.q
        ? []
        : [{ day: row.type === "stock" ? -1 : row.d, html: elementRow(row) }]),
    ];
  });
  for (const [day, text] of marks) {
    const at = lines.findIndex((line) => line.day >= day);
    lines.splice(at < 0 ? lines.length : at, 0, { day, html: mark(day, text) });
  }
  return (
    amountTable(
      ["Date", "MRP element", "Quantity", "Available"],
      lines.map(({ html }) => html),
      "",
      "entries elements",
    ) +
    '<div class="helper">Receipts and needs that are open at the clock. Available is what is left after each one, without the safety stock.' +
    (rows.some(({ order, type }) => order?.fixed && type === "planned") ? " * Firmed." : "") +
    "</div>"
  );
}

/** How a material stands: short in spite of the whole plan, with messages to look at, or fine. */
function lightOf({ rows, lasts }) {
  const count = rows.filter(({ message }) => message).length;
  return lasts.all != null
    ? ["Short", "bad"]
    : count
      ? [count + (count > 1 ? " messages" : " message"), "warn"]
      : ["Fine", "ok"];
}

/** All materials at the clock with the first day on which each runs short. */
export function materialsSheet() {
  const lists = state.config.mats.map((_, m) => listOf(m));
  const day = (d) => (d == null ? "—" : dayCode(d));
  return `<div id="materials">${sheet(
    "All materials",
    amountTable(
      ["Material", "Stock", "+ Firm", "+ Proposals", "Check"],
      lists.map((list, m) =>
        tableRow(
          [
            button("ledger:" + m, MATERIAL_NAMES[m], "link"),
            day(list.lasts.stock),
            day(list.lasts.firm),
            day(list.lasts.all),
            chip(...lightOf(list)),
          ],
          "ledger:" + m,
          m === state.material ? "active" : "",
        ),
      ),
    ) +
      '<div class="helper">The first day on which a need stays open: with the stock alone, with firm orders too, and with the whole plan.</div>',
  )}</div>`;
}
