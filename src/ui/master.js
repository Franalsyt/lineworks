// Master data on the screen: one record at a time, in the views SAP divides it into. The values are those of
// the desk, edits included; each one that can be changed leads to its setting there.
import { RECORDS, recordViews, recordsOf } from "../engine/masterdata.js";
import { button, byId } from "./dom.js";
import { note, sheet, table, tableRow } from "./parts.js";
import { state } from "./state.js";

const value = ({ value: text, at }) =>
  at ? button("setting:" + at, text, "link", "Change it on the desk") : `<b>${text}</b>`;

const fieldRow = (entry) =>
  `<div class="row"><span>${entry.label}${entry.field ? `<small>${entry.field}</small>` : ""}</span>${value(entry)}</div>`;

function viewHtml({ name, fields, heads, rows, empty }) {
  return fields
    ? `<section class="pane"><h4>${name}</h4>${fields.map(fieldRow).join("")}</section>`
    : `<section class="wide"><h4>${name}</h4>${table(
        heads,
        rows.map((cells) => tableRow(cells.map((cell) => (cell.at ? value(cell) : cell.value)))),
        empty,
      )}</section>`;
}

/** The record on the screen: the chosen one, else the one of the material on the desk, else the first. */
function chosen(kind) {
  const list = recordsOf(state.draft, kind);
  const ids = list.map(([id]) => id);
  const own = ids.find((id) => id.split("-")[0] === String(state.material));
  const isMaterial = !["workcenter", "center", "partner"].includes(kind);
  const id = ids.includes(state.master.id) ? state.master.id : ((isMaterial && own) ?? ids[0]);
  return { list, id: id || ids[0] };
}

/** For the Data flow view. */
export function masterSheet() {
  const { kind } = state.master;
  const { table: tables, code } = RECORDS[kind];
  const { list, id } = chosen(kind);
  const select = (what, label, options, current) =>
    `<div class="field"><select data-master="${what}" aria-label="${label}">${options
      .map(([key, name]) => `<option value="${key}"${key === current ? " selected" : ""}>${name}</option>`)
      .join("")}</select></div>`;
  return sheet(
    "Master data",
    '<div class="duo">' +
      select(
        "kind",
        "Kind of master data",
        Object.entries(RECORDS).map(([key, { name }]) => [key, name]),
        kind,
      ) +
      select("id", "Record", list, id) +
      "</div>" +
      note(
        `Tables ${tables}, shown in SAP with transaction ${code}. ` +
          "Your edits are included; the plan uses them after the next run. Select a green value to change it.",
      ) +
      `<div class="views">${recordViews(state.draft, kind, id, state.opening).map(viewHtml).join("")}</div>`,
  );
}

export function masterChange(field) {
  const what = field.dataset.master;
  if (what) {
    // The same material under another kind; its version stays when both kinds have versions.
    state.master =
      what === "kind" ? { ...state.master, kind: field.value } : { ...state.master, id: field.value };
    refreshMaster();
  }
}

/** After an edit on the desk. */
export function refreshMaster() {
  const box = byId("masterdata");
  if (box) {
    box.innerHTML = masterSheet();
  }
}
