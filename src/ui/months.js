// The month plan: six months in a table, checked against lines, people and power without a run.
import { LINE_NAMES, MATERIALS, MATERIAL_NAMES } from "../engine/catalog.js";
import {
  defaultMonths,
  limitOf,
  monthConfig,
  monthOne,
  planMonths,
  publishMonth,
  roughCheck,
  scaleRow,
} from "../engine/months.js";
import { formatNumber, minus } from "../engine/util.js";
import { button, byId, chip, dialogEl, keepFocus } from "./dom.js";
import { dialogActions, openDialog, toast } from "./dialogs.js";
import { downloadTable } from "./exports.js";
import { money } from "./format.js";
import { note, table, tableRow } from "./parts.js";
import { renderDesk } from "./desk.js";
import { reviewOf } from "./review.js";
import { keepSession } from "./run.js";
import { state } from "./state.js";

let first = null; // month 1 as the player has changed it here; it is in no plan before it is published

const FIELDS = [
  ["volume", "Customers buy (vials)", 0, 200000, 100],
  ["make", "Make (vials)", 0, 200000, 100],
  ["mix", "Antibiotic (%)", 0, 100, 1],
  ["hours", "Hours a day", 1, 24, 0.5],
  ["crew", "Crew", 1, 60, 1],
];
const TONES = { Fits: "ok", Tight: "warn", Over: "bad" };
const share = (value) => (Number.isFinite(value) ? formatNumber(Math.round(100 * value)) + "%" : "Closed");
const most = (weeks, read) => Math.max(...weeks.map(read));

const rowsNow = () => [first ?? monthOne(state.draft), ...(state.months ?? defaultMonths())];

function inputs(rows) {
  return FIELDS.map(([key, label, least, highest, step]) =>
    tableRow([
      label,
      ...rows.map(
        (row, k) =>
          `<input type="number" data-month="${k}:${key}" data-key="month${k}${key}" aria-label="${label}, month ${k + 1}" min="${least}" max="${highest}" step="${step}" value="${row[key] ?? ""}"${key === "make" ? ' placeholder="Demand"' : ""}>`,
      ),
    ]),
  );
}

function results(months) {
  const line = (label, read) =>
    tableRow([label, ...months.map(({ check, error }) => (check ? read(check) : error ? "—" : ""))]);
  const products = Object.keys(months.find(({ check }) => check)?.check.end ?? {}).map(Number);
  return [
    line("Highest load", ({ word, text }) => chip(word, TONES[word]) + `<small>${text}</small>`),
    ...[0, 1, 2].map((at) =>
      line(LINE_NAMES[at], ({ weeks }) => share(most(weeks, ({ lines }) => lines[at].load))),
    ),
    line("People", ({ weeks }) => share(most(weeks, ({ people }) => people))),
    line("Power", ({ weeks }) => share(most(weeks, ({ power }) => power))),
    line("Materials to buy", ({ spend }) => money(spend)),
    ...products.map((m) =>
      line(MATERIALS[m].medicine + " packs left at the end", ({ end }) => formatNumber(end[m])),
    ),
  ];
}

const limitText = (factor) => formatNumber(Math.floor(100 * factor) / 100) + " times";

/** How far month 1 can grow, and what is full then. */
function room(row) {
  const [easy, full] = [0.85, 1].map((load) => limitOf(state.draft, row, load));
  if (full == null) {
    return "Month 1 does not fit, even with a fifth of this volume.";
  }
  if (full > 2.99) {
    return "There is room for three times this plan.";
  }
  const { peak } = roughCheck(monthConfig(state.draft, scaleRow(row, full + 0.01)));
  return (
    (easy == null ? "Not comfortable at any volume" : `Comfortable up to ${limitText(easy)} this plan`) +
    `, at most ${limitText(full)}. The limit then: ${peak.what.toLowerCase()} in week ${peak.week + 1}.`
  );
}

function whatIf(row) {
  return table(
    ["If month 1 sells", ...[90, 100, 110, 120].map((sold) => sold + "%")],
    [
      tableRow([
        "Highest load",
        ...[0.9, 1, 1.1, 1.2].map((times) => {
          try {
            const { word, text } = roughCheck(monthConfig(state.draft, scaleRow(row, times)));
            return chip(word, TONES[word]) + `<small>${text}</small>`;
          } catch {
            return "—";
          }
        }),
      ]),
    ],
  );
}

/** At the end of the clock: what this run leaves for the next month to make. */
function debtText() {
  if (state.day !== 27) {
    return "";
  }
  const short = reviewOf(state.run)
    .rows.filter(({ day }) => day === 27)
    .map(({ m, opening, good }) => [m, minus(opening, good)])
    .filter(([, packs]) => packs > 0)
    .map(([m, packs]) => `${formatNumber(packs)} ${MATERIALS[m].medicine.toLowerCase()}`);
  return short.length
    ? note(`This run ends ${short.join(" and ")} packs below the plan. Month 2 has to make them too.`)
    : "";
}

function content() {
  const rows = rowsNow();
  const months = planMonths(state.draft, rows);
  const { reserve } = months[0].check ?? {};
  const errors = months.flatMap(({ error }, k) => (error ? [`Month ${k + 1}: ${error}`] : []));
  return (
    `<div class="months">${table(
      ["", ...rows.map((_, k) => "Month " + (k + 1))],
      [...inputs(rows), ...results(months)],
    )}</div>` +
    errors.map(note).join("") +
    (reserve
      ? note(
          `Hand packing is open ${formatNumber(reserve)} h in that week of month 1. It is not in the load.`,
        )
      : "") +
    whatIf(rows[0]) +
    note(room(rows[0])) +
    debtText() +
    note(
      "Up to 85% fits, above it is tight, above 100% it is over. Rough hours, without cleaning, tests and repairs. Week 4 looks empty because work for the next month is not in it. An empty field for Make follows demand.",
    )
  );
}

export function monthsDialog() {
  first = null;
  openDialog(
    "Month plan",
    "<p>Expected sales and hours for six months, checked against the lines, the people and the power. Each month starts with the packs the one before leaves. Only month 1 can become the plan of this run.</p>" +
      `<div id="monthPlan">${content()}</div>` +
      dialogActions(
        button("monthcsv", "CSV", "link") + button("close", "Close", "secondary"),
        "publishMonth",
        "Publish month 1",
      ),
    "wide months",
  );
}

/** Any number the player types, within the limits of its field. */
export function monthChange(field) {
  if (!field.dataset.month) {
    return false;
  }
  const [k, key] = field.dataset.month.split(":");
  const [, , least, highest, step] = FIELDS.find(([name]) => name === key);
  const isEmpty = field.value.trim() === "";
  const rows = rowsNow();
  if (!isEmpty || key === "make") {
    const typed =
      Math.round(Number(field.value) / (key === "hours" ? step : 1)) * (key === "hours" ? step : 1);
    rows[k][key] = isEmpty ? null : Math.max(least, Math.min(highest, typed || 0));
  }
  if (+k) {
    state.months = rows.slice(1);
    keepSession();
  } else {
    [first] = rows;
  }
  keepFocus(dialogEl, () => (byId("monthPlan").innerHTML = content()));
  return true;
}

function exportMonths() {
  const rows = rowsNow();
  const months = planMonths(state.draft, rows);
  downloadTable("Lineworks-months.csv", [
    [
      "Month",
      "Vials expected",
      "Vials to make",
      "Antibiotic %",
      "Hours a day",
      "Crew",
      "Highest load",
      "Where",
      "Materials to buy",
      ...MATERIALS.flatMap(({ finished }, m) => (finished ? [MATERIAL_NAMES[m] + " left"] : [])),
    ],
    ...months.map(({ row, check, error }, k) => [
      k + 1,
      row.volume,
      row.make ?? "Follow demand",
      row.mix,
      row.hours,
      row.crew,
      check?.word ?? "Not possible",
      check?.text ?? error,
      check?.spend ?? "",
      ...Object.values(check?.end ?? {}),
    ]),
  ]);
}

/** True if the action belonged to the month plan. */
export function monthAction(action) {
  if (action === "months") {
    monthsDialog();
  } else if (action === "monthcsv") {
    exportMonths();
  } else if (action === "publishMonth") {
    state.draft = publishMonth(state.draft, rowsNow()[0]);
    first = null;
    dialogEl.close();
    renderDesk(true);
    toast("Month 1 is in your edits. Plan production to use it.");
  } else {
    return false;
  }
  return true;
}
