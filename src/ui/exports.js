import { LINE_NAMES, MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { DAY_LABELS, clock } from "./format.js";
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
  download(
    "Lineworks-events.csv",
    [header, ...rows].map((row) =>
      row.map((cell) => '"' + String(cell).replaceAll('"', '""') + '"').join(","),
    ).join(`
`),
    "text/csv",
  );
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
          ],
          ...DAY_LABELS.flatMap((_, day) =>
            materialNames().map((name, material) => [
              day + 1,
              name,
              UNITS[material],
              state.run.gross[material][day],
              state.run.supply[material][day],
              state.config.mats[material].mrp !== "VB" ? state.run.projected[material][day] : "",
              state.run.snap[day].stock[material],
              state.run.snap[day].quality[material],
              state.run.snap[day].held[material],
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
