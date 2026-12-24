import { UNITS } from "../engine/catalog.js";
import { dayCode, formatNumber } from "../engine/util.js";
import { DAY, STORE_NAMES } from "./format.js";
import { lineNames, secondsIntoDay, state, storesOf } from "./state.js";
import { daySelect, legend, segments, sheet } from "./parts.js";

export function stockPlot(store, large = false) {
  const current = state.run.des;
  const baseline = state.baseRun.des;
  /** The capacity on this day: [time, quantity], with a new entry when places are rented. */
  const rents = (state.run.rents ?? []).filter(
    ({ m, t }) => m === store && t >= state.day * DAY && t < (state.day + 1) * DAY,
  );
  const places = [state.day * DAY, ...rents.map(({ t }) => t)].map((t) => [t, current.limitAt(store, t)]);
  const ceiling = Math.max(...places.map(([, qty]) => qty), baseline.limitAt(store, state.day * DAY));
  const height = large ? 148 : 55;
  const width = 600;
  const dayStart = state.day * DAY;
  const span = DAY;
  const toX = (time) => Math.max(0, Math.min(width, (width * (time - dayStart)) / span));
  const toY = (qty) => height - Math.min(1, qty / ceiling) * (height - 4);
  function curve(timeline, color, dashed) {
    const points = timeline.series[store];
    const first = timeline.upper(points, dayStart, "t");
    let path = "M0 " + toY(timeline.stockAt(store, dayStart)).toFixed(2);
    for (let k = first; k < points.length && points[k].t < dayStart + DAY; k++) {
      path += "H" + toX(points[k].t).toFixed(2) + "V" + toY(points[k].after).toFixed(2);
    }
    return (
      '<path d="' +
      path +
      'H600" fill="none" stroke="' +
      color +
      '" stroke-width="' +
      (large ? 2 : 3) +
      '" ' +
      (dashed ? 'stroke-dasharray="6 6"' : "") +
      "/>"
    );
  }
  const blocked = current.blocks
    .filter((block) => block.d === state.day && block.m === store)
    .map(
      (block) =>
        `<rect fill="#ec8b72" opacity=".31" x="${toX(block.a)}" width="${Math.max(0.35, toX(block.b) - toX(block.a))}" y="0" height="${height}"/>`,
    )
    .join("");
  const grid = [0, 6, 12, 18, 24]
    .map((hour, _k) => '<path d="M' + hour * 25 + " 0V" + height + '" stroke="#b6c8c0" stroke-width="1"/>')
    .join("");
  const svg = `<svg role="img" aria-label="${STORE_NAMES[store]} on ${dayCode(state.day)}. Click to seek." viewBox="0 0 ${width} ${height + 4}" preserveAspectRatio="none">${blocked + grid}<path d="M0 ${toY(places[0][1])}${places
    .slice(1)
    .map(([t, qty]) => `H${toX(t)}V${toY(qty)}`)
    .join(
      "",
    )}H600" stroke="#dd8975" stroke-dasharray="4 5" stroke-width="2"/>${curve(baseline, "#7f909c", true) + curve(current, "#13967c", false)}</svg>`;
  return (
    '<div class="historyPlot ' +
    (large ? "large" : "") +
    '"><div class="curve" data-plot="' +
    store +
    '" title="Select a time to inspect the floor">' +
    svg +
    '<i class="cue" style="left:' +
    (100 * secondsIntoDay()) / DAY +
    '%"></i></div><div class="scale"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div></div>'
  );
}

export function inventorySheet() {
  const stores = storesOf(state.line);
  return sheet(
    "Inventory · " + stores.map((store) => STORE_NAMES[store]).join(" and "),
    '<div class="intraday">' +
      segments("traceLine", lineNames(), state.line) +
      stores
        .map(
          (store) =>
            (stores.length > 1 ? "<h3>" + STORE_NAMES[store] + "</h3>" : "") + stockPlot(store, true),
        )
        .join("") +
      legend([
        ["Current", "#13967c"],
        ["Baseline", "#7f909c"],
        ["Blocked", "#facac0"],
        [
          "Capacity · " +
            stores
              .map((store) => formatNumber(state.run.des.limitAt(store, state.time)) + " " + UNITS[store])
              .join(" and "),
          "#dd8975",
        ],
      ]) +
      "</div>",
    daySelect(),
  );
}
