import { SCENARIO_NAMES } from "../engine/catalog.js";
import { ICONS } from "./icons.js";
import { button, byId, iconButton } from "./dom.js";
import { state } from "./state.js";
import { METRICS } from "./metrics.js";

export function renderHeader() {
  byId("views").innerHTML = ["Factory floor", "Schedule", "Stock ledger", "Compare"]
    .map((name, view) =>
      button(
        "view:" + view,
        ICONS[["Factory", "ChartGantt", "Layers3", "GitCompareArrows"][view]] + name,
        view === state.view ? "selected" : "",
      ),
    )
    .join("");
  byId("help").innerHTML = ICONS.CircleHelp;
  byId("scene").innerHTML =
    ICONS[state.scene ? "Flag" : "Box"] + SCENARIO_NAMES[state.scene] + ICONS.ChevronDown;
  byId("desk").innerHTML = ICONS.SlidersHorizontal + " Planning desk";
  byId("reset").innerHTML = ICONS.RotateCcw;
  byId("metrics").innerHTML = METRICS.map(([icon, title, key, format, unit], k) =>
    button(
      "metric:" + k,
      `<div>${ICONS[icon]}${title}</div><b>${format(state.run.kpi[key])}</b>${unit ? "<small>" + unit + "</small>" : ""}`,
      "metric",
      "28 days · " + title,
    ),
  ).join("");
  renderCamera();
}

export function renderCamera() {
  byId("camera").innerHTML =
    iconButton("camera:tags", "Tags", "Toggle line labels", state.showTags ? "selected" : "") +
    iconButton("camera:out", "Minus", "Zoom out") +
    iconButton("camera:in", "Plus", "Zoom in") +
    iconButton("camera:home", "Scan", "Reset camera");
}
