// The SAP documents on the screen: a list of one kind at the clock, and one document with what led to it.
import { ACCOUNTS, ENTRY_KINDS, hoursShare, orderCosts } from "../engine/accounting.js";
import { MATERIAL_NAMES, VERSION_NAMES, versionCode } from "../engine/catalog.js";
import { DOC_TYPES, MOVEMENT_NAMES, documents } from "../engine/documents.js";
import {
  BUYER,
  COMPANY,
  PLANT,
  PURCHASING,
  SALES_AREA,
  SHIPPING_POINT,
  centerText,
  locationText,
  unitText,
} from "../engine/organisation.js";
import { dayCode, euros } from "../engine/util.js";
import { batchLink, batchOf } from "./batchrecord.js";
import { dialogActions, openDialog } from "./dialogs.js";
import { button } from "./dom.js";
import { oneDecimal, shortTime, quantity } from "./format.js";
import { amountTable, note, pane, sheet, statRow, table, tableRow, totalRow, under } from "./parts.js";
import { state } from "./state.js";

const SHOWN = 25;
let kept = null; // { run, time, list, byNo }, so that a long list is read only once

function now() {
  if (kept?.run !== state.run || kept.time !== state.time) {
    const list = documents(state.run, state.time);
    kept = { run: state.run, time: state.time, list, byNo: new Map(list.map((doc) => [doc.no, doc])) };
  }
  return kept;
}
export const documentsNow = () => now().list;

/** The units of the company that a kind of document belongs to, besides company code and plant. */
const UNITS_OF = {
  so: [["Sales area", SALES_AREA]],
  dl: [
    ["Sales area", SALES_AREA],
    ["Shipping point", SHIPPING_POINT],
  ],
  bl: [["Sales area", SALES_AREA]],
  pr: [["Purchasing group", BUYER]],
  po: [
    ["Purchasing organisation", PURCHASING],
    ["Purchasing group", BUYER],
  ],
};
UNITS_OF.st = UNITS_OF.po;

const amount = ({ q, m }) => quantity(m, Math.round(q * 10) / 10);
export const documentLink = (doc) => button("doc:" + doc.no, doc.no, "link");

/** True once an order has delivered everything, or was closed early and its last unit is done: then it is settled. */
export const isComplete = ({ isDone }) => isDone;

/** What a line of a journal entry is for: an order, a cost center or a material. */
export function lineObject({ order, center, m, q }) {
  if (order) {
    return "Order " + documentsNow().find((doc) => doc.type === "mo" && doc.order === order).no;
  }
  if (center) {
    return centerText(center);
  }
  return m == null ? "" : MATERIAL_NAMES[m] + (q == null ? "" : ", " + amount({ m, q }));
}

/** The lines of a journal entry: debit left, credit right. */
const entryTable = ({ lines }) =>
  amountTable(
    ["Account", "Debit", "Credit"],
    lines.map((line) =>
      tableRow([
        `${button("account:" + line.account, line.account + " " + ACCOUNTS[line.account].name, "link")}<small>${lineObject(line)}</small>`,
        line.amount > 0 ? euros(line.amount) : "",
        line.amount > 0 ? "" : euros(-line.amount),
      ]),
    ),
  );

/** What a process order cost up to now, and where the rest goes. */
function costPart(doc) {
  const own = orderCosts(documentsNow()).find(({ order }) => order === doc.order);
  if (!own) {
    return "";
  }
  const { materials, activities, credit } = own;
  const hours = credit * hoursShare(state.run.planningData()[0].config, doc.m);
  const cells = (name, charged, credited) => [name, ...[charged, credited, charged - credited].map(euros)];
  return (
    "<h3>Costs</h3>" +
    amountTable(
      ["Kind", "Charged", "Credited", "Difference"],
      [
        tableRow(cells("Materials", materials, credit - hours)),
        ...(hours || activities ? [tableRow(cells("Hours of the line", activities, hours))] : []),
        totalRow(...cells("Total", materials + activities, credit)),
      ],
    ) +
    note(
      (isComplete(doc)
        ? `The order is settled: the difference went to the price differences of the material, 100% to ${MATERIAL_NAMES[doc.m]}.`
        : "The order is open: the difference is work in process.") +
        " What is delivered is credited at the standard price.",
    )
  );
}

/** The batches that a document is about, [{ batch, q }]: those it moves, or the one of its order. */
function batchesOf({ type, m, order, lots }) {
  const list = lots ?? (["mo", "po", "st", "il"].includes(type) ? [{ lot: order }] : []);
  return list.map(({ lot, q }) => ({ batch: batchOf(m, lot), q })).filter(({ batch }) => batch);
}

/** For the Data flow view. */
export function documentSheet() {
  const listed = now().list.filter((doc) => !doc.gone); // what SAP would still show
  const count = (type) => listed.filter((doc) => doc.type === type).length;
  const chosen = count(state.docType) ? state.docType : "so";
  const rows = listed.filter(({ type }) => type === chosen).reverse();
  return sheet(
    "SAP documents",
    '<div class="field"><select data-doctype aria-label="Kind of document">' +
      Object.entries(DOC_TYPES)
        .filter(([type]) => count(type))
        .map(
          ([type, { name }]) =>
            `<option value="${type}"${type === chosen ? " selected" : ""}>${name} · ${count(type)}</option>`,
        )
        .join("") +
      "</select></div>" +
      note(
        `Table ${DOC_TYPES[chosen].table}, shown in SAP with transaction ${DOC_TYPES[chosen].code}. ` +
          "Each step of the plant leaves a document. Select a number to see what led to it." +
          (chosen === "pl" ? " A converted planned order is deleted, so it is not listed here." : ""),
      ) +
      table(
        chosen === "fi"
          ? ["Number", "Date", "Kind", "Text", "Amount"]
          : ["Number", "Date", "Material", "Quantity", "Location", "Status"],
        rows
          .slice(0, SHOWN)
          .map((doc) =>
            chosen === "fi"
              ? tableRow([documentLink(doc), shortTime(doc.t), doc.kind, doc.status, euros(doc.amount)])
              : tableRow([
                  documentLink(doc),
                  shortTime(doc.t),
                  MATERIAL_NAMES[doc.m],
                  amount(doc),
                  doc.sloc ? doc.sloc + (doc.toSloc ? " → " + doc.toSloc : "") : "—",
                  (doc.movement ? doc.movement + " · " : "") + doc.status,
                ]),
          ),
        "None at this moment.",
      ) +
      (rows.length > SHOWN ? note(`The newest ${SHOWN} of ${rows.length} are shown.`) : ""),
  );
}

export function documentDialog(no) {
  const { byNo } = now();
  const doc = byNo.get(no);
  if (!doc) {
    return;
  }
  const type = DOC_TYPES[doc.type];
  const step = (other) => {
    const { name } = DOC_TYPES[byNo.get(other).type];
    return button("doc:" + other, `<span>${name}</span><b>${other}</b>`);
  };
  const side = (title, list) =>
    `<h3>${title}</h3>` +
    (list.length
      ? '<div class="jumps">' + list.slice(0, 12).map(step).join("") + "</div>"
      : '<p class="small">Nothing.</p>') +
    (list.length > 12 ? note(`${list.length - 12} more.`) : "");
  const isDemand = ["so", "dl", "bl"].includes(doc.type) || doc.movement === "601";
  const isChecked = doc.items?.[0]?.confirmed != null; // what is reserved by hand is not
  const batches = batchesOf(doc);
  const forSale = state.run.orders[doc.order - 1]?.sale; // made to order: the goods are that order's stock
  openDialog(
    `${type.name} ${doc.no}`,
    pane(
      statRow("Status", doc.status) +
        statRow(doc.type === "so" ? "Came in" : "Date", shortTime(doc.t)) +
        (doc.d == null ? "" : statRow("Due", dayCode(doc.d))) +
        (doc.kind ? statRow("Kind", doc.kind + " · " + ENTRY_KINDS[doc.kind]) : "") +
        (doc.m == null ? "" : statRow("Material", MATERIAL_NAMES[doc.m])) +
        (doc.version == null
          ? ""
          : statRow("Production version", versionCode(doc.version) + " · " + VERSION_NAMES[doc.version])) +
        statRow("Company code", unitText(COMPANY)) +
        statRow("Plant", unitText(PLANT)) +
        (UNITS_OF[doc.type] ?? []).map(([name, unit]) => statRow(name, unitText(unit))).join("") +
        (doc.sloc ? statRow(doc.toSloc ? "From" : "Storage location", locationText(doc.sloc)) : "") +
        (doc.toSloc ? statRow("To", locationText(doc.toSloc)) : "") +
        (doc.center ? statRow("Cost center", centerText(doc.center)) : "") +
        (doc.q == null ? "" : statRow("Quantity", amount(doc))) +
        (doc.movement ? statRow("Movement type", doc.movement + " · " + MOVEMENT_NAMES[doc.movement]) : "") +
        (batches.length === 1 ? statRow("Batch", batchLink(batches[0].batch)) : "") +
        (forSale ? statRow("Special stock", "E · sales order " + forSale) : "") +
        (doc.scrap ? statRow("Scrap", quantity(doc.m, doc.scrap)) : "") +
        (doc.work
          ? statRow("Setup", oneDecimal(doc.setup) + " h") +
            statRow("Machine", oneDecimal(doc.machine) + " h") +
            (doc.labor ? statRow("Labor", oneDecimal(doc.labor) + " h") : "")
          : "") +
        (doc.amount == null ? "" : statRow("Amount", euros(doc.amount))),
    ) +
      (batches.length > 1
        ? "<h3>Batches</h3>" +
          amountTable(
            ["Batch", "Quantity"],
            batches.map(({ batch, q }) => tableRow([batchLink(batch), amount({ m: doc.m, q })])),
          )
        : "") +
      (doc.lines ? entryTable(doc) : "") +
      (doc.type === "mo" ? costPart(doc) : "") +
      (doc.items
        ? "<h3>Components</h3>" +
          amountTable(
            ["Material", "Needed", ...(isChecked ? ["Confirmed"] : []), "Withdrawn"],
            doc.items.map(({ m, q, sloc, confirmed, withdrawn }) =>
              tableRow([
                under(MATERIAL_NAMES[m], sloc),
                amount({ m, q }),
                ...(isChecked ? [amount({ m, q: confirmed })] : []),
                amount({ m, q: withdrawn }),
              ]),
            ),
          )
        : "") +
      note(
        `Table ${type.table}. Transaction ${type.code}.` +
          (doc.type === "fi" ? "" : ` In the game this is ${doc.ref || "a stock posting"}.`),
      ) +
      side("Came from", doc.from) +
      side("Led to", doc.to) +
      dialogActions(
        !doc.ref || ["il", "fc", "fi"].includes(doc.type) || doc.center
          ? ""
          : isDemand
            ? state.config.site
              ? button("sale:" + doc.ref, "Open " + doc.ref, "link")
              : ""
            : button("order:" + doc.ref, "Open " + doc.ref, "link"),
      ),
  );
}
