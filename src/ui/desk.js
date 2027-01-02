import {
  CUSTOMER_NAMES,
  DISPATCH_RULES,
  ELEMENT_NAMES,
  LINE_NAMES,
  MATERIALS,
  MATERIAL_CODES,
  MATERIAL_NAMES,
  MEDICINES,
  ONE,
  SCENARIO_NAMES,
  UNITS,
  versionText,
} from "../engine/catalog.js";
import { onlySource } from "../engine/masterdata.js";
import { bufferZones } from "../engine/planning.js";
import { byLevel, dayCode, formatNumber, isBought, isToOrder, salesAt } from "../engine/util.js";
import { checkWeeks } from "../engine/master.js";
import { ICONS } from "./icons.js";
import { button, byId, fieldsEl, keepFocus, options } from "./dom.js";
import { customerName } from "./customers.js";
import { missingIfReleased } from "./missing.js";
import {
  DAY,
  DAY_LABELS,
  STORE_NAMES,
  clock,
  duration,
  oneDecimal,
  pad2,
  timestamp,
  quantity,
} from "./format.js";
import { postingList } from "./postings.js";
import { isManual, lineNames, materialNames, openProposals, sameData, state, storesOf } from "./state.js";
import {
  DIVIDER,
  checkboxField,
  demandSummary,
  field,
  note,
  numberField,
  pair,
  pane,
  section,
  segmentField,
  selectField,
  statRow,
  table,
  tableRow,
  roomNote,
  speedNote,
} from "./parts.js";
import { downHours, siteDecision, storeLabel } from "./dock.js";
import { stockPlot } from "./plots.js";
import { heckle } from "./chaos.js";
import { checkRipple } from "./ripple.js";
import { showSetup } from "./setup.js";
import { hideToast } from "./dialogs.js";
import { lineStatus, refreshLive } from "./playback.js";

const KINDS = ["Finished product", "Semi-finished", "Semi-finished"];
const kindOf = (material) =>
  KINDS[MATERIALS[material].level] ?? (MATERIALS[material].whole ? "Packaging" : "Raw material");
const CAPACITY_NAMES = ["Warehouse capacity", "Vial buffer capacity", "Tank capacity", "Store capacity"];
const CAPACITY_STEPS = [10, 60, 20, 100];
/** The capacity of one store. With two products, the label says whose store it is. */
const capacityField = (material) =>
  numberField(
    MATERIALS[material].level < 3 && storesOf(2 - MATERIALS[material].level).length > 1
      ? MATERIALS[material].medicine + " · " + CAPACITY_NAMES[MATERIALS[material].level].toLowerCase()
      : CAPACITY_NAMES[MATERIALS[material].level],
    "limits." + material,
    UNITS[material],
    1,
    1,
    99999,
    "",
    CAPACITY_STEPS[MATERIALS[material].level],
  ) + roomNote(material, state.draft);

/** Cap and liquid of each medicine in the pictures below. */
const TINTS = { Antibiotic: ["#f0862e", "#ffc27a"], Vitamin: ["#e0c100", "#fbee8c"] };

/** The planning strategy of a product that MRP plans by its demand. */
function strategyField(path, mat) {
  const own = isToOrder(mat) ? mat.strategy : "40";
  const choice = ([value, label]) =>
    button(`pick:${path}:${value}`, `${value} · ${label}`, own === value ? "selected" : "");
  const choices = [
    ["40", "Make to stock"],
    ["50", "Assemble to order"],
    ["20", "Make to order"],
  ];
  const orders =
    "Each customer order is planned on its own, lot for lot, and only its own packs can ship it. " +
    "The safety stock, the lot rules and the packs in stock on day 1 do not count";
  const text = {
    20: orders + ", and neither does the forecast.",
    50: orders + ". The forecast orders the parts only: it is never packed.",
  }[own];
  return (
    field("Planning strategy", `<div class="segments">${choices.map(choice).join("")}</div>`) +
    (text ? note(text) : "")
  );
}

/** A small picture of a material: pack, vial, tank of bulk, container of broth, empty vial or carton. */
export function materialArt(material) {
  const { level, unit, medicine } = MATERIALS[material];
  const [cap, liquid] = TINTS[medicine] ?? [];
  const vial = (x, y) =>
    `<g transform="translate(${x} ${y})">` +
    '<path d="M3.6 5h4.8v2.8q3.6 1 3.6 4V24q0 2-2 2H2q-2 0-2-2V11.8q0-3 3.6-4Z" fill="#e2f1f6" stroke="#3b6272" stroke-opacity=".3"/>' +
    (medicine
      ? `<path d="M.5 19h11v5q0 1.5-1.5 1.5H2Q.5 25.5.5 24Z" fill="${liquid}"/><path d="M.5 13h11v7.5H.5Z" fill="#fff"/><path d="M.5 17.5h11V20H.5Z" fill="${cap}"/><path d="M2.7 2.8h6.6v2.8H2.7Z" fill="#9fb2ba"/><rect x="2.3" width="7.4" height="3.2" rx="1" fill="${cap}"/>`
      : "") +
    "</g>";
  const pictures = {
    pack: () =>
      vial(7, 5) +
      vial(18, 3) +
      vial(29, 6) +
      vial(3, 10) +
      vial(15, 9) +
      vial(27, 10) +
      `<path d="m30 28 12-4v14l-12 5Z" fill="#cbdbe3"/><path d="m3 25 27 3v15L3 39Z" fill="#fff"/><path d="m3 34 27 3.5V43L3 39Z" fill="${cap}"/><path d="m30 37.5 12-4.3V38l-12 5Z" fill="${cap}" opacity=".7"/><path d="M12 27.5h2.5v2h2V32h-2v2H12v-2h-2v-2.5h2Z" fill="#16866d"/>`,
    vial: () => `<g transform="scale(1.35)">${vial(12, 4.5)}</g>`,
    tank: () =>
      '<path d="M14 36v7M34 36v7" stroke="#638795" stroke-width="3"/><path d="M10 14q0-8 14-8t14 8v20q0 5-14 5t-14-5Z" fill="#c9d9e0"/><path d="M10 14q0-8 14-8v33q-14 0-14-5Z" fill="#e3edf1"/><rect x="21" y="3" width="6" height="4" rx="1" fill="#638795"/><rect x="17" y="14" width="14" height="19" rx="2" fill="#fff"/>' +
      `<path d="M17 21h14v10q0 2-2 2H19q-2 0-2-2Z" fill="${cap}"/><path d="M17 21h14v3H17Z" fill="${liquid}"/>`,
    drum: () =>
      '<path d="M9 11v27q0 4 15 4t15-4V11Z" fill="#dbe6eb"/><ellipse cx="24" cy="11" rx="15" ry="4.5" fill="#f4f8fa" stroke="#aac7cc"/><ellipse cx="24" cy="10" rx="4" ry="1.6" fill="#638795"/>' +
      `<path d="M9 19q15 5 30 0v13q-15 5-30 0Z" fill="${liquid}"/><g fill="#fff" stroke="${cap}"><circle cx="18" cy="28" r="2.6"/><circle cx="25" cy="25" r="1.9"/><circle cx="31" cy="29" r="2.3"/><circle cx="24.5" cy="32" r="1.4"/></g>`,
    carton: () =>
      '<path d="M5 14 24 6l19 8v22l-19 8-19-8Z" fill="#fff"/><path d="m24 22 19-8v22l-19 8Z" fill="#cbdbe3"/><path d="m5 14 19-8 19 8-19 8Z" fill="#eef4f7" stroke="#cbdbe3"/>' +
      `<path d="m5 28 19 8v5L5 33Z" fill="${cap}"/><path d="m24 36 19-8v5l-19 8Z" fill="${cap}" opacity=".7"/>`,
  };
  const kind = ["pack", "vial", "tank"][level] ?? { L: "drum", vials: "vial", pcs: "carton" }[unit];
  return `<span class="art"><svg viewBox="0 0 48 48">${pictures[kind]()}</svg></span>`;
}

export const materialCard = (material, asChoice = false) =>
  button(
    asChoice ? "choose:" + material : "materials",
    materialArt(material) +
      `<span><strong>${MATERIAL_NAMES[material]}</strong><small>${MATERIAL_CODES[material]} · ${asChoice ? UNITS[material] : kindOf(material)}</small></span>` +
      (asChoice ? (state.material === material ? ICONS.Check : "") : ICONS.ChevronDown),
    "material " + (asChoice && material === state.material ? "selected" : ""),
  );

export function validityFields(path) {
  return pair(
    selectField("Valid from", path + ".from", DAY_LABELS),
    selectField("Valid to", path + ".to", DAY_LABELS),
  );
}

/** The master schedule: a quantity per week, and what it does to stock and to the lines. */
function masterFields(path, unit) {
  const week = (k) =>
    numberField("Week " + (k + 1), path + "weeks." + k, unit, 1, 0, 99999, k ? "" : "m0", 10);
  return (
    pair(week(0), week(1)) +
    pair(week(2), week(3)) +
    pair(
      button("weeks:follow", "Follow demand", "secondary wide"),
      button("weeks:level", "Same every week", "secondary wide"),
    ) +
    '<div id="weekCheck">' +
    weekCheck() +
    "</div>"
  );
}

export function weekCheck() {
  let weeks;
  try {
    weeks = checkWeeks(state.draft, state.material);
  } catch (error) {
    return note(error.message);
  }
  const warn = (bad, text) => (bad ? '<b class="bad">' + text + "</b>" : text);
  const rows = weeks.map(({ demand, made, lowest, end, hours }, k) =>
    tableRow([
      k + 1,
      formatNumber(demand),
      formatNumber(made),
      warn(lowest < 0, formatNumber(end)),
      ...hours.map(({ planned, open }) =>
        warn(
          planned > open + 0.05,
          open ? Math.round((planned / open) * 100) + "%" : planned ? "Closed" : "—",
        ),
      ),
    ]),
  );
  const short = weeks.flatMap(({ lowest }, k) => (lowest < 0 ? [k + 1] : []));
  const over = lineNames().flatMap((name, line) => {
    const list = weeks.flatMap(({ hours }, k) =>
      hours[line].planned > hours[line].open + 0.05 ? [k + 1] : [],
    );
    return list.length ? [name + " needs more hours than it has in week " + list.join(", ") + "."] : [];
  });
  return (
    table(
      ["Week", "Need", "Make", "Stock", ...["Purify", "Fill", "Pack", "Hand"].slice(0, lineNames().length)],
      rows,
    ).replace("<table>", '<table class="weeks">') +
    note(
      [
        ...(short.length ? ["The plan runs short of packs in week " + short.join(", ") + "."] : []),
        ...over,
      ].join(" ") || "The plan covers demand and fits the hours of every line.",
    ) +
    note("Plan from day 1. Hours include every product. A week is frozen once it has begun.")
  );
}

/** The three zones of a buffer as they are in the draft, and where the plan stood this morning. */
export function bufferBar() {
  const { material, day, run, draft } = state;
  const { red, yellow, green } = bufferZones(draft.mats[material]);
  const unit = UNITS[material];
  const top = red + yellow + green;
  const morning = run.buffers?.find((entry) => entry.m === material && entry.d === day);
  const zone = (name, q) => `<i class="${name}" style="flex-grow:${q}"></i>`;
  const at = morning && Math.max(0, Math.min(100, (100 * morning.flow) / top));
  const limit = draft.limits[material];
  return (
    `<div class="zones" role="img" aria-label="Red ${formatNumber(red)}, yellow ${formatNumber(yellow)}, green ${formatNumber(green)} ${unit}">` +
    zone("red", red) +
    zone("yellow", yellow) +
    zone("green", green) +
    (morning ? `<u style="left:${at.toFixed(1)}%"></u>` : "") +
    "</div>" +
    statRow("Red · reserve", formatNumber(red)) +
    statRow("Yellow · delivery time", formatNumber(yellow)) +
    statRow("Green · order size", formatNumber(green)) +
    note(
      morning
        ? `Flow on the morning of ${dayCode(day)}: ${formatNumber(Math.round(morning.flow))} ${unit}. That is stock ${formatNumber(Math.round(morning.onHand))} plus on order ${formatNumber(Math.round(morning.open))} minus needs ${formatNumber(Math.round(morning.demand))}. ` +
            (morning.flow <= morning.red + morning.yellow
              ? `At or below ${formatNumber(morning.red + morning.yellow)}, so the plan orders.`
              : `Above ${formatNumber(morning.red + morning.yellow)}, so nothing is ordered.`)
        : `The plan orders at ${formatNumber(red + yellow)} or less, up to ${formatNumber(top)}. Plan production to use it.`,
    ) +
    (limit != null && top > limit
      ? `<p class="blocked-text">Up to ${formatNumber(top)} ${unit}, the store holds ${formatNumber(limit)}. Some will wait in the yard.</p>`
      : "")
  );
}

const bufferFields = (path, unit) =>
  pair(
    numberField("Average use per day", path + "use", unit, 0.1, 0.1, 99999, "buffer", 10),
    field("From the plan", button("suggestUse", "Suggest", "secondary wide")),
  ) +
  pair(
    numberField("Lead time factor", path + "factor", "", 0.1, 0.1, 2),
    numberField("Extra for ups and downs", path + "spread", "", 0.1, 0, 2),
  ) +
  numberField("Days between orders", path + "cycle", "days", 1, 1, 14) +
  '<div id="bufferBar">' +
  bufferBar() +
  "</div>";

export function materialTab() {
  const mat = state.draft.mats[state.material];
  const path = "mats." + state.material + ".";
  const unit = UNITS[state.material];
  const bought = isBought(mat);
  let html =
    materialCard(state.material) +
    button("store:" + state.material, "", "stockLink").replace(
      'class="stockLink"',
      'id="liveStock" class="stockLink"',
    );
  if (state.material === 1 && state.scene === 0 && !bought) {
    html += button(
      "demo",
      ICONS.CirclePlay +
        (mat.lot === "FX" && mat.size === 1440 ? " Replay 1,440-vial lot" : " Try a 1,440-vial lot"),
      "trial",
      "Set FX to 1,440 vials, plan production and replay the buildup",
    );
  }
  const { finished } = MATERIALS[state.material];
  const canBuffer = MATERIALS[state.material].level === 3 && mat.source === "F";
  const types = [
    ["PD", "PD · Demand"],
    ["VB", "VB · Reorder"],
    ...(finished ? [["M0", "M0 · Master plan"]] : []),
    ...(mat.mrp === "DD" || (state.draft.world && canBuffer) ? [["DD", "DD · Buffer"]] : []),
  ];
  html += segmentField(
    "MRP type",
    path + "mrp",
    types.map(([, name]) => name),
    types.map(([type]) => type),
    "mrp",
  );
  if (mat.mrp === "DD") {
    html += bufferFields(path + "buffer.", unit);
  }
  if (mat.mrp === "M0") {
    html += masterFields(path, unit);
  }
  if (mat.mrp === "VB") {
    html += numberField("Reorder point", path + "rop", unit, 1, 1, 99999, "", 50);
  }
  if (finished && mat.mrp === "PD") {
    html += strategyField(path + "strategy", mat);
  }
  const isDemand = mat.mrp === "PD";
  const lots = [
    ["EX", "EX · Lot-for-lot"],
    ["FX", "FX · Fixed"],
    ...(isDemand
      ? [
          ["WB", "WB · Weekly"],
          ["MB", "MB · Monthly"],
        ]
      : []),
  ];
  html += segmentField(
    "Lot size",
    path + "lot",
    lots.map(([, name]) => name),
    lots.map(([lot]) => lot),
    "lot",
  );
  if (mat.lot === "FX") {
    html += numberField("Fixed lot size", path + "size", unit, 1, 1, 99999, "", 10);
  } else if (mat.mrp !== "M0" && !(state.draft.quality && MATERIALS[state.material].level === 2 && !bought)) {
    // Bulk has its own limits, those of its tank and batches.
    html +=
      pair(
        numberField("Smallest lot", path + "least", unit, 1, 0, 99999, "limits", 10),
        numberField("Largest lot", path + "most", unit, 1, 0, 99999, "", 10),
      ) + numberField("Rounding value", path + "round", unit, 1, 0, 99999, "", 10);
  }
  const sources = ["E · In-house production", "F · External procurement", "X · Both procurement types"];
  html +=
    mat.source === onlySource(state.material) // a game from before may still have another one
      ? field(
          "Procurement type",
          note(
            finished
              ? sources[0] + ". A finished product cannot be bought."
              : sources[1] + ". A raw material is always bought.",
          ),
          "source",
        )
      : selectField("Procurement type", path + "source", sources, "source", ["E", "F", "X"]);
  if (mat.source === "X") {
    html += checkboxField("Prefer external procurement", path + "buy");
  }
  if (STORE_NAMES[state.material] || state.draft.site) {
    html += capacityField(state.material);
  }
  if (!byLevel(mat)) {
    html += numberField("Safety stock", path + "ss", unit, 1, 0, 99999, "ss", 10);
    if (isDemand) {
      html += pair(
        numberField("Safety time", path + "early", "workdays", 1, 0, 10, "early"),
        numberField("Time fence", path + "fence", "workdays", 1, 0, 20, "fence"),
      );
    }
    if (finished) {
      html += pair(
        numberField("Forecast, earlier", path + "back", "days", 1, 0, 27, "window"),
        numberField("Forecast, later", path + "ahead", "days", 1, 0, 27),
      );
    }
  }
  if (bought) {
    html += numberField("Planned delivery time", path + "lead", "calendar days", 1, 0, 60, "pir");
  } else {
    html += numberField("In-house production time", path + "make", "workdays", 1, 0, 28, "lead");
    html += selectField(
      "Scheduling",
      path + "schedule",
      ["Basic · Production time", "Recipe · Phase times"],
      "lead",
      ["Basic", "Routing"],
    );
    if (mat.schedule === "Routing") {
      html += note("The times of the recipe override the basic production time.");
    }
  }
  let stockFields = pair(
    numberField("Unrestricted", path + "stock", unit, 1, 0, 99999, "", 50),
    numberField("In quality", path + "quality", unit, 1, 0, 99999, "", 50),
  );
  stockFields += selectField("Quality release", path + "release", [...DAY_LABELS, "Keep on hold"]);
  stockFields +=
    note("Opening on hand · " + formatNumber(mat.stock + mat.quality) + " " + unit) +
    button("ledger:" + state.material, ICONS.ChartLine + " Stock history", "link wide");
  html += '<div class="fold">' + section("stock", "Stock & quality", "Warehouse", stockFields);
  if (bought) {
    let sourceFields = selectField(
      "Source list",
      path + "allocation",
      ["Fixed · Supplier A", "Fixed · Supplier B", "Quota arrangement"],
      "pir",
      ["A", "B", "Split"],
    );
    if (mat.allocation === "Split") {
      sourceFields +=
        numberField("Supplier A quota", path + "quota", "%", 1, 0, 100, "", 5) +
        note("Supplier B receives " + (100 - mat.quota) + "%.");
    }
    sourceFields += checkboxField("Use vendor lead times", path + "usePIR");
    sourceFields += note(
      "A blocked or expired source is skipped. A single valid source takes the full order.",
    );
    for (let k = 0; k < 2; k++) {
      const vendorPath = path + "vendors." + k;
      sourceFields +=
        DIVIDER +
        "<h3>Supplier " +
        (k ? "B" : "A") +
        "</h3>" +
        checkboxField("Approved source", vendorPath + ".allowed") +
        validityFields(vendorPath) +
        pair(
          numberField("Price", vendorPath + ".price", "€ / unit", 0.01, 0, 9999),
          numberField("PIR lead", "" + vendorPath + ".lead", "days", 1, 0, 60),
        ) +
        numberField("Unexpected delay", vendorPath + ".delay", "calendar days", 1, 0, 60);
    }
    html += section("source", "Suppliers & quotas", "Truck", sourceFields);
  } else {
    const version = mat.versions[mat.version];
    const versionPath = path + "versions." + mat.version;
    let recipe =
      checkboxField("MRP chooses the version by date and lot size", path + "anyVersion") +
      selectField(
        mat.anyVersion ? "Version on the screen" : "Production version",
        path + "version",
        [versionText(0), versionText(1)],
        "bom",
      ) +
      speedNote(state.draft) +
      validityFields(versionPath);
    recipe += pair(
      numberField("Minimum lot", versionPath + ".min", "", 1, 1, 999999),
      numberField("Maximum lot", versionPath + ".max", "", 1, 1, 999999),
    );
    recipe += DIVIDER + "<h3>Bill of materials</h3>" + note("Quantity per " + ONE[unit] + ".");
    if (!version.bom.length) {
      recipe += note("The inputs of this operation are not tracked.");
    }
    recipe += version.bom
      .map((item, k) =>
        numberField(
          MATERIAL_NAMES[item.m],
          versionPath + ".bom." + k + ".q",
          UNITS[item.m],
          MATERIALS[item.m].whole ? 1 : 0.01,
          0,
          100,
          "",
          MATERIALS[item.m].whole ? 1 : 0.05,
        ),
      )
      .join("");
    recipe += DIVIDER + "<h3>Master recipe</h3>";
    recipe += version.ops
      .map((op, k) => {
        const opPath = versionPath + ".ops." + k;
        return (
          selectField("Operation " + (k + 1), opPath + ".line", lineNames()) +
          numberField("Run rate", opPath + ".rate", unit + " / hr", 1, 1, 20000, "", 5) +
          pair(
            numberField("Setup", opPath + ".setup", "hours", 0.25, 0, 40),
            numberField("Wait", opPath + ".wait", "hours", 0.25, 0, 96),
          ) +
          (op.alt
            ? pair(
                numberField(
                  LINE_NAMES[op.alt.line],
                  opPath + ".alt.rate",
                  unit + " / hr",
                  1,
                  1,
                  20000,
                  "",
                  5,
                ),
                numberField("Setup there", opPath + ".alt.setup", "hours", 0.25, 0, 40),
              )
            : "") +
          (version.ops.length > 1 ? button("delOp:" + k, "Remove operation", "link bad wide") : "")
        );
      })
      .join("");
    if (version.ops.length < 4) {
      recipe += button("addOp", ICONS.Plus + " Add operation", "secondary wide");
    }
    html += section("recipe", "BOM & recipe", "Network", recipe);
  }
  return (
    html +
    section(
      "calc",
      "Planning details",
      "ClipboardList",
      note(
        "The last run generated " +
          state.run.plan.filter((order) => !order.fixed && order.m === state.material).length +
          " proposals for this material.",
      ) + button("ledger:" + state.material, "View requirements & receipts", "secondary wide"),
    ) +
    "</div>"
  );
}

/** In a world: the customer orders that have come in by now, the newest first. Redrawn with the clock. */
export function customerOrders() {
  const { customers } = state.config;
  const orders = salesAt(state.run, state.time).filter(
    ({ m, known }) => known !== undefined && (state.orderFilter < 0 || m === state.orderFilter),
  );
  return table(
    ["Order", "Came in", "Due", "Packs"],
    orders
      .sort((a, b) => b.known - a.known || a.d - b.d)
      .map(({ id, known, m, d, q, c }) =>
        tableRow([
          `<b>${id}</b><br><small>${customers ? customerName({ c }) + ", " + MATERIALS[m].medicine.toLowerCase() : MATERIALS[m].medicine}</small>`,
          timestamp(known).slice(0, -3),
          dayCode(d),
          formatNumber(q),
        ]),
      ),
    "None so far.",
  );
}

export function ordersTab() {
  const { customers } = state.draft;
  const rows = state.draft.orders
    .map((order, index) => ({ ...order, i: index }))
    .filter(
      (order) =>
        (state.orderTab === 0 ? order.type < 3 : order.type >= 3) &&
        (state.orderFilter < 0 || order.m === state.orderFilter),
    )
    .sort((a, b) => a.d - b.d);
  return (
    `<div class="segments">${["Demand", "Receipts"].map((label, kind) => button("otype:" + kind, label, kind === state.orderTab ? "selected" : "")).join("")}</div>
 <div class="field"><select aria-label="Filter orders by material" data-filter="1">${options(["All materials", ...materialNames()], state.orderFilter + 1)}</select></div>` +
    '<div class="duo stacked">' +
    button("new", ICONS.Plus + " Add " + (state.orderTab ? "receipt" : "demand"), "secondary") +
    button("importData", ICONS.Upload + " Import a table", "secondary") +
    "</div>" +
    (state.config.world ? button("months", ICONS.ClipboardList + " Month plan", "secondary wide") : "") +
    note(
      state.orderTab
        ? "Locked receipts survive each run. Manage generated proposals in the ledger."
        : "Sales consume same-day forecasts first, then those within the window set per product. Reservations set aside free stock.",
    ) +
    (rows
      .map((order) =>
        button(
          "edit:" + order.i,
          `<div><div class="row">${order.type >= 3 ? (order.locked ? ICONS.LockKeyhole : ICONS.LockKeyholeOpen) : ""}${ELEMENT_NAMES[order.type]}</div><small>${MATERIAL_NAMES[order.m]}${customers && order.type === 0 ? " · " + customerName(order) : ""}${order.id ? " · " + order.id : ""}</small></div><div class="right">${quantity(order.m, order.q)}<small>${order.type >= 3 && !order.locked ? "Replan · " : ""}${dayCode(order.d)}</small></div>`,
          "listitem",
        ),
      )
      .join("") || pane("No entries match this filter.")) +
    (state.config.world && !state.orderTab
      ? DIVIDER +
        "<h3>Orders that have come in</h3>" +
        note("Customers order a few days ahead. Each order appears here when it comes in.") +
        '<div id="customerOrders">' +
        customerOrders() +
        "</div>"
      : "")
  );
}

/** What the future is drawn from. Any change draws it again; see writeDraft() in actions.js. */
function futureFields() {
  const { dial } = state.draft.world;
  const path = "world.dial.";
  return section(
    "future",
    "Future " + state.draft.world.seed,
    "CalendarDays",
    pair(
      numberField("Future", "world.seed", "", 1, 1, 9999, "world"),
      field("Another one", button("nextFuture", "Next future", "secondary wide")),
    ) +
      note("A new future needs a run from day 1. The same number always brings the same events.") +
      DIVIDER +
      "<h3>Customers</h3>" +
      pair(
        numberField("One order differs by up to", path + "swing", "%", 1, 0, 90, "", 5),
        numberField("All orders differ by up to", path + "level", "%", 1, 0, 50, "", 5),
      ) +
      pair(
        numberField("Shortest notice", path + "notice.0", "days", 1, 0, 27),
        numberField("Longest notice", path + "notice.1", "days", 1, 0, 27),
      ) +
      DIVIDER +
      "<h3>Suppliers that stop</h3>" +
      field(
        "Materials",
        '<div class="segments">' +
          materialNames()
            .flatMap((name, m) =>
              MATERIALS[m].level === 3
                ? [button("gapOf:" + m, name, dial.gapOf.includes(m) ? "selected" : "")]
                : [],
            )
            .join("") +
          "</div>",
      ) +
      pair(
        numberField("Supplier A stops", path + "gapChance.0", "% a week", 1, 0, 100, "", 5),
        numberField("Supplier B stops", path + "gapChance.1", "% a week", 1, 0, 100, "", 5),
      ) +
      pair(
        numberField("Shortest stop", path + "gapDays.0", "days", 1, 1, 14),
        numberField("Longest stop", path + "gapDays.1", "days", 1, 1, 14),
      ) +
      selectField("Not before", path + "gapFrom", ["Week 1", "Week 2", "Week 3", "Week 4"]) +
      DIVIDER +
      "<h3>Breakdowns and trucks</h3>" +
      pair(
        numberField("Breakdowns", path + "stops", "", 1, 0, 5),
        numberField("Trucks that do not come", path + "missed", "", 1, 0, 5),
      ),
  );
}

const HOURS = Array.from({ length: 25 }, (_, hour) => pad2(hour) + ":00");
/** [field, name, unit, step of the buttons] */
const RATES = [
  ["wage", "Person", "€ / hour", 1],
  ["kwh", "Energy", "€ / kWh", 0.05],
  ["kw", "Connection", "€ / kW, day", 1],
  ["forklift", "Forklift", "€ / day", 10],
  ["team", "Technician", "€ / day", 10],
  ["repair", "Repair", "€ each", 10],
  ["service", "Service", "€ each", 10],
  ["truck", "Truck", "€ each", 10],
  ["extra", "Second truck", "€ each", 10],
  ["room", "Rented place", "€ / day", 0.01],
  ["hold", "Pack in stock", "€ / day", 0.01],
  ["late", "Late pack", "€ / day", 0.1],
  ["missing", "Missing pack", "€ each", 1],
  ["returned", "Returned pack", "€ each", 1],
];

/** With a dock: the days on which the regular truck stays away, four weeks of Monday to Friday. */
function missedField() {
  const { missed } = state.draft.site.pickup;
  const days = DAY_LABELS.flatMap((label, d) => {
    if (d % 7 > 4) {
      return [];
    }
    const isMissed = missed.includes(d);
    const title = `${label}: ${isMissed ? "no truck" : "the truck comes"}`;
    return [button("missed:" + d, dayCode(d), isMissed ? "selected" : "", title)];
  });
  return field(
    "Days without a truck",
    `<div class="missdays" role="group" aria-label="Days without a truck">${days.join("")}</div>`,
  );
}

/** With customers: who gets packs first, and what each one pays and asks. */
function customerFields() {
  const { customers, orders } = state.draft;
  if (!customers) {
    return "";
  }
  const number = (name, path, unit, step, min, max, jump) =>
    numberField(name, path, unit, step, min, max, "", jump);
  const mine = (c) => orders.filter((line) => line.type === 0 && (line.c ?? 0) === c).length;
  return section(
    "customerFields",
    "Customers",
    "Tags",
    "<h3>Who gets packs first?</h3>" +
      customers
        .map((_, c) =>
          selectField(CUSTOMER_NAMES[c], "site.rank." + c, ["First", "Second", "Third"], "", ["1", "2", "3"]),
        )
        .join("") +
      note("Customers with the same turn are served by due day. The turn can change with Replan.") +
      DIVIDER +
      customers
        .map(
          ({ price }, c) =>
            `<h3>${CUSTOMER_NAMES[c]}</h3>` +
            Object.keys(price)
              .map((m) =>
                number(
                  "Price, " + MATERIALS[m].medicine.toLowerCase(),
                  `customers.${c}.price.${m}`,
                  "€ / pack",
                  0.01,
                  0,
                  9999,
                  1,
                ),
              )
              .join("") +
            pair(
              number("Late pack", `customers.${c}.late`, "€ / day", 0.01, 0, 9999, 0.5),
              number("Missing pack", `customers.${c}.missing`, "€ each", 0.01, 0, 9999, 1),
            ) +
            (mine(c) ? note(`${mine(c)} orders entered by hand.`) : ""),
        )
        .join(DIVIDER) +
      note("Prices and fees need a new plan from day 1. Missing pack: not delivered by the end of D28."),
  );
}

/** With a dock: what the player can change about it, the technicians, the power and the prices. */
function siteFields() {
  const { line } = state;
  const at = (path) => "site." + path;
  const number = (name, path, unit, step, min, max, jump) =>
    numberField(name, at(path), unit, step, min, max, "", jump);
  const { customers } = state.draft;
  const rates = RATES.filter(([key]) => !customers || !["late", "missing"].includes(key)).map(
    ([key, name, unit, jump]) => number(name, "rates." + key, unit, 0.01, 0, 9999, jump),
  );
  return (
    customerFields() +
    section(
      "siteFields",
      "Dock, repair, power",
      "Truck",
      pair(
        number("Forklifts", "forklifts", "units", 1, 1, 4),
        number("Technicians", "repair.teams", "people", 1, 0, 4),
      ) +
        note("These two can change with Replan. Everything below needs a new plan from day 1.") +
        `<h3>${LINE_NAMES[line]}</h3>` +
        pair(
          number("Repair after", "repair.after." + line, "h running", 1, 0, 999, 5),
          number("Power it needs", "power.needs." + line, "kW", 1, 0, 9999, 5),
        ) +
        note("0 running hours: this line never needs a repair.") +
        "<h3>All lines</h3>" +
        pair(
          number("A repair takes", "repair.hours", "hours", 0.5, 0.5, 48),
          number("A service takes", "repair.service", "hours", 0.5, 0.5, 48),
        ) +
        number("Power for all lines together", "power.limit", "kW", 1, 1, 9999, 5) +
        "<h3>Customer trucks</h3>" +
        pair(
          selectField("Truck comes at", at("pickup.come"), HOURS.slice(0, 24)),
          selectField("Second truck at", at("pickup.extra"), HOURS.slice(0, 24)),
        ) +
        pair(
          number("Stays", "pickup.stay", "hours", 0.5, 0.5, 6),
          number("Takes at most", "pickup.room", "pallets", 1, 1, 24),
        ) +
        missedField() +
        pair(
          number("Drive", "delivery.drive", "hours", 0.5, 0, 24),
          number("Accepted early", "delivery.early", "days", 1, 0, 7),
        ) +
        pair(
          number("Pallets sent back", "returns.every", "one in", 1, 0, 999),
          number("Back after", "returns.days", "days", 1, 1, 14),
        ) +
        note("0 means that no pallet is sent back.") +
        "<h3>Dock</h3>" +
        pair(
          number("Dock places", "lanes", "pallets", 1, 1, 24),
          number("Forklift move", "minutes", "minutes", 1, 1, 60),
        ) +
        pair(
          selectField("Opens at", at("hours.0"), HOURS.slice(0, 24)),
          selectField("Closes at", at("hours.1"), HOURS),
        ),
    ) +
    section(
      "rates",
      "Prices",
      "Wallet",
      rates.map((_, k) => (k % 2 ? "" : pair(rates[k], rates[k + 1]))).join("") +
        note(
          "Connection: for each kW of the power limit. " +
            (customers ? "" : "Missing pack: not delivered by the end of D28. ") +
            "Prices change the bill, not what the plant does. They need a new plan from day 1.",
        ),
    )
  );
}

export function linesTab() {
  const stats = state.run.snap[state.day].lines[state.line];
  const path = "shifts." + state.line + ".";
  const shift = state.draft.shifts[state.line];
  const unusedShortage = stats.wait[0];
  let html =
    '<div class="segments">' +
    lineNames()
      .map((name, k) => button("line:" + k, name, state.line === k ? "selected" : ""))
      .join("") +
    "</div>";
  html += '<div id="watchLine" class="pane">' + lineStatus(state.line) + "</div>";
  if (!state.view) {
    html += button(
      "focus:" + state.line,
      ICONS.ZoomIn + " Focus on " + LINE_NAMES[state.line].toLowerCase(),
      "link wide",
    );
  }
  html += storesOf(state.line)
    .map(
      (store) =>
        '<div class="intrashift"><div class="row"><b>' +
        storeLabel(store, state.config.site) +
        "</b><small>Red · blocked</small></div>" +
        stockPlot(store) +
        "</div>",
    )
    .join("");
  html += pane(
    "<h3>Day " +
      (state.day + 1) +
      " totals</h3>" +
      statRow("Planned load", oneDecimal(state.run.load[state.line][state.day]) + " h") +
      statRow("Worked incl. setup", oneDecimal(stats.used) + " / " + stats.cap + " h") +
      statRow("Blocked", duration(stats.blocked * 3600)) +
      statRow("Starved", duration(stats.starved * 3600)) +
      (state.config.site
        ? statRow(
            "Repair and service",
            duration(downHours(state.run, state.line, state.day, state.time) * 3600),
          ) + statRow("Without power", duration(stats.noPower * 3600))
        : "") +
      (stats.blocked > 1e-5 ? button("replayLine:" + state.line, "Replay a blockage", "link wide") : ""),
  );
  html += storesOf(state.line).map(capacityField).join("");
  html +=
    numberField("Capacity per day", path + "hours", "hours", 0.5, 1, 24) +
    checkboxField("Run on weekends", path + "weekend");
  html += selectField("Maintenance starts", path + "out", ["No shutdown", ...DAY_LABELS], "", [
    "-1",
    ...DAY_LABELS.map((_, day) => String(day)),
  ]);
  if (shift.out >= 0) {
    html += numberField("Shutdown length", path + "span", "days", 1, 1, 28);
  }
  const { plant, quality } = state.draft;
  if (plant) {
    const { line } = state;
    html += section(
      "plant",
      "Crew and cleaning",
      "SlidersHorizontal",
      numberField("People this line needs", "plant.needs." + line, "people", 1, 0, 20) +
        pair(
          numberField("Crew on site", "plant.crew", "people", 1, 1, 60),
          numberField("Cleaning units", "plant.cleaners", "units", 1, 1, 4),
        ) +
        MEDICINES.flatMap((from, a) =>
          MEDICINES.flatMap((to, b) =>
            a === b && !quality
              ? []
              : [
                  numberField(
                    a === b
                      ? `Cleaning between two ${from.toLowerCase()} jobs`
                      : `Cleaning ${from.toLowerCase()} to ${to.toLowerCase()}`,
                    `plant.clean.${line}.${a}.${b}`,
                    "hours",
                    0.25,
                    0,
                    24,
                  ),
                ],
          ),
        ).join("") +
        note(
          "A line takes its people when it can work and frees them when it is stuck, idle or closed. Cleaning also needs a cleaning unit.",
        ),
    );
  }
  if (quality && state.line < 2) {
    html += section(
      "quality",
      state.line ? "Vial inspection" : "Batches and testing",
      "ClipboardList",
      state.line
        ? pair(
            numberField("Rejects one in", "quality.rejectEvery", "vials", 1, 0, 100000),
            numberField("Component scrap", "quality.allowance", "%", 0.5, 0, 50),
          ) +
            note(
              "A rejected vial is made again and uses components and line time twice. 0 means no rejects. With component scrap the plan orders that much more of every component.",
            )
        : pair(
            numberField("Largest batch", "quality.most", "g", 10, 10, 9000, "", 10),
            numberField("Smallest batch", "quality.least", "g", 10, 10, 9000, "", 10),
          ) +
            pair(
              numberField("Test takes", "quality.hours", "hours", 0.5, 0, 96),
              numberField("Fails one in", "quality.failEvery", "batches", 1, 0, 1000),
            ) +
            selectField(
              "A failed batch",
              "quality.onFail",
              ["Is reworked", "Is scrapped", "Waits for me"],
              "",
              ["Rework", "Scrap", "Ask"],
            ) +
            numberField("Rework takes", "quality.reworkHours", "hours", 0.5, 0, 96) +
            note(
              "A batch fills a tank under quarantine. A batch larger than the free tank waits on its line.",
            ),
    );
  }
  if (state.draft.site) {
    html += siteFields();
  }
  if (state.draft.world) {
    html += futureFields();
  }
  html += DIVIDER + "<h3>Operations</h3>";
  state.draft.mats.forEach((mat, material) => {
    if (isBought(mat)) {
      return;
    }
    mat.versions[mat.version].ops.forEach((op, k) => {
      if (op.line === state.line) {
        html +=
          numberField(
            MATERIAL_NAMES[material] + " rate",
            "mats." + material + ".versions." + mat.version + ".ops." + k + ".rate",
            UNITS[material] + " / hr",
            1,
            1,
            20000,
            "",
            5,
          ) + button("recipe:" + material, "Edit setup & recipe", "link wide");
      }
    });
  });
  return html;
}

const DECISION_NAMES = {
  place: "Placed",
  move: "Moved",
  reject: "Rejected",
  replan: "Replanned",
  sequence: "Sequence set",
  dispatch: "Rule changed",
  close: "Closed early",
  issue: "Goods issue posted",
  confirm: "Confirmed",
  count: "Count ordered",
};
const BATCH_NAMES = {
  hold: "Batch on hold",
  release: "Batch released",
  rework: "Batch reworked",
  scrap: "Batch scrapped",
};

const lineItem = (action, title, detail, side) =>
  button(
    action,
    `<div>${title}<small>${detail}</small></div>${side ? '<div class="right">' + side + "</div>" : ""}`,
    "listitem",
  );

/** Proposals at the clock position. Redrawn when the clock passes a release. */
export function proposalList() {
  const today = Math.floor(state.time / DAY);
  const open = openProposals();
  const mine = open.filter(isManual);
  const due = mine.filter((order) => (order.release ?? order.d) <= today);
  const missing = missingIfReleased(due);
  const rows = (orders) =>
    orders
      .slice(0, 60)
      .map((order) => {
        const release = order.release ?? order.d;
        const lacks = missing.get(order.id);
        const detail =
          `${MATERIAL_NAMES[order.m]} · for ${demandSummary(order)}` +
          (lacks ? `<span class="lacks">Missing ${lacks}</span>` : "");
        const when = (order.ops ? "Release " : "Place ") + dayCode(release);
        return (
          '<div class="incident">' +
          lineItem(
            "order:" + order.no,
            order.no,
            detail,
            `${quantity(order.m, order.q)}<small class="${release < today ? "bad" : ""}">${when}</small>`,
          ) +
          (isManual(order)
            ? button(
                "place:" + order.no,
                ICONS.Check,
                "icon ok",
                (order.ops ? "Release " : "Place ") + order.no + " now",
              )
            : "") +
          "</div>"
        );
      })
      .join("") + (orders.length > 60 ? note("Showing the first 60 of " + orders.length + ".") : "");
  let html = "";
  if (mine.length) {
    html +=
      '<div class="duo stacked">' +
      (due.length
        ? button("placeDue", "Place & release due · " + due.length, "secondary")
        : '<button class="secondary" disabled>Nothing due yet</button>') +
      button("placeAll", "All open · " + mine.length, "secondary") +
      "</div>";
  }
  html += rows(mine);
  const automatic = open.filter((order) => !isManual(order));
  if (automatic.length) {
    html += section("autolist", "Placed automatically · " + automatic.length, "Clock3", rows(automatic));
  }
  return html || pane("No open proposals at this moment.");
}

export function releaseTab() {
  const choice = (label, key) =>
    field(
      label,
      '<div class="segments">' +
        ["Automatic", "By hand"]
          .map((name, k) =>
            button("manual:" + key + ":" + k, name, !!state.draft.manual[key] === !!k ? "selected" : ""),
          )
          .join("") +
        "</div>",
      { buy: "release", issue: "posting" }[key],
    );
  const log = state.decisions
    .map((decision, k) => {
      const orders = decision.orders ?? (decision.order ? [decision.order] : []);
      const what =
        orders.slice(0, 2).join(", ") + (orders.length > 2 ? " +" + (orders.length - 2) : "") ||
        (decision.type === "count"
          ? MATERIAL_NAMES[decision.m]
          : decision.type === "dispatch"
          ? DISPATCH_RULES[decision.rule]
          : decision.type === "sequence"
            ? LINE_NAMES[decision.line] + " · cleared"
            : "From the state at that time");
      const [title, detail] = siteDecision(decision) ?? [
        BATCH_NAMES[decision.action] ?? DECISION_NAMES[decision.type],
        what,
      ];
      return lineItem("goto:" + k, title, detail, `<small>${timestamp(decision.t)}</small>`);
    })
    .reverse();
  const checkpoints = state.checkpoints
    .map(
      (point, k) =>
        '<div class="incident">' +
        lineItem(
          "restorePoint:" + k,
          timestamp(point.t),
          SCENARIO_NAMES[point.opening.scene] +
            " · " +
            (point.decisions.length === 1 ? "1 decision" : point.decisions.length + " decisions") +
            " so far",
          "<small>Restore</small>",
        ) +
        button("deletePoint:" + k, ICONS.Trash2, "icon", "Delete this checkpoint") +
        "</div>",
    )
    .reverse();
  return (
    choice("Purchases", "buy") +
    choice("Process orders", "make") +
    choice("Goods issues", "issue") +
    choice("Confirmations", "confirm") +
    (sameData(state.draft.manual, state.config.manual)
      ? ""
      : note("Plan production or replan to apply this change.")) +
    DIVIDER +
    '<h3>Open at <span id="releaseClock">' +
    clock(state.time) +
    "</span></h3>" +
    '<div id="postings">' +
    postingList() +
    "</div>" +
    '<div id="proposals">' +
    proposalList() +
    "</div>" +
    '<div class="fold">' +
    section(
      "points",
      "Checkpoints" + (checkpoints.length ? " · " + checkpoints.length : ""),
      "Save",
      note("Saves the factory at the clock position. Restoring brings back its exact state.") +
        button("savePoint", ICONS.Plus + " Save checkpoint", "secondary wide") +
        checkpoints.join(""),
    ) +
    section(
      "log",
      "Your decisions" + (log.length ? " · " + log.length : ""),
      "History",
      log.length
        ? button("undo", ICONS.RotateCcw + " Undo the last decision", "secondary wide") +
            log.slice(0, 60).join("")
        : note("Placing, moving, rejecting and replanning are recorded here."),
    ) +
    "</div>"
  );
}

export function renderDesk(keepPlace = false) {
  const scroll = fieldsEl.scrollTop;
  const open = keepPlace ? [...fieldsEl.querySelectorAll("details[open]")].map((details) => details.id) : [];
  const tabs = ["Material", "Orders", "Lines", "Release"]
    .map((name, tab) => button("tab:" + tab, name, tab === state.tab ? "selected" : ""))
    .join("");
  keepFocus(byId("tabs"), () => (byId("tabs").innerHTML = tabs));
  keepFocus(fieldsEl, () => {
    fieldsEl.innerHTML = [materialTab, ordersTab, linesTab, releaseTab][state.tab]();
    open.forEach((id) => {
      if (byId(id)) {
        byId(id).open = true;
      }
    });
  });
  fieldsEl.scrollTop = keepPlace ? scroll : 0;
  renderPending();
  refreshLive(true);
  showLine();
}

/** Outlines the line of the open Lines tab on the floor, and none under another tab. */
export function showLine() {
  state.floorView?.select?.(state.tab === 2 ? state.line : null);
}

export function renderPending() {
  const edited = !sameData(state.config, state.draft);
  if (edited) {
    hideToast("bringBack"); // the discarded edits would replace these
  }
  byId("pending").innerHTML = edited
    ? ICONS.CircleAlert + " Edits pending" + button("discard", "Discard edits", "link")
    : "";
  byId("run").classList.toggle("ready", edited);
  showSetup(); // the plant shows the same edits
  checkRipple();
  heckle();
  if (!byId("run").innerHTML) {
    byId("run").innerHTML = ICONS.RefreshCw + " Plan production";
    byId("run").title = "Run MRP and play the 28 days from day 1";
  }
}
