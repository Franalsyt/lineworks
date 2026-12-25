import { ACCOUNTS } from "../engine/accounting.js";
import { LINE_NAMES, MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { documentsNow } from "./docs.js";
import { placesOn } from "./dock.js";
import { byLevel } from "../engine/util.js";
import { DAY, DAY_LABELS, clock } from "./format.js";
import { costTable, moveTable, orderTable } from "./tables.js";
import { lineNames, materialNames, state } from "./state.js";

export function exportEvents() {
  const rows = [
    [
      "Day",
      "Time",
      "Event",
      "Material",
      "Change",
      "Free stock",
      "Reference",
      "Work center",
      "Duration seconds",
    ],
  ];
  for (const movement of state.run.events) {
    rows.push([
      movement.d + 1,
      clock(movement.t),
      movement.why,
      MATERIAL_NAMES[movement.m],
      movement.q,
      movement.after,
      movement.ref,
      "",
      "",
    ]);
  }
  for (const stop of [...state.run.des.blocks, ...state.run.des.breaks]) {
    rows.push([
      stop.d + 1,
      clock(stop.a),
      stop.state,
      MATERIAL_NAMES[stop.m],
      "",
      "",
      "Order " + state.run.orderNo(stop.job),
      LINE_NAMES[stop.l],
      Math.round(stop.b - stop.a),
    ]);
  }
  const header = rows.shift();
  rows.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
  downloadTable("Lineworks-events.csv", [header, ...rows]);
}

export const downloadTable = (name, rows) =>
  download(
    name,
    rows.map((row) => row.map((cell) => '"' + String(cell).replaceAll('"', '""') + '"').join(",")).join("\n"),
    "text/csv",
  );

/** With a dock: every move of a forklift, and everything that waited, in order of time. */
export const exportMoves = () => downloadTable("Lineworks-moves.csv", moveTable(state.run));

/** With a dock: what the run costs by kind. The last line is the total. */
export const exportCosts = () => downloadTable("Lineworks-costs.csv", costTable(state.run, state.baseRun));

/** With a dock: what each production order costs. With what is on no order this gives the total too. */
export const exportOrders = () => downloadTable("Lineworks-order-costs.csv", orderTable(state.run));

/** The journal up to the clock, one row for each line of an entry: SAP keeps them like this in one table. */
export function exportJournal() {
  const docs = documentsNow();
  const numbers = new Map(docs.filter(({ type }) => type === "mo").map(({ order, no }) => [order, no]));
  const rows = docs.flatMap(({ type, no, t, kind, status, ref, lines }) =>
    type !== "fi"
      ? []
      : lines.map(({ account, amount, m, q, order, center }, k) => [
          no,
          k + 1,
          Math.floor(t / DAY) + 1,
          clock(t),
          kind,
          status,
          account,
          ACCOUNTS[account].name,
          Math.max(0, amount).toFixed(2),
          Math.max(0, -amount).toFixed(2),
          MATERIAL_NAMES[m] ?? "",
          q ?? "",
          numbers.get(order) ?? "",
          center ?? "",
          ref,
        ]),
  );
  const heads =
    "Entry,Line,Day,Time,Kind,Text,Account,Name,Debit,Credit,Material,Quantity,Order,Cost center,Reference";
  downloadTable("Lineworks-journal.csv", [heads.split(","), ...rows]);
}

export function download(name, content, type) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function exportReport() {
  const { site } = state.config;
  const rows =
    state.view === 1
      ? [
          [
            "Day",
            "Line",
            "Capacity h",
            "Planned h",
            "Actual h",
            "Shortage h",
            "Blocked h",
            "Orders waiting",
            ...(site ? ["Repair h", "No power h"] : []),
          ],
          ...DAY_LABELS.flatMap((_, day) =>
            lineNames().map((name, line) => [
              day + 1,
              name,
              state.run.capacity[line][day],
              state.run.load[line][day],
              state.run.usage[line][day],
              state.run.snap[day].lines[line].starved,
              state.run.snap[day].lines[line].blocked,
              state.run.snap[day].lines[line].wait.length,
              ...(site
                ? [state.run.snap[day].lines[line].down, state.run.snap[day].lines[line].noPower]
                : []),
            ]),
          ),
        ]
      : [
          [
            "Day",
            "Material",
            "Unit",
            "Needs",
            "Due",
            "Target balance",
            "Available",
            "In quality",
            "Reserved",
            ...(site ? ["Capacity", "On the dock"] : []),
          ],
          ...DAY_LABELS.flatMap((_, day) =>
            materialNames().map((name, material) => [
              day + 1,
              name,
              UNITS[material],
              state.run.gross[material][day],
              state.run.supply[material][day],
              byLevel(state.config.mats[material]) ? "" : state.run.projected[material][day],
              state.run.snap[day].stock[material],
              state.run.snap[day].quality[material],
              state.run.snap[day].held[material],
              ...(site ? [placesOn(state.run, material, day), state.run.snap[day].dock[material]] : []),
            ]),
          ),
        ];
  download(
    state.view === 1 ? "Lineworks-schedule.csv" : "Lineworks-stock.csv",
    rows.map((row) => row.join(",")).join(`
`),
    "text/csv",
  );
}
