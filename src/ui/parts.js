import { formatNumber, euros, round6, salesAt } from "../engine/util.js";
import { FAST_LOT, REBUILD, placePrice } from "../engine/goals.js";
import { MATERIALS } from "../engine/catalog.js";
import { ICONS } from "./icons.js";
import { button, options } from "./dom.js";
import { DAY_LABELS, money } from "./format.js";
import { readPath, state } from "./state.js";

export const HINTS = {
  buffer: [
    "Buffer",
    "The plan orders when free stock, plus what is on order, minus the need that is certain, is at or below red plus yellow. It then orders up to the top of green. Red is the reserve for ups and downs, yellow covers the delivery time, green is the usual order size. A larger lead time factor or extra makes red larger.",
  ],
  world: [
    "Future",
    "A future is everything that happens outside the plant in one game: when customers order and how much, when suppliers stop, when a line breaks down and which trucks do not come. The same number always gives the same future, whatever you plan. You only see these things once they happen.",
  ],
  mrp: [
    "MRP type",
    "PD looks ahead to sales, net forecasts, safety stock and component requirements. VB checks free stock plus open receipts each morning. It ignores future demand and reorders only below the threshold. M0, for finished products, makes what you set for each week and ignores sales: SAP calls this master production scheduling.",
  ],
  m0: [
    "Master schedule",
    "You decide how many packs to finish each week. They are spread evenly over the working days, and vials, bulk and purchases follow these quantities, not the sales. A fixed receipt counts towards its week. If sales exceed what you make, they ship late. Once a week has begun, its quantity is frozen: only a run from day 1 can change it.",
  ],
  lot: [
    "Lot sizing",
    "EX covers the exact shortfall of each day. FX rounds up to whole fixed lots and creates a separate order for each. WB makes one order for all needs of a calendar week, MB one for the whole month; both are due on the first day of need. Fewer orders mean fewer setups and more stock.",
  ],
  limits: [
    "Smallest, largest, rounding",
    "An order is rounded up to a multiple of the rounding value, for example a full pallet. It is never smaller than the smallest lot. A need above the largest lot becomes several orders. 0 means no limit. With a quota the lot is split between the suppliers after rounding.",
  ],
  early: [
    "Safety time",
    "Supplies are planned this many workdays before they are needed. It protects against lateness, safety stock against larger needs. Orders also start sooner, so stock rises.",
  ],
  fence: [
    "Planning time fence",
    "For this many workdays from today, a replan leaves open proposals as they are and adds none. What is missing there is planned for the first day after the fence. The near plan stays calm, but a new need inside the fence is met late. A run from day 1 still plans every day freely. In SAP you switch this on with MRP type P1, its firming type 1.",
  ],
  window: [
    "Forecast consumption",
    "A sale uses up the forecast it was expected in, so demand is not counted twice. It takes its own day first, then earlier days, then later days, within these limits. At 0, a sale that moves to another day leaves its old forecast standing and adds to demand. SAP calls these backward and forward consumption.",
  ],
  ss: [
    "Safety stock",
    "PD adds enough supply to bring the planned balance back to this minimum. Execution can still use the buffer. With VB, include the buffer in your reorder point.",
  ],
  source: [
    "Procurement type",
    "E creates internal planned orders. F buys from a supplier. X allows both, with an explicit make or buy preference here. Buying a parent skips its internal operations and components. By the standard settings of SAP a finished product (material type FERT) is always made here, and a raw material (ROH) is always bought.",
  ],
  lead: [
    "Scheduling",
    "Basic releases an order the selected number of weekdays before its due date. Recipe works backward through the setup, run and wait times of its phases, using line calendars. Wait time also runs at night and on days off. The actual line always has finite capacity.",
  ],
  pir: [
    "Purchasing info records",
    "A supplier has its own price, delivery time and delay. Turn on vendor lead times to replace the material’s standard lead time. An unexpected delay affects actual arrival only.",
  ],
  bom: [
    "Production versions",
    "A version links a bill of material to a master recipe. The receipt date and lot must fall within its ranges. You can choose one yourself, or let MRP take the first that allows the date and the quantity, as SAP does. S/4HANA makes no order without a version.",
  ],
  forecast: [
    "Orders and forecasts",
    "SAP calls this planning strategy 40, planning with final assembly. On each date, confirmed sales consume the forecast for the same material. Only the excess forecast is added to the plan. Forecasts never ship. Reservations are set aside as soon as possible.",
  ],
  posting: [
    "Who posts what happens on the shop floor",
    "Automatic books the components as the line uses them, and books output as it reaches its store. By hand, you do what a user of SAP does: a line takes an order only when you have posted its goods issue, and what it makes is no stock until you confirm it.",
  ],
  release: [
    "Who places the orders",
    "Automatic places every purchase and releases every job on its release day. By hand, they wait for you: a purchase that is not placed never arrives, and a job that is not released never runs. Place a purchase late and it arrives late, because the supplier's lead time starts when you order.",
  ],
  stock: [
    "Opening stock",
    "The opening balance includes unrestricted stock and any units in quality inspection. Only unrestricted units can be consumed. A dated quality release transfers held units into available stock.",
  ],
};

export const hintButton = (topic) =>
  topic ? button("hint:" + topic, ICONS.Info, "hint", "About " + HINTS[topic][0]) : "";

export const fieldLabel = (label, hint = "", unit = "") =>
  `<span><span>${label}${hintButton(hint)}</span>${unit ? " <small>" + unit + "</small>" : ""}</span>`;

export const field = (label, control, hint = "", unit = "") =>
  `<div class="field">${fieldLabel(label, hint, unit)}${control}</div>`;

export const readValue = (path) =>
  path.startsWith("edit.") ? readPath({ edit: state.editing }, path) : readPath(state.draft, path);
/** Settings that a material does not have are 0. */
const numberAt = (path) => readValue(path) ?? 0;

export const selectField = (label, path, labels, hint = "", values = null) =>
  field(
    label,
    `<select aria-label="${label}" data-key="${path}" ${values ? 'data-text="1"' : ""}>${labels.map((text, k) => `<option value="${values ? values[k] : k}" ${String(readValue(path)) === String(values ? values[k] : k) ? "selected" : ""}>${text}</option>`).join("")}</select>`,
    hint,
  );

export const numberField = (label, path, unit = "", step = 1, min = 0, max = 99999, hint = "", jump = step) =>
  field(
    label,
    `<div class="stepper">${button("step:" + path + ":-" + jump, ICONS.Minus, "", "Decrease " + label)}<input type="number" aria-label="${label}" data-key="${path}" min="${min}" max="${max}" step="${step}" value="${numberAt(path)}">${button("step:" + path + ":" + jump, ICONS.Plus, "", "Increase " + label)}</div>`,
    hint,
    unit,
  );

export const checkboxField = (label, path) =>
  `<label class="switch"><input type="checkbox" data-key="${path}" ${readValue(path) ? "checked" : ""}>${label}</label>`;

export const segmentField = (label, path, labels, values, hint = "") =>
  field(
    label,
    `<div class="segments">${labels.map((text, k) => button("pick:" + path + ":" + values[k], text, readValue(path) === values[k] ? "selected" : "")).join("")}</div>`,
    hint,
  );

export const pair = (first, second) => `<div class="duo">${first + second}</div>`;

export const section = (id, title, icon, content) =>
  `<details id="${id}"><summary>${ICONS[icon]}${title}${ICONS.ChevronDown}</summary>${content}</details>`;

export const statRow = (label, value) => `<div class="row"><span>${label}</span><b>${value}</b></div>`;

export const pane = (content) => '<div class="pane">' + content + "</div>";

export const orderLink = (no) => button("order:" + no, "Order " + no, "link");

/**
 * The demand an order is for. A run links it to customer orders that come in later: at the clock those are
 * "Demand to come", in one piece.
 */
export function coversAt(order, run, time) {
  const covers = order.covers ?? [];
  const known = new Set(salesAt(run, time).map(({ id }) => id));
  const isHidden = ({ kind, id }) => kind === "Sales order" && !known.has(id);
  const hidden = run.config.world ? covers.filter(isHidden) : [];
  return hidden.length
    ? [
        ...covers.filter((piece) => !isHidden(piece)),
        { kind: "Demand to come", id: null, d: null, q: round6(hidden.reduce((qty, { q }) => qty + q, 0)) },
      ]
    : covers;
}

/** "SO-3, SO-4 +2" or "Safety stock": the demand an order is for, in a few words. */
export function demandSummary(order, limit = 2) {
  const names = coversAt(order, state.run, state.time)
    .filter((piece) => piece.kind !== "Already received")
    .map((piece) => piece.id || piece.kind);
  const more = names.length - limit;
  return names.slice(0, limit).join(", ") + (more > 0 ? " +" + more : "") || "—";
}

export const DIVIDER = '<div class="divider"></div>';

/** What more room in the store of a material costs, "" where it is rented or there is no goal. */
export const roomNote = (m, { scene, site }) =>
  scene && !site && MATERIALS[m].level < 3
    ? note(`Enlarging it costs ${money(REBUILD)} and ${euros(placePrice(m))} per ${["pack", "vial", "gram"][MATERIALS[m].level]}.`)
    : "";

/** What the high-speed version costs, "" where the bill of the dock counts or there is no goal. */
export const speedNote = ({ scene, site }) =>
  scene && !site ? note(`Each lot started at high speed costs ${money(FAST_LOT)}. Large lots need it less often.`) : "";

export const note = (text) => '<p class="small" style="margin-top:9px">' + text + "</p>";

export const legend = (items) =>
  '<div class="legend">' +
  items.map(([label, color]) => `<span><i style="background:${color}"></i>${label}</span>`).join("") +
  "</div>";

export const pageHeading = (title, subtitle, action = "") =>
  `<div class="heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</div>`;

export const sheet = (title, content, action = "") =>
  `<div class="sheet"><div class="row"><h3>${title}</h3>${action}</div>${content}</div>`;

export function table(headings, rows, empty = "No entries for this selection.") {
  return `<div class="scroll"><table><thead><tr>${headings.map((heading) => "<th>" + heading + "</th>").join("")}</tr></thead><tbody>${rows.length ? rows.join("") : '<tr><td colspan="' + headings.length + '">' + empty + "</td></tr>"}</tbody></table></div>`;
}

export const tableRow = (cells, action = "", className = "") =>
  `<tr class="${className}" ${action ? 'data-action="' + action + '"' : ""}>${cells.map((cell) => "<td>" + cell + "</td>").join("")}</tr>`;

/** The last line of a table of amounts. */
export const totalRow = (...cells) =>
  tableRow(
    cells.map((text) => `<b>${text}</b>`),
    "",
    "total",
  );

/** A cell of such a table with a second line in small letters. */
export const under = (text, small) => `${text}<small>${small}</small>`;

/** Amounts to the right, the first column to the left; with "entries" the second one too. */
export const amountTable = (headings, rows, empty, className = "") =>
  `<div class="amounts ${className}">${table(headings, rows, empty)}</div>`;

export const CURRENT_COLOR = "#169b81";

export const TARGET_COLOR = "#e9a14d";

export const BASELINE_COLOR = "#809ba8";

const ZONES = [
  ["Red zone", "#f4c4b8", "red"],
  ["Yellow zone", "#fbe6b0", "yellow"],
  ["Green zone", "#cdeadd", "green"],
];

/** The zones of a buffer day by day, for lineChart(): [name, colour, lowest, highest per day]. */
export function bufferBands(run, material) {
  const days = Array.from({ length: 28 }, (_, d) =>
    run.buffers?.find((entry) => entry.m === material && entry.d === d),
  );
  if (!days.some(Boolean)) {
    return [];
  }
  let floor = Array(28).fill(0);
  return ZONES.map(([name, color, key]) => {
    const low = floor;
    floor = low.map((qty, d) => qty + (days[d]?.[key] ?? 0));
    return [name, color, low, floor];
  });
}

/** series: [name, value per day, colour, dashed]. bands lie behind the lines, see bufferBands(). */
export function lineChart(series, bands = []) {
  const max = Math.max(1, ...series.flatMap((line) => line[1]), ...bands.flatMap(([, , , high]) => high));
  const min = Math.min(0, ...series.flatMap((line) => line[1]));
  const toX = (day) => 61 + (day * 665) / 27;
  const toY = (value) => 167 - ((value - min) / (max - min)) * 159;
  let svg = bands
    .map(([, color, low, high]) =>
      high
        .map((top, day) =>
          top > low[day]
            ? `<rect class="zone" fill="${color}" x="${Math.max(56, toX(day) - 12.4)}" width="24.8" y="${toY(top)}" height="${toY(low[day]) - toY(top)}"/>`
            : "",
        )
        .join(""),
    )
    .join("");
  for (let k = 0; k < 5; k++) {
    const value = min + ((max - min) * k) / 4;
    svg += `<path d="M56 ${toY(value)}H730" stroke="#e0e9e6"/><text x="49" y="${toY(value) + 4}" text-anchor="end">${formatNumber(Math.round(value))}</text>`;
  }
  for (let day = 0; day < 28; day++) {
    if (day % 3 === 0) {
      svg += `<text x="${toX(day)}" y="188" text-anchor="middle">${day + 1}</text>`;
    }
  }
  series.forEach(([_name, values, color, dashed]) => {
    svg += `<path d="${values.map((value, day) => (day ? "L" : "M") + toX(day) + " " + toY(value)).join(" ")}" fill="none" stroke="${color}" stroke-width="2.7" stroke-linejoin="round" ${dashed ? 'stroke-dasharray="6 6"' : ""}/>`;
  });
  for (let day = 0; day < 28; day++) {
    svg += `<rect data-action="day:${day}" style="cursor:pointer" x="${toX(day) - 12}" y="0" height="172" width="24" fill="#17896c" opacity="${state.day === day ? 0.09 : 0}"><title>Day ${day + 1} · ${series.map(([name, values]) => name + " " + formatNumber(values[day])).join(" · ")}</title></rect>`;
  }
  return `<div class="chart"><svg viewBox="0 0 740 198">${svg}</svg>${legend([...series.map(([name, _values, color]) => [name, color]), ...bands.map(([name, color]) => [name, color])])}</div>`;
}

export const segments = (action, labels, selected) =>
  '<div class="segments">' +
  labels.map((label, k) => button(action + ":" + k, label, k === selected ? "selected" : "")).join("") +
  "</div>";

export const daySelect = () =>
  `<select aria-label="Selected day" data-calendar>${options(DAY_LABELS, state.day)}</select>`;
