import { LINE_NAMES, MATERIAL_NAMES } from "../engine/catalog.js";
import {
  FIELD_NAMES,
  IMPORT_KINDS,
  applyRows,
  checkRows,
  guessMapping,
  readTable,
} from "../engine/imports.js";
import { prepareConfig } from "../engine/prepare.js";
import { checkConfig } from "./savefile.js";
import { clone } from "../engine/util.js";
import { button, byId, dialogEl } from "./dom.js";
import { dialogActions, openDialog, toast } from "./dialogs.js";
import { renderDesk } from "./desk.js";
import { keepSession } from "./run.js";
import { note, pair, sheet, table, tableRow } from "./parts.js";
import { state } from "./state.js";

/** File contents reach the page only through this. */
const safe = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );

const lastMonday = () => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
};

let work = null; // the table being checked

export function importDialog(kind) {
  work = { kind: kind ?? work?.kind ?? "demand", text: "", name: "Pasted table", start: lastMonday() };
  showInput();
}

function showInput(message = "") {
  const kinds = Object.entries(IMPORT_KINDS)
    .map(
      ([key, { name }]) => `<option value="${key}" ${key === work.kind ? "selected" : ""}>${name}</option>`,
    )
    .join("");
  const log = state.imports.map((entry, k) =>
    tableRow([
      safe(entry.name),
      IMPORT_KINDS[entry.kind].name,
      safe(entry.at.slice(0, 16).replace("T", " ")),
      entry.rows,
      entry.rejected,
      button("importOpen:" + k, "Open", "link"),
    ]),
  );
  openDialog(
    "Import a table",
    pair(
      `<div class="field"><span>Content</span><select id="importKind" aria-label="Content">${kinds}</select></div>`,
      `<div class="field"><span>Date of day 1</span><input id="importStart" type="date" value="${safe(work.start)}" aria-label="Date of day 1"></div>`,
    ) +
      `<textarea id="importText" rows="8" aria-label="Table" placeholder="Paste a table with a heading row, or choose a CSV file.">${safe(work.text)}</textarea>` +
      (message ? '<p class="bad">' + safe(message) + "</p>" : "") +
      note("Dates can be D05, 2026-03-02 or day first, 02.03.2026. Nothing changes until you add the rows.") +
      '<input id="importFile" type="file" accept=".csv,.tsv,.txt" hidden>' +
      '<div class="actions">' +
      button("importExample", "Fill in an example", "link") +
      button("importFile", "Choose a file", "secondary") +
      button("importCheck", "Check rows", "primary") +
      "</div>" +
      (log.length
        ? sheet("Earlier imports", table(["Source", "Content", "Time (UTC)", "Rows", "Rejected", ""], log))
        : ""),
  );
}

function readInput() {
  work.text = byId("importText").value;
  work.kind = byId("importKind").value;
  const start = byId("importStart").value;
  if (/^\d{4}-\d\d-\d\d$/.test(start)) {
    work.start = start;
  }
}

const rules = () => ({
  start: work.start,
  count: state.draft.mats.length,
  lines: state.draft.shifts.length,
  fixedSales: state.scene > 0,
});

function showRows() {
  const { fields } = IMPORT_KINDS[work.kind];
  let result = null;
  let message = "";
  try {
    result = checkRows(work.kind, work.table, work.mapping, rules());
  } catch (error) {
    ({ message } = error);
  }
  work.result = result;
  const columns = (field) =>
    [["-1", "Not in the table"], ...work.table.headings.map((name, k) => [k, name || "Column " + (k + 1)])]
      .map(
        ([value, name]) =>
          `<option value="${value}" ${+value === work.mapping[field] ? "selected" : ""}>${safe(name)}</option>`,
      )
      .join("");
  const mapping = fields
    .map(
      (field) =>
        `<div class="field"><span>${FIELD_NAMES[field]}</span><select data-map="${field}" aria-label="${FIELD_NAMES[field]}">${columns(field)}</select></div>`,
    )
    .join("");
  const good = result?.rows.filter((entry) => entry.value) ?? [];
  const bad = result?.rows.filter((entry) => entry.error) ?? [];
  const describe = ({ value, error, skipped, changes }) =>
    error
      ? '<b class="bad">' + safe(error) + "</b>"
      : skipped
        ? safe(skipped)
        : changes
            .map((change) => `${safe(change.from || "empty")} → ${safe(change.to)} (${safe(change.rule)})`)
            .join("<br>") || "As written";
  const what = ({ value, cells }) =>
    value?.m != null
      ? MATERIAL_NAMES[value.m]
      : value?.line != null
        ? LINE_NAMES[value.line]
        : safe(cells.slice(0, 3).join(" · "));
  openDialog(
    IMPORT_KINDS[work.kind].name + " · " + safe(work.name),
    '<details><summary>Columns</summary><div class="mapping">' +
      mapping +
      "</div></details>" +
      (message ? '<p class="bad">' + safe(message) + "</p>" : "") +
      (result
        ? `<p><b>${good.length}</b> rows ready · <b class="${bad.length ? "bad" : ""}">${bad.length}</b> rejected · ${result.rows.length - good.length - bad.length} counted once or closed</p>` +
          table(
            ["Row", "For", "Result"],
            [...bad, ...result.rows.filter((entry) => !entry.error)]
              .slice(0, 200)
              .map((entry) => tableRow([entry.row, what(entry), describe(entry)])),
          ) +
          note(
            "Steps: " +
              (result.steps.map(([rule, times]) => rule + " · " + times).join(", ") || "none") +
              ".",
          )
        : "") +
      '<div class="actions">' +
      button("importBack", "Back", "link") +
      (good.length && ["demand", "receipts"].includes(work.kind)
        ? button("importApply:replace", "Replace the old ones", "secondary")
        : "") +
      (good.length ? button("importApply", "Add " + good.length + " to the draft", "primary") : "") +
      "</div>",
  );
}

export function importAction(action, first) {
  if (action === "importData") {
    importDialog(first || (state.orderTab ? "receipts" : "demand"));
  } else if (action === "importExample") {
    readInput();
    work.text = IMPORT_KINDS[work.kind].example;
    work.name = "Example";
    showInput();
  } else if (action === "importFile") {
    readInput();
    byId("importFile").click();
  } else if (action === "importCheck") {
    readInput();
    try {
      if (work.text.length > 200000) {
        throw Error("This table is too large. The limit is 200,000 characters.");
      }
      work.table = readTable(work.text);
      work.mapping = guessMapping(work.kind, work.table.headings);
    } catch (error) {
      showInput(error.message);
      return;
    }
    showRows();
  } else if (action === "importBack") {
    showInput();
  } else if (action === "importOpen") {
    const { kind, name, start, text, mapping } = state.imports[+first];
    work = { kind, name, start, text, mapping: { ...mapping }, table: readTable(text) };
    showRows();
  } else if (action === "importApply") {
    const { rows, steps } = work.result;
    const draft = clone(state.draft);
    try {
      const lines = applyRows(work.kind, draft, rows, {
        replace: first === "replace",
        keepSales: state.scene > 0,
      });
      checkConfig(prepareConfig(clone(draft))); // what cannot be saved is not taken over
      const { kind, start, text, mapping } = work;
      const rejected = rows.filter((entry) => entry.error).length;
      const at = new Date().toISOString();
      const done = rows.filter((entry) => entry.value).length;
      state.imports.push({
        kind,
        name: work.name,
        start,
        text,
        mapping,
        at,
        steps,
        lines,
        rows: done,
        rejected,
      });
      state.imports = state.imports.slice(-10); // the last ten, so a save file stays small
      const earlier = first === "replace" ? [] : state.draft.orders;
      state.draft = draft;
      dialogEl.close();
      renderDesk();
      keepSession();
      const has = (type, m) => earlier.some((line) => line.type === type && line.m === m);
      const twice = kind === "receipts" && rows.find(({ value }) => value?.type === 3 && has(6, value.m));
      if (twice) {
        const name = MATERIAL_NAMES[twice.value.m];
        const text = `A shipping notice and a purchase order for ${name} are both open. If they are the same delivery, delete one of them: both count as supply.`;
        openDialog("Imported, please check", "<p>" + text + "</p>" + dialogActions(""));
      } else {
        toast(
          done +
            " rows added to your edits. " +
            (kind === "stock" ? "Plan production from day 1" : "Plan production or replan") +
            " to use them.",
        );
      }
    } catch (error) {
      openDialog("Not imported", "<p>" + safe(error.message) + "</p>" + dialogActions(""));
    }
  }
}

export function importChange(field) {
  if (field.dataset.map) {
    work.mapping[field.dataset.map] = +field.value;
    showRows();
    document.querySelector("#dialog details").open = true;
  }
  if (field.id === "importKind") {
    readInput();
  }
  if (field.id === "importFile" && field.files[0]) {
    const file = field.files[0];
    file.text().then((text) => {
      work.text = text;
      work.name = file.name.slice(0, 80);
      showInput();
    });
  }
}
