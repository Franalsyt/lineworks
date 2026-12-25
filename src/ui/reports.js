import { promiseTable } from "./promise.js";
import { overviewTable } from "./organisation.js";
import { flowView } from "./dataflow.js";
import { LINE_NAMES, MATERIALS, MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { bufferZones } from "../engine/planning.js";
import { orderStatus } from "../engine/prepare.js";
import { byLevel, dayCode, formatNumber, openQty, salesAt } from "../engine/util.js";
import { ICONS } from "./icons.js";
import { button, byId, chip, keepFocus, options, reportEl } from "./dom.js";
import { DAY, DAY_LABELS, clock, duration, oneDecimal, percent, euroGap } from "./format.js";
import { lineNames, materialNames, state, storesOf } from "./state.js";
import {
  BASELINE_COLOR,
  CURRENT_COLOR,
  TARGET_COLOR,
  daySelect,
  demandSummary,
  legend,
  bufferBands,
  lineChart,
  note,
  pageHeading,
  segments,
  sheet,
  table,
  tableRow,
} from "./parts.js";
import { COMPARE_MEASURES } from "./metrics.js";
import { batchSheet } from "./batches.js";
import { downHours, placesOn, rentedAt, stockMoves } from "./dock.js";
import { missButton, siteSheet } from "./site.js";
import { studySheet } from "./policies.js";
import { causesPart, resultSheet } from "./review.js";
import { saleLink } from "./sale.js";
import { costSheet } from "./costs.js";
import { customerName, customerSheet } from "./customers.js";
import { moneyChange } from "./bill.js";
import { boardSheets } from "./board.js";
import { daysText } from "./progress.js";
import { lateReason, makerOf } from "./late.js";
import { renderHeader } from "./header.js";
import { inventorySheet } from "./plots.js";
import { renderTimeline, stopPlayback } from "./playback.js";

export function lateOrdersSheet() {
  const late = state.run.sales.filter((sale) => sale.late);
  const mixed = state.config.mats.length > 6;
  const { site, customers } = state.config;
  return `<div id="lateOrders"${mixed ? ' class="mixed"' : ""}>${sheet(
    "Late customer orders",
    table(
      [
        "Customer order",
        ...(customers ? ["Customer"] : []),
        "Due",
        ...(mixed ? ["Product"] : []),
        "Ordered",
        "Late packs",
        site ? "Arrived" : "Last shipment",
        "Made by",
        "Main reason",
      ],
      late.map((sale) => {
        const order = makerOf(sale, state.run);
        return tableRow([
          "<b>" + saleLink(sale.id) + "</b>",
          ...(customers ? [customerName(sale)] : []),
          button("jump:" + sale.d, dayCode(sale.d), "link", "Go to " + dayCode(sale.d)),
          ...(mixed ? [MATERIAL_NAMES[sale.m]] : []),
          formatNumber(sale.q),
          formatNumber(sale.late),
          sale.finished != null
            ? dayCode(sale.finished)
            : site
              ? formatNumber(openQty(sale, site)) + " missing"
              : "Pending",
          order ? button("order:" + order.no, order.no, "link") : "—",
          lateReason(sale, order, state.run),
        ]);
      }),
      site ? "All orders arrived on time." : "All sales shipped on time.",
    ) +
      (state.config.world && late.length
        ? '<div class="helper">Seen from the end of D28, so also orders that have not come in yet at the clock.</div>'
        : "") +
      causesPart(),
    late.length ? missButton() : "",
  )}</div>`;
}

export function delaySheet() {
  const lines = lineNames().map((name, line) => ({ i: line, l: name, hrs: 0, mats: {} }));
  state.run.snap.forEach((snap) =>
    snap.lines.forEach((stats, line) => {
      lines[line].hrs += stats.starved;
      Object.entries(stats.idleCause).forEach(
        ([material, hours]) => (lines[line].mats[material] = (lines[line].mats[material] || 0) + hours),
      );
    }),
  );
  const firstLate = state.run.snap.findIndex((snap) => snap.backlog > 0);
  const title =
    firstLate < 0
      ? state.config.site
        ? "All orders arrived on time"
        : "All sales shipped on time"
      : "First late delivery · " + dayCode(firstLate);
  const overdue =
    firstLate < 0
      ? ""
      : formatNumber(state.run.snap[firstLate].backlog) +
        " packs overdue at the end of " +
        dayCode(firstLate) +
        ". ";
  const starved = state.run.kpi.starved;
  const summary =
    starved > 0.001
      ? oneDecimal(starved) + " line-hours lost waiting for components across the run."
      : "No open line waited for components during this run.";
  return sheet(
    title,
    '<div class="helper">' +
      overdue +
      summary +
      "</div>" +
      table(
        ["Line", "Hours lost", "Main shortage", "Hours used"],
        lines.map(({ i: line, l: name, hrs: hours, mats: causes }) => {
          const main = Object.keys(causes).sort((a, b) => causes[b] - causes[a])[0];
          return tableRow([
            name,
            oneDecimal(hours),
            main == null ? "—" : button("ledger:" + main, MATERIAL_NAMES[main], "link"),
            oneDecimal(state.run.usage[line].reduce((total, used) => total + used, 0)),
          ]);
        }),
      ),
    firstLate < 0 ? "" : button("jump:" + firstLate, "Inspect day " + (firstLate + 1), "secondary"),
  );
}

/** A cell filled from the bottom: hours used in green, blocked in red, repair in dark red, the rest pale. */
function dayFill({ used, blocked, cap, down = 0 }) {
  const share = (hours) => Math.min(100, (100 * hours) / Math.max(cap, 0.01)).toFixed(1) + "%";
  const [green, red, dark] = [share(used), share(used + blocked), share(used + blocked + down)];
  const repair = down ? `#b56576 ${red} ${dark},` : "";
  return `linear-gradient(to top,#84d2bd ${green},#f4a48c ${green} ${red},${repair}#eff4f1 ${dark})`;
}

/** The hours of a line on a day. In a world the stops after the clock are not known yet. */
function statsAt(line, day) {
  const stats = state.run.snap[day].lines[line];
  if (!state.config.world || (day + 1) * DAY <= state.time) {
    return stats;
  }
  const short = state.run.des.periods[line].some(
    (period) => period.d === day && period.state === "Starved" && period.a <= state.time,
  );
  return {
    ...stats,
    down: downHours(state.run, line, day, state.time),
    wait: short ? stats.wait : [],
    ...(day > state.day && { blocked: 0 }),
  };
}

export function scheduleView() {
  const { site } = state.config;
  let grid =
    '<div class="scroll"><div class="strip"><span>Day</span>' +
    DAY_LABELS.map((label, day) => button("day:" + day, day + 1, "day", label)).join("");
  lineNames().forEach((name, line) => {
    grid += button("line:" + line, name, "link");
    DAY_LABELS.forEach((label, day) => {
      const stats = statsAt(line, day);
      const hours = state.scheduleMode ? state.run.load[line][day] : stats.used;
      const ratio = stats.cap ? hours / stats.cap : 0;
      const color = state.scheduleMode
        ? ratio > 1.00001
          ? "#f7b578"
          : ratio
            ? "rgba(26,169,138," + (0.12 + ratio * 0.7) + ")"
            : "#eff4f1"
        : stats.wait.length && !hours && !stats.blocked && !stats.down
          ? "#fbd99d"
          : dayFill(stats);
      const title = state.scheduleMode
        ? `${oneDecimal(hours)} / ${stats.cap} h`
        : `${oneDecimal(hours)} h used · ${oneDecimal(stats.blocked)} h blocked${stats.down ? ` · ${oneDecimal(stats.down)} h repair or service` : ""} of ${stats.cap} h`;
      const stuck = !state.scheduleMode && stats.cap && stats.blocked > 1e-4;
      const number = hours < 0.05 ? (stuck ? "0" : "") : hours < 0.5 ? "&lt;1" : Math.round(hours);
      grid += `<button data-action="cell:${line}:${day}" class="${day === state.day ? "current " : ""}${stats.cap ? "" : "closed"}" style="${stats.cap ? "background:" + color : ""}" title="${name} · ${label} · ${title}">${number}</button>`;
    });
  });
  grid +=
    '</div></div><div class="helper">' +
    legend([
      [state.scheduleMode ? "Planned hours" : "Hours used", "#84d2bd"],
      [state.scheduleMode ? "Above capacity" : "Waiting for stock", "#f8c685"],
      ["Closed", "#dfe7e4"],
      ...(state.scheduleMode
        ? []
        : [["Blocked", "#f4a48c"], ...(site ? [["Repair or service", "#b56576"]] : [])]),
    ]) +
    (state.scheduleMode ? "" : note("Number = hours used")) +
    "</div>";
  const rows = lineNames().map((_, line) => {
    const stats = statsAt(line, state.day);
    const shortage = stats.wait[0];
    return tableRow([
      button("line:" + line, LINE_NAMES[line], "link"),
      oneDecimal(state.run.load[line][state.day]),
      oneDecimal(stats.used),
      stats.cap,
      stats.blocked
        ? button(
            "replay:" +
              state.run.des.blocks.find((block) => block.d === state.day && block.l === line).a +
              ":" +
              line,
            duration(stats.blocked * 3600),
            "link bad",
          )
        : "—",
      ...(site ? [stats.down ? duration(stats.down * 3600) : "—"] : []),
      shortage
        ? chip(
            "Needs " +
              formatNumber(shortage.q) +
              " " +
              UNITS[shortage.m] +
              " · " +
              MATERIAL_NAMES[shortage.m],
            "warn",
          )
        : stats.cap
          ? stats.jobs.length
            ? "Order " + stats.jobs.slice(0, 4).map(state.run.orderNo).join(", ")
            : "Idle"
          : "Closed",
    ]);
  });
  let html = pageHeading(
    "Line schedule",
    "Compare planned hours with the work each line can finish.",
    button("csv", "Export CSV", "secondary"),
  );
  html += boardSheets() + lateOrdersSheet() + batchSheet() + siteSheet() + customerSheet() + costSheet();
  html += sheet("Capacity · 28 days", grid, segments("mode", ["Actual", "Planned"], state.scheduleMode));
  html += sheet(
    "Day " + (state.day + 1) + " · Work centers",
    table(
      ["Line", "Plan (h)", "Used (h)", "Open (h)", "Blocked", ...(site ? ["Repair"] : []), "Activity"],
      rows,
    ),
    daySelect(),
  );
  html += sheet(
    "Daily backlog",
    lineChart([
      [
        site ? "Late, not yet arrived" : "Unshipped packs",
        state.run.snap.map((snap) => snap.backlog),
        TARGET_COLOR,
      ],
      ["Baseline", state.baseRun.snap.map((snap) => snap.backlog), BASELINE_COLOR, true],
    ]),
  );
  html += sheet(
    "Production orders",
    '<div class="helper">Late here means after the planned date. Late customer orders are listed above.</div>' +
      receiptsTable(
        planNow().filter((order) => order.ops || order.invalid),
        true,
      ),
  );
  return html;
}

/**
 * The plan as it is known at the clock. In a world without the orders that an event still to come will
 * bring, and without what will become of the others.
 */
function planNow() {
  const { run, time, config } = state;
  if (!config.world) {
    return run.plan;
  }
  const until = (moment, value) => (moment != null && moment <= time ? value : null);
  return run.plan
    .filter((order) => orderStatus(order, time))
    .map((order) => ({
      ...order,
      placed: until(order.placed, order.placed),
      finish: until(order.finishAt, order.finish),
      isOver: order.d < state.day,
    }));
}

export function receiptsTable(receipts, showMaterial) {
  return table(
    ["Receipt", showMaterial ? "Material" : "Reason", "For", "Qty", "Release", "Due", "Actual", "Status"],
    [...receipts]
      .sort((a, b) => a.d - b.d || a.id - b.id)
      .map((receipt) => {
        const status = receipt.invalid
          ? chip("Invalid", "bad")
          : receipt.placed == null
            ? chip(receipt.ops ? "Not released" : "Not placed", "warn")
            : receipt.finish == null
              ? receipt.isOver
                ? chip(daysText(state.day - receipt.d) + " late", "bad")
                : chip("Open")
              : receipt.finish > receipt.d
                ? chip(daysText(receipt.finish - receipt.d) + " late", "bad")
                : chip("On time", "ok");
        return tableRow(
          [
            button(
              "order:" + receipt.no,
              receipt.no + " · " + receipt.kind + (receipt.fixed ? " · Fixed" : ""),
              "link",
            ),
            showMaterial
              ? MATERIAL_NAMES[receipt.m]
              : receipt.vendor != null
                ? "Supplier " + (receipt.vendor ? "B" : "A")
                : receipt.why || "Fixed",
            demandSummary(receipt),
            formatNumber(receipt.q),
            receipt.release == null ? "—" : dayCode(receipt.release),
            dayCode(receipt.d),
            receipt.finish == null ? "—" : dayCode(receipt.finish),
            status,
          ],
          "order:" + receipt.no,
        );
      }),
  );
}

/** With a dock: how much the store holds on the chosen day, and how much of that is rented. */
function placesText(material) {
  const rented = rentedAt(state.run, material, (state.day + 1) * DAY - 1);
  return (
    `Capacity on ${dayCode(state.day)} ${formatNumber(placesOn(state.run, material, state.day))}` +
    (rented ? ", of these rented " + formatNumber(rented) : "")
  );
}

/** The needs of a material as they are known at the clock: customer orders in a world with their number. */
function needsNow(material) {
  const { run, time, config } = state;
  const needs = run.req.filter((need) => need.m === material);
  if (!config.world) {
    return needs;
  }
  const isThere = ({ ref }) =>
    !ref.startsWith("Order ") ||
    run.orders.some((order) => order.no === ref.slice(6) && orderStatus(order, time));
  return [
    ...salesAt(run, time)
      .filter(({ m }) => m === material)
      .map(({ m, d, q, id }) => ({ m, d, q, why: "Sales order", ref: id })),
    ...needs.filter((need) => !need.why.startsWith("Sales order") && isThere(need)),
  ];
}

export function ledgerView() {
  const material = state.material;
  const mat = state.config.mats[material];
  let html = pageHeading(
    "Stock ledger",
    "Follow one material through requirements, proposals and execution.",
    `<select data-mat aria-label="Ledger material">${options(materialNames(), material)}</select>`,
  );
  const zones = mat.mrp === "DD" && bufferZones(mat);
  const [target, level] = zones
    ? ["Red and yellow", zones.red + zones.yellow]
    : mat.mrp === "VB"
      ? ["Reorder point", mat.rop]
      : ["Safety stock", mat.ss];
  const lines = [
    ["Available", state.run.snap.map((snap) => snap.stock[material]), CURRENT_COLOR],
    [target, Array(28).fill(level), TARGET_COLOR, true],
  ];
  const { site } = state.config;
  if (site) {
    lines.push(["Capacity", DAY_LABELS.map((_, day) => placesOn(state.run, material, day)), "#dd8975", true]);
  }
  if (!byLevel(mat)) {
    lines.splice(1, 0, ["Planned balance", state.run.projected[material], BASELINE_COLOR, true]);
  }
  html += sheet(
    MATERIAL_NAMES[material] + " · " + UNITS[material],
    lineChart(lines, bufferBands(state.run, material)) +
      '<div class="helper">Opening stock ' +
      formatNumber(mat.stock) +
      " · In quality " +
      formatNumber(mat.quality) +
      " · Held for reservations on " +
      dayCode(state.day) +
      " " +
      formatNumber(state.run.snap[state.day].held[material]) +
      (site ? " · " + placesText(material) : "") +
      "</div>",
    button("csv", ICONS.FileDown + " CSV", "secondary"),
  );
  const { finished } = MATERIALS[material];
  const tab = !finished && state.ledgerTab === 5 ? 0 : state.ledgerTab;
  const tabs = [
    "Daily",
    "Requirements",
    "Receipts",
    "Movements",
    "Locations",
    ...(finished ? ["Promise"] : []),
  ];
  html += segments("log", tabs, tab);
  let content;
  if (tab === 0) {
    content = table(
      [
        "Day",
        "Gross need",
        "Due in",
        "Planned",
        "Actual",
        "Quality",
        "Reserved",
        ...(site ? ["Capacity"] : []),
      ],
      DAY_LABELS.map((label, day) =>
        tableRow(
          [
            label,
            formatNumber(state.run.gross[material][day]),
            formatNumber(state.run.supply[material][day]),
            byLevel(mat) ? "—" : formatNumber(state.run.projected[material][day]),
            formatNumber(state.run.snap[day].stock[material]),
            formatNumber(state.run.snap[day].quality[material]),
            formatNumber(state.run.snap[day].held[material]),
            ...(site ? [formatNumber(placesOn(state.run, material, day))] : []),
          ],
          "day:" + day,
          day === state.day ? "active" : "",
        ),
      ),
    );
  }
  if (tab === 4) {
    content = overviewTable(material);
  }
  if (tab === 5) {
    content = promiseTable(state.run, state.draft, material, state.time);
  }
  if (tab === 1) {
    content = table(
      ["Due", "Requirement", "Reference", "Quantity"],
      needsNow(material)
        .sort((a, b) => a.d - b.d)
        .map((need) =>
          tableRow([
            dayCode(need.d),
            need.why,
            need.ref.startsWith("Order") ? button("order:" + need.ref.slice(6), need.ref, "link") : need.ref,
            formatNumber(need.q),
          ]),
        ),
    );
  }
  if (tab === 2) {
    content = receiptsTable(
      planNow().filter((receipt) => receipt.m === material),
      false,
    );
  }
  if (tab === 3) {
    const movements = stockMoves(state.run.des.series[material])
      .filter((movement) => movement.d === state.day)
      .slice(0, 2000);
    content =
      '<div class="row" style="padding:12px 16px"><span>First 2,000 entries per day</span>' +
      daySelect() +
      button("eventcsv", "Export all", "link") +
      "</div>" +
      table(
        ["Time", "Movement", "Reference", "Change", "Free stock"],
        movements.map((movement) =>
          tableRow([
            button("at:" + movement.t, clock(movement.t), "link"),
            movement.why,
            movement.ref,
            formatNumber(movement.q),
            formatNumber(movement.after),
          ]),
        ),
      );
  }
  html += '<div class="sheet">' + content + "</div>";
  return (
    html +
    note(
      "Gross needs include forecasts net of sales. Planning targets assume on-time receipts. Actual stock reflects " +
        (state.config.site ? "packs taken to the dock" : "customer shipments") +
        ", components issued, quality releases and line completions. Click a receipt to trace its order.",
    )
  );
}

/** What replanning or other data changed, order by order. Stable numbers make this possible. */
function orderChangesSheet() {
  const lines = (run) => new Map(run.plan.map((order) => [order.no, order]));
  const before = lines(state.baseRun);
  const after = lines(state.run);
  const show = (order) =>
    order ? formatNumber(order.q) + " " + UNITS[order.m] + " · " + dayCode(order.d) : "—";
  const rows = [...new Set([...before.keys(), ...after.keys()])]
    .map((no) => [no, before.get(no), after.get(no)])
    .filter(([, was, is]) => show(was) !== show(is))
    .sort(([, a, b], [, c, d]) => (b ?? a).m - (d ?? c).m || (b ?? a).d - (d ?? c).d);
  return sheet(
    "Orders changed since the baseline · " + rows.length,
    table(
      ["Order", "Material", "Baseline", "Current", "Change"],
      rows
        .slice(0, 100)
        .map(([no, was, is]) =>
          tableRow([
            is ? button("order:" + no, no, "link") : no,
            MATERIAL_NAMES[(is ?? was).m],
            show(was),
            show(is),
            chip(was ? (is ? "Changed" : "Removed") : "Added", was && is ? "warn" : was ? "bad" : "ok"),
          ]),
        ),
      "Both runs have the same orders.",
    ) + (rows.length > 100 ? '<div class="helper">Showing the first 100.</div>' : ""),
  );
}

/** On-time share per product: { service0, service6 }. */
function serviceByProduct(run) {
  const shares = {};
  for (const m of storesOf(2)) {
    const sales = run.sales.filter((sale) => sale.m === m);
    const total = sales.reduce((qty, sale) => qty + sale.q, 0);
    const late = sales.reduce((qty, sale) => qty + (sale.late ?? 0), 0);
    shares["service" + m] = total ? (100 * (total - late)) / total : null;
  }
  return shares;
}

export function compareView() {
  const baseline = { ...state.baseRun.kpi, ...serviceByProduct(state.baseRun) };
  const current = { ...state.run.kpi, ...serviceByProduct(state.run) };
  const measures = COMPARE_MEASURES.filter(([, key]) => current[key] !== undefined);
  if (state.config.mats.length > 6) {
    // Right after the overall figure, which hides who paid for whom.
    const products = storesOf(2).map((m) => [MATERIAL_NAMES[m] + " on time", "service" + m, percent]);
    measures.splice(1, 0, ...products);
  }
  const { site } = state.config;
  const isMoney = (key) => ["siteCost", "cost", "revenue", "margin"].includes(key);
  if (site) {
    // The money comes right after the promises, not at the end of a long list.
    const cost = measures.splice(
      measures.findIndex(([, key]) => key === "siteCost"),
      3, // with the sales and the margin, if there are any
    );
    measures.splice(measures.findLastIndex(([, key]) => key.startsWith("service")) + 1, 0, ...cost);
  }
  let html = pageHeading(
    "Compare runs",
    "Baseline and current plan over the same 28 days.",
    button("pin", ICONS.Save + " Set baseline", "secondary"),
  );
  const outcomes = sheet(
    "Plan outcomes",
    table(
      ["Measure", "Baseline", "Current", "Change"],
      measures.map(([name, key, format]) => {
        // With a dock the change is that of the figures as they read.
        const read = (value) => (site ? Math.round(value * 10) / 10 : value);
        const change =
          site && isMoney(key)
            ? euroGap(current[key], baseline[key])
            : read(read(current[key]) - read(baseline[key]));
        const share = key.startsWith("service");
        const neutral = ["orders", "packed", "avgStock", "trucks"].includes(key);
        const text =
          current[key] == null || baseline[key] == null
            ? "—"
            : site && key !== "cost" && isMoney(key)
              ? moneyChange(change)
              : (change > 0 ? "+" : "") + (share ? oneDecimal(change) + " points" : format(change));
        return tableRow([
          name,
          baseline[key] === undefined ? "—" : format(baseline[key]),
          "<b>" + format(current[key]) + "</b>",
          chip(
            text,
            !change || neutral
              ? ""
              : change > 0 == (share || ["revenue", "margin"].includes(key))
                ? "ok"
                : "warn",
          ),
        ]);
      }),
    ),
  );
  html += studySheet();
  if (state.config.world) {
    html += note("This is one run. A single future can mislead: play 20 before you decide.");
  }
  html += site ? `<div class="compared">${outcomes}</div>` : outcomes;
  html += resultSheet();
  html += orderChangesSheet() + inventorySheet() + delaySheet();
  html += sheet(
    "Daily backlog",
    lineChart([
      ["Current", state.run.snap.map((snap) => snap.backlog), CURRENT_COLOR],
      ["Baseline", state.baseRun.snap.map((snap) => snap.backlog), BASELINE_COLOR, true],
    ]),
  );
  html += sheet(
    "Line utilization",
    table(
      ["Line", "Baseline", "Current", "Blocked (h)", "Waiting days"],
      lineNames().map((name, line) => {
        const utilization = (run) =>
          percent(
            (100 * run.usage[line].reduce((total, hours) => total + hours, 0)) /
              Math.max(
                1,
                run.capacity[line].reduce((total, hours) => total + hours, 0),
              ),
          );
        return tableRow([
          name,
          utilization(state.baseRun),
          utilization(state.run),
          oneDecimal(state.run.snap.reduce((total, snap) => total + snap.lines[line].blocked, 0)),
          state.run.snap.filter((snap) => snap.lines[line].cap && snap.lines[line].wait.length).length,
        ]);
      }),
    ),
  );
  html +=
    button("restore", ICONS.History + " Restore baseline", "secondary") +
    note(
      "A waiting day includes any open shift with a component shortage. Purchase spend includes external orders placed for the horizon.",
    );
  return html;
}

export function renderReport() {
  if (!state.view) {
    return;
  }
  const scroll = reportEl.scrollTop;
  const offsets = [...reportEl.querySelectorAll(".scroll")].map((table) => table.scrollLeft);
  const open = [...reportEl.querySelectorAll("details[open]")].map(({ id }) => id);
  const html = [null, scheduleView, ledgerView, compareView, flowView][state.view]();
  keepFocus(reportEl, () => (reportEl.innerHTML = html));
  open.forEach((id) => byId(id) && (byId(id).open = true));
  reportEl.scrollTop = scroll;
  reportEl.querySelectorAll(".scroll").forEach((table, k) => (table.scrollLeft = offsets[k] || 0));
  const traced = byId("traced");
  if (traced) {
    traced.scrollLeft = (traced.scrollWidth - traced.clientWidth) / 2; // the figure stands in the middle
  }
}

let places = []; // how far each view was scrolled when the player left it

export const forgetPlaces = () => (places = []);

/** What scrolls: the report itself, or the whole page on a phone. */
const scroller = () => (innerWidth <= 800 ? document.scrollingElement : reportEl);

export function showView(view) {
  const moved = state.view !== view;
  if (moved) {
    stopPlayback();
    places[state.view] = scroller().scrollTop;
  }
  state.view = view;
  byId("world").hidden = !!view;
  reportEl.hidden = !view;
  renderHeader();
  renderTimeline();
  if (state.floorView) {
    state.floorView.show(view === 0);
  }
  renderReport();
  if (moved) {
    scroller().scrollTop = places[view] ?? 0;
  }
}
