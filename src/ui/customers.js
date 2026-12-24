// Who buys, with "Who comes first": what each customer pays, got and charged.
import { CUSTOMER_NAMES, MATERIALS } from "../engine/catalog.js";
import { customerBill } from "../engine/costs.js";
import { formatNumber, sum } from "../engine/util.js";
import { button } from "./dom.js";
import { money, percent, signedMoney } from "./format.js";
import { sheet, table, tableRow } from "./parts.js";
import { state } from "./state.js";

/** The customer of an order. One without belongs to the first. */
export const customerName = ({ c = 0 }) => CUSTOMER_NAMES[c];

const TURNS = ["First", "Second", "Third"];
const euros = (value) => "€" + (Number.isInteger(value) ? value : value.toFixed(2));

/** "Supermarket, then Cafés and Wholesaler", or null if all have the same turn. */
export function turnText({ rank }) {
  const turns = [1, 2, 3]
    .map((turn) => CUSTOMER_NAMES.filter((_, c) => rank[c] === turn).join(" and "))
    .filter(Boolean);
  return turns.length > 1 ? turns.join(", then ") : null;
}

/** For the Schedule view: the result of each customer over the 28 days, next to what it pays. */
export function customerSheet() {
  const { customers, site } = state.config;
  if (!customers) {
    return "";
  }
  const { run, baseRun } = state;
  const bills = customerBill(run);
  const before = baseRun !== run && baseRun.config.customers ? customerBill(baseRun) : null;
  const change = (c, key, write) => {
    const by = before ? Math.round(bills[c][key]) - Math.round(before[c][key]) : 0;
    return by ? `<br><small>${by > 0 ? "+" : "-"}${write(Math.abs(by))}</small>` : "";
  };
  const total = (key) => sum(bills, (bill) => bill[key]);
  const turns = turnText(site);
  const { revenue, siteCost, margin } = run.kpi;
  return `<div id="customers">${sheet(
    "Who gets the packs",
    `<p class="lead">${turns ? `Packs go to ${turns}.` : "All customers have the same turn: the oldest due day gets packs first."} Sales ${money(revenue)} less total cost ${money(siteCost)} leaves a margin of <b>${signedMoney(margin)}</b>.</p>` +
      table(
        ["Customer", "Turn", "Late", "Fees", "On time", "Ordered", "Sales", "Price", "Fee per late pack"],
        [
          ...bills.map(({ c, packs, late, revenue: sales, fees }) => {
            const { price, late: fee, missing } = customers[c];
            return tableRow([
              `<b>${CUSTOMER_NAMES[c]}</b>`,
              turns ? TURNS[site.rank[c] - 1] : "Same",
              formatNumber(late) + change(c, "late", formatNumber),
              money(fees) + change(c, "fees", money),
              packs ? percent((100 * (packs - late)) / packs) : "—",
              formatNumber(packs),
              money(sales) + change(c, "revenue", money),
              Object.entries(price)
                .map(([m, amount]) => `${euros(amount)} <small>${MATERIALS[m].flavour.toLowerCase()}</small>`)
                .join("<br>"),
              `${euros(fee)} <small>a day</small><br>${euros(missing)} <small>if missing</small>`,
            ]);
          }),
          tableRow(
            [
              "All",
              "",
              formatNumber(run.kpi.late),
              money(total("fees")),
              percent(run.kpi.service),
              formatNumber(total("packs")),
              money(revenue),
              "",
              "",
            ].map((text) => `<b>${text}</b>`),
            "",
            "total",
          ),
        ],
      ) +
      '<div class="helper">' +
      (before ? "Small figures: the change against the baseline. " : "") +
      "The fees are part of the total cost. Sales count the packs that arrived by the end of D28. This is one future: Compare plays 20." +
      "</div>",
    button("wikiShow:turn", "Change who goes first", "secondary"),
  )}</div>`;
}
