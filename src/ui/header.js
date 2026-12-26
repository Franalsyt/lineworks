import { SCENARIO_NAMES } from "../engine/catalog.js";
import { ICONS } from "./icons.js";
import { button, byId, iconButton, keepFocus } from "./dom.js";
import { state } from "./state.js";
import { METRICS, changeOf } from "./metrics.js";
import { rollFigure } from "./feel.js";

let fading;

/** Shows for a moment, next to the four numbers, what the last run changed. */
export function showChange(from) {
  clearTimeout(fading);
  state.change = { from, isNew: true };
  fading = setTimeout(() => {
    state.change = null;
    document.querySelectorAll(".delta").forEach((chip) => chip.classList.add("gone"));
  }, 8000);
}

function delta(metric) {
  const change = state.change && changeOf(metric, state.change.from, state.run.kpi);
  const tone = change?.better == null ? "" : change.better ? "ok" : "bad";
  return change ? `<span class="delta chip ${tone}">${change.text}</span>` : "";
}

/** The figures of a new run roll in, and the ones that got better or worse light up. */
function showRolling(from) {
  document.querySelectorAll("#metrics .metric").forEach((card, k) => {
    const change = changeOf(METRICS[k], from, state.run.kpi);
    if (change) {
      const [, , key, format] = METRICS[k];
      rollFigure(card.querySelector("b"), format(from[key]), change.up);
      card.classList.add("fresh", change.better == null ? "same" : change.better ? "better" : "worse");
    }
  });
}

export function renderHeader() {
  const views = ["Factory floor", "Schedule", "Stock ledger", "Compare", "Data flow"]
    .map((name, view) =>
      button(
        "view:" + view,
        ICONS[["Factory", "ChartGantt", "Layers3", "GitCompareArrows", "Waypoints"][view]] + name,
        view === state.view ? "selected" : "",
      ),
    )
    .join("");
  keepFocus(byId("views"), () => (byId("views").innerHTML = views));
  byId("wiki").innerHTML = ICONS.BookOpen;
  byId("help").innerHTML = ICONS.CircleHelp;
  byId("scene").innerHTML =
    ICONS[state.scene ? "Flag" : "Box"] + SCENARIO_NAMES[state.scene] + ICONS.ChevronDown;
  byId("desk").innerHTML = ICONS.SlidersHorizontal + " Planning desk";
  byId("reset").innerHTML = ICONS.RotateCcw;
  const metrics =
    '<small class="caption">Result of the 28-day plan</small>' +
    METRICS.map((metric, k) => {
      const [icon, title, key, format, unit] = metric;
      return button(
        "metric:" + k,
        `<div>${ICONS[icon]}${title}</div><b>${format(state.run.kpi[key])}</b>${unit ? "<small>" + unit + "</small>" : ""}${delta(metric)}`,
        "metric",
        "28 days · " + title + " " + format(state.run.kpi[key]) + (unit ? " " + unit : ""),
      );
    }).join("");
  keepFocus(byId("metrics"), () => (byId("metrics").innerHTML = metrics));
  if (state.change?.isNew) {
    state.change.isNew = false;
    showRolling(state.change.from);
  }
  renderCamera();
}

export function renderCamera() {
  const buttons =
    iconButton("camera:tags", "Tags", "Toggle line labels", state.showTags ? "selected" : "") +
    iconButton("camera:out", "Minus", "Zoom out") +
    iconButton("camera:in", "Plus", "Zoom in") +
    iconButton("camera:home", "Scan", "Reset camera");
  keepFocus(byId("camera"), () => (byId("camera").innerHTML = buttons));
}
