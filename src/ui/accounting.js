// The books on the screen, at the clock: the accounts, the value of the stock, and what orders and cost centers
// cost. Every figure adds up journal entries, so each account leads to its entries, and an entry to its document.
import {
  ACCOUNTS,
  accountBalances,
  centerCosts,
  isResult,
  orderCosts,
  priceControl,
  stockValues,
} from "../engine/accounting.js";
import { MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { centerText } from "../engine/organisation.js";
import { euros, formatNumber, sum, unitPrice } from "../engine/util.js";
import { dialogActions, openDialog } from "./dialogs.js";
import { documentLink, documentsNow, isComplete, lineObject } from "./docs.js";
import { button } from "./dom.js";
import { shortTime } from "./format.js";
import { amountTable, note, pane, segments, sheet, statRow, tableRow, totalRow } from "./parts.js";
import { state } from "./state.js";

const SHOWN = 10;
const LINES_SHOWN = 25;
const CENT = 0.005;

const under = (text, small) => `${text}<small>${small}</small>`;

function accounts(docs) {
  const list = accountBalances(docs);
  const side = (sign) => sum(list, ({ balance }) => Math.max(0, sign * balance));
  const result = -sum(list, ({ account, balance }) => (isResult(account) ? balance : 0));
  const row = ({ account, balance }) =>
    tableRow([
      under(button("account:" + account, ACCOUNTS[account].name, "link"), account),
      balance > -CENT ? euros(balance) : "",
      balance > -CENT ? "" : euros(-balance),
    ]);
  const isSold = list.some(({ account }) => account === 400000);
  return (
    amountTable(
      ["Account", "Debit", "Credit"],
      [...list.map(row), totalRow("Total", euros(side(1)), euros(side(-1)))],
    ) +
    pane(statRow(result < 0 ? "Loss up to now" : "Profit up to now", euros(Math.abs(result)))) +
    note(
      "Debits and credits always add up to the same. Accounts up to 220000 are the balance sheet, those from 400000 on profit and loss. " +
        (isSold || state.config.customers
          ? ""
          : "This game has no selling prices, so there is no revenue. ") +
        "The numbers are made up: every company has its own.",
    )
  );
}

function stock(docs) {
  const list = stockValues(docs);
  return (
    amountTable(
      ["Material", "Price", "Quantity", "Value"],
      [
        ...list.map(({ m, q, value, price }) =>
          tableRow([
            MATERIAL_NAMES[m],
            priceControl(m) + " · " + unitPrice(price),
            formatNumber(Math.round(q * 10) / 10) + " " + UNITS[m],
            euros(value),
          ]),
        ),
        totalRow("Total", "", "", euros(sum(list, ({ value }) => value))),
      ],
    ) +
    note(
      "S is a standard price: fixed for the month, from the cost estimate of day 1. V is a moving average price: each purchase at another price changes it. Stock in quality and on the dock is included.",
    )
  );
}

function orders(docs) {
  const documents = new Map(docs.filter(({ type }) => type === "mo").map((doc) => [doc.order, doc]));
  const list = orderCosts(docs).map((own) => {
    const doc = documents.get(own.order);
    const charged = own.materials + own.activities;
    return { ...own, doc, charged, isOpen: !isComplete(doc) };
  });
  const [done, open] = [false, true].map((isOpen) => list.filter((own) => own.isOpen === isOpen));
  const inWork = sum(open, ({ charged, credit }) => charged - credit);
  const row = ({ doc, charged, credit, settled, isOpen }) =>
    tableRow([
      under(documentLink(doc), doc.ref),
      euros(charged),
      euros(credit),
      isOpen ? under(euros(charged - credit), "in work") : euros(settled),
    ]);
  const largest = done.toSorted((a, b) => Math.abs(b.settled) - Math.abs(a.settled));
  const shown = [...largest.slice(0, SHOWN), ...open.slice(0, SHOWN)];
  const isPaid = !!state.config.site;
  return (
    amountTable(["Order", "Charged", "Credited", "Difference"], shown.map(row), "No order has begun yet.") +
    pane(
      statRow(`Settled, ${done.length} orders`, euros(sum(done, ({ settled }) => settled))) +
        statRow(`Work in process, ${open.length} orders`, euros(inWork)),
    ) +
    note(
      `An order is charged with its materials${isPaid ? " and with the hours of its line" : ""}. What it delivers is credited at the standard price. Once it is complete, order settlement moves the difference to the account Price differences: here at once, in SAP at the end of the month. ` +
        (isPaid
          ? "The largest differences come first. " +
            (state.config.cleaning
              ? "Cleaning between flavours is not in the standard price, so it ends up here. "
              : "") +
            "The bill in the Schedule view shows an order for packs without its bottles; here they are in it."
          : "Without a dock nobody is paid, so an order that follows its recipe has no difference."),
    )
  );
}

function centers(docs) {
  const list = centerCosts(docs);
  return (
    amountTable(
      ["Cost center", "Costs", "Charged", "Left"],
      list.map(({ center, costs, charged }) =>
        tableRow([centerText(center), euros(costs), euros(charged), euros(costs - charged)]),
      ),
    ) +
    note(
      state.config.site
        ? "Charged is what orders paid for the hours of a line. People who are paid but have no work stay on plant overhead. The costs of a day are booked in its evening, the work at once, so today a line can be below zero."
        : "Only what is taken for other uses lands here. Wages, power and trucks have a price in the scenarios with a dock.",
    )
  );
}

/** name, table and transaction of SAP, and what draws it. */
const REPORTS = [
  ["Accounts", "ACDOCA", "FAGLB03", accounts],
  ["Stock value", "MBEW", "MB52", stock],
  ["Orders", "ACDOCA", "KKBC_ORD", orders],
  ["Cost centers", "ACDOCA", "KSB1", centers],
];

/** For the Data flow view. */
export function accountingSheet() {
  const [, source, code, draw] = REPORTS[state.books];
  return sheet(
    "Accounting",
    segments(
      "books",
      REPORTS.map(([name]) => name),
      state.books,
    ) +
      note(
        `Table ${source}, shown in SAP with transaction ${code}. Every goods movement that changes a value posts a journal entry.`,
      ) +
      draw(documentsNow()),
    button("journalcsv", "Export", "secondary"),
  );
}

/** The entries of one account, the newest first. */
export function accountDialog(account) {
  const docs = documentsNow();
  const number = Number(account);
  const lines = docs
    .flatMap((doc) =>
      doc.type === "fi"
        ? doc.lines.filter((line) => line.account === number).map((line) => ({ doc, line }))
        : [],
    )
    .reverse();
  const balance = sum(lines, ({ line }) => line.amount);
  const side = Math.abs(balance) < CENT ? "" : balance < 0 ? " credit" : " debit";
  const { name, key } = ACCOUNTS[account];
  openDialog(
    account + " " + name,
    pane(
      statRow("Balance", euros(Math.abs(balance)) + side) +
        statRow("Entries", formatNumber(lines.length)) +
        (key ? statRow("Transaction key", key) : ""),
    ) +
      amountTable(
        ["Entry", "For", "Debit", "Credit"],
        lines
          .slice(0, LINES_SHOWN)
          .map(({ doc, line }) =>
            tableRow([
              under(documentLink(doc), shortTime(doc.t)),
              under(doc.status, lineObject(line)),
              line.amount > 0 ? euros(line.amount) : "",
              line.amount > 0 ? "" : euros(-line.amount),
            ]),
          ),
        "Nothing is posted here yet.",
        "entries",
      ) +
      (lines.length > LINES_SHOWN ? note(`The newest ${LINES_SHOWN} of ${lines.length} are shown.`) : "") +
      (key ? note("SAP finds this account by itself, from the movement type and the valuation class.") : "") +
      dialogActions(""),
  );
}
