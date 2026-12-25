// What became of the plan: opening plan against good packs, and why customers got packs late.
import { CAUSES, lateCauses, planAgainstResult } from "../engine/review.js";
import { MATERIALS } from "../engine/catalog.js";
import { dayCode, formatNumber } from "../engine/util.js";
import { oneDecimal } from "./format.js";
import { sheet, statRow, table, tableRow } from "./parts.js";
import { state } from "./state.js";

const reviews = new WeakMap(); // a run never changes
export function reviewOf(run) {
  if (!reviews.has(run)) {
    reviews.set(run, { rows: planAgainstResult(run), causes: lateCauses(run).total });
  }
  return reviews.get(run);
}

export function resultSheet() {
  if (!state.config.site) {
    return "";
  }
  const { rows } = reviewOf(state.run);
  return sheet(
    "Plan against result",
    '<div class="helper">Packs of each product from D01 to the end of the week. A pack made one week late is missing in one line and there in the next, so do not add the lines up.</div>' +
      table(
        [
          "Until",
          "Product",
          "Opening plan",
          "Plan by then",
          "Good packs",
          "Shortfall",
          "Removed in replanning",
          "Missed in production",
          "Added later",
        ],
        rows.map(({ m, day, opening, current, good, shortfall, removed, missed, added }) =>
          tableRow([
            dayCode(day),
            MATERIALS[m].medicine,
            ...[opening, current, good].map(formatNumber),
            `<b>${formatNumber(shortfall)}</b>`,
            ...[removed, missed, added].map(formatNumber),
          ]),
        ),
      ) +
      '<div class="helper">Shortfall = removed in replanning + missed in production. What was added later counts apart.</div>',
  );
}

/** Below the late orders: each late pack once, by what kept it back. */
export function causesPart() {
  const { kpi } = state.run;
  if (!state.config.site || !kpi.late) {
    return "";
  }
  const { causes } = reviewOf(state.run);
  const lost = [
    [kpi.starved, "waiting for components"],
    [kpi.down, "in repair"],
    [kpi.noCrew ?? 0, "waiting for people"],
    [kpi.blocked, "blocked"],
  ].filter(([hours]) => hours >= 0.05);
  return (
    '<div class="why"><h3>Why were packs late?</h3>' +
    CAUSES.map((cause, k) => statRow(cause, formatNumber(causes[k]))).join("") +
    statRow("Late packs", formatNumber(kpi.late)) +
    (lost.length
      ? `<p class="small">Hours the lines lost, next to it: ${lost.map(([hours, what]) => oneDecimal(hours) + " " + what).join(", ")}.</p>`
      : "") +
    "</div>"
  );
}
