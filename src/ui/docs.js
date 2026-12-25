// The SAP documents on the screen: a list of one kind at the clock, and one document with what led to it.
import { MATERIAL_NAMES, UNITS, VERSION_NAMES, versionCode } from "../engine/catalog.js";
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
import { dayCode, formatNumber } from "../engine/util.js";
import { dialogActions, openDialog } from "./dialogs.js";
import { button } from "./dom.js";
import { money, shortTime } from "./format.js";
import { note, pane, sheet, statRow, table, tableRow } from "./parts.js";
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

const amount = ({ q, m }) => formatNumber(Math.round(q * 10) / 10) + " " + UNITS[m];
const link = (doc) => button("doc:" + doc.no, doc.no, "link");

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
        ["Number", "Date", "Material", "Quantity", "Location", "Status"],
        rows
          .slice(0, SHOWN)
          .map((doc) =>
            tableRow([
              link(doc),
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
  openDialog(
    `${type.name} ${doc.no}`,
    pane(
      statRow("Status", doc.status) +
        statRow(doc.type === "so" ? "Came in" : "Date", shortTime(doc.t)) +
        (doc.d == null ? "" : statRow("Due", dayCode(doc.d))) +
        statRow("Material", MATERIAL_NAMES[doc.m]) +
        (doc.version == null
          ? ""
          : statRow("Production version", versionCode(doc.version) + " · " + VERSION_NAMES[doc.version])) +
        statRow("Company code", unitText(COMPANY)) +
        statRow("Plant", unitText(PLANT)) +
        (UNITS_OF[doc.type] ?? []).map(([name, unit]) => statRow(name, unitText(unit))).join("") +
        (doc.sloc ? statRow(doc.toSloc ? "From" : "Storage location", locationText(doc.sloc)) : "") +
        (doc.toSloc ? statRow("To", locationText(doc.toSloc)) : "") +
        (doc.center ? statRow("Cost center", centerText(doc.center)) : "") +
        statRow("Quantity", amount(doc)) +
        (doc.movement ? statRow("Movement type", doc.movement + " · " + MOVEMENT_NAMES[doc.movement]) : "") +
        (doc.scrap ? statRow("Scrap", formatNumber(doc.scrap) + " " + UNITS[doc.m]) : "") +
        (doc.amount == null ? "" : statRow("Amount", money(doc.amount))),
    ) +
      (doc.items
        ? "<h3>Components</h3>" +
          table(
            ["Material", "Storage location", "Needed", "Withdrawn"],
            doc.items.map(({ m, q, sloc, withdrawn }) =>
              tableRow([MATERIAL_NAMES[m], sloc, amount({ m, q }), amount({ m, q: withdrawn })]),
            ),
          )
        : "") +
      note(
        `Table ${type.table}. Transaction ${type.code}. In the game this is ${doc.ref || "a stock posting"}.`,
      ) +
      side("Came from", doc.from) +
      side("Led to", doc.to) +
      dialogActions(
        !doc.ref || doc.type === "il" || doc.type === "fc" || doc.center
          ? ""
          : isDemand
            ? state.config.site
              ? button("sale:" + doc.ref, "Open " + doc.ref, "link")
              : ""
            : button("order:" + doc.ref, "Open " + doc.ref, "link"),
      ),
  );
}
