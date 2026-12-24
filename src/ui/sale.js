// A customer order with a dock: how many of its packs are taken, on the dock, on the road and arrived.
import { MATERIAL_NAMES } from "../engine/catalog.js";
import { dayCode, formatNumber, openQty } from "../engine/util.js";
import { dialogActions, openDialog } from "./dialogs.js";
import { customerTruckAt, saleAt } from "./dock.js";
import { customerName } from "./customers.js";
import { button } from "./dom.js";
import { DAY, shortTime } from "./format.js";
import { lateReason, makerOf } from "./late.js";
import { note, pane, statRow } from "./parts.js";
import { state } from "./state.js";

/** The number of a customer order. With a dock it opens the order, else it is plain text. */
export const saleLink = (id) =>
  state.config.site && state.run.sales.some((sale) => sale.id === id) ? button("sale:" + id, id, "link") : id;

/** How the order ends, in one sentence. */
function ending(sale) {
  const { late, finished, q } = sale;
  const packs = (n) => formatNumber(n) + (n === 1 ? " pack" : " packs");
  if (!(late > 1e-6)) {
    return finished == null ? "" : `All ${packs(q)} arrive on time, the last ones on ${dayCode(finished)}.`;
  }
  const end =
    finished == null
      ? `${packs(openQty(sale, true))} are still missing at the end of D28.`
      : `The last ones arrive on ${dayCode(finished)}.`;
  return `<b class="bad">${packs(late)} of ${formatNumber(q)} late.</b> ${end}`;
}

const tripRow = ({ no, q, t, arrive }, d) => {
  const isLate = arrive >= (d + 1) * DAY;
  const when = arrive <= state.time ? "arrived " : "on the road, arrives ";
  return statRow(
    `${no}<small>Left ${shortTime(t)}, ${when}${isLate ? `<span class="bad">${shortTime(arrive)}</span>` : shortTime(arrive)}</small>`,
    formatNumber(q) + " packs",
  );
};

/** `ids`: one customer order, or several, such as those on one pallet. The first one is shown. */
export function saleDialog(ids, chosen = ids[0]) {
  const { run, time } = state;
  const sale = run.sales.find(({ id }) => id === chosen);
  if (!sale) {
    return;
  }
  const { toTake, dock, road, arrived, trips } = saleAt(run, sale, time);
  const maker = makerOf(sale, run);
  const row = (name, q) => statRow(name, formatNumber(q));
  openDialog(
    `${chosen} · Customer order`,
    (ids.length > 1
      ? '<div class="segments">' +
        ids.map((id) => button(`sale:${ids.join(",")}:${id}`, id, id === chosen ? "selected" : "")).join("") +
        "</div>"
      : "") +
      `<p>${MATERIAL_NAMES[sale.m]} · ${formatNumber(sale.q)} packs · due ${dayCode(sale.d)}${state.config.customers ? " · for " + customerName(sale) : ""}</p>` +
      `<p>${ending(sale)}</p>` +
      pane(
        `<h3>Packs at ${shortTime(time)}</h3>` +
          row("Not taken from the rack yet", toTake) +
          row(customerTruckAt(run, time) ? "On the dock or its truck" : "On the dock", dock) +
          row("On the road", road) +
          row("Arrived", arrived),
      ) +
      (trips.length ? pane("<h3>Trucks</h3>" + trips.map((trip) => tripRow(trip, sale.d)).join("")) : "") +
      (sale.late > 1e-6 ? pane(statRow("Main reason", lateReason(sale, maker, run))) : "") +
      note("On time means that the packs arrive by the end of the due day.") +
      dialogActions(maker ? button("order:" + maker.no, "Made by " + maker.no, "link") : ""),
    "sale",
  );
}
