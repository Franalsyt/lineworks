// The schedule board: what each line does, in which order, and what a change would do to customers.
import { DISPATCH_RULES, LINE_NAMES, MATERIALS, MATERIAL_NAMES, WEEKDAYS } from "../engine/catalog.js";
import { comparePlans } from "../engine/optimize.js";
import { decisionsUntil, orderStatus } from "../engine/prepare.js";
import { movedPromises } from "../engine/promises.js";
import { clone, dayCode, formatNumber, salesAt } from "../engine/util.js";
import { button, byId, chip, dialogEl, iconButton } from "./dom.js";
import { dialogActions, openDialog, toast } from "./dialogs.js";
import { DAY, HORIZON, money, percent, shortTime, signedMoney, stateWords, timestamp } from "./format.js";
import { forecast, isStop } from "./dock.js";
import { daySelect, pane, sheet, statRow, table, tableRow } from "./parts.js";
import { decide } from "./run.js";
import { saleLink } from "./sale.js";
import { timeAxis } from "./shifts.js";
import { currentGame, lineNames, runGame, state } from "./state.js";

const DAYS = 3; // shown at once
const WORK = ["Cleaning", "Setup", "Running"];
const TONES = {
  Blocked: "stuck",
  Starved: "waiting",
  "No crew": "waiting",
  "No cleaner": "waiting",
  Repair: "repair",
  "No technician": "noteam",
  Service: "service",
  "No power": "dark",
  "Off shift": "closed",
};

const medicineOf = (order) => MATERIALS[order.m].medicine.toLowerCase();

/**
 * A period as it is known at the clock. In a world nobody knows a stop before it happens, nor a job for an
 * order that has not come in: after the clock a stop looks like the job it holds up, and such a job is null.
 */
function seenNow(period) {
  const { run, time } = state;
  if (!run.config.world || period.b <= time) {
    return period;
  }
  const { state: doing, job } = period;
  if (period.a <= time) {
    const b = isStop(period) && !["Repair", "Service"].includes(doing) ? time : period.b;
    return b > period.a ? { ...period, b } : null;
  }
  if (doing === "Off shift") {
    return period;
  }
  return job && orderStatus(run.orders[job - 1], time)
    ? { ...period, state: isStop(period) ? "Running" : doing }
    : null;
}

/** Work of one job in one piece: short stops in between do not cut it. `main` is its longest period. */
function bars(line, from, to) {
  const list = [];
  for (const period of state.run.des.periods[line].map(seenNow).filter(Boolean)) {
    if (period.b <= from || period.a >= to || (!WORK.includes(period.state) && !TONES[period.state])) {
      continue;
    }
    const kind = period.state === "Running" ? "Setup" : period.state;
    const last = list.at(-1);
    const { a, b, job } = period;
    if (last && last.kind === kind && last.job === job && a - last.b < 600) {
      last.b = b;
      last.main = b - a > last.main.b - last.main.a ? period : last.main;
    } else {
      list.push({ kind, line, job, a, b, main: period });
    }
  }
  return list.filter((bar) => bar.b - bar.a > 240 || WORK.includes(bar.kind));
}

/** The job on a machine. An idle line names the job it would like to do. */
const onMachine = ({ state: doing, job }) => (doing === "Idle" ? 0 : job);

/** Orders still to start on a line at the clock position, in the order this run takes them. */
export function queueOf(line, run = state.run, time = state.time) {
  const seen = new Set();
  const elsewhere = new Set(run.des.at(time).stations.map((station, k) => k !== line && onMachine(station)));
  const current = run.des.at(time).stations[line].job;
  const queue = [];
  for (const { job, a, state: doing } of run.des.periods[line]) {
    const order = job && run.orders[job - 1];
    if (
      job &&
      a >= time &&
      orderStatus(order, time) &&
      !elsewhere.has(job) &&
      job !== current &&
      !seen.has(job) &&
      WORK.includes(doing)
    ) {
      seen.add(job);
      queue.push({ ...run.orders[job - 1], at: a });
    }
  }
  return queue;
}

/** Lines that can do the operation the order does on `line`. */
function linesOf(order, line) {
  const op = order.ops.find((entry) => entry.line === line || entry.alt?.line === line);
  return op ? [op.line, op.alt?.line].filter((k) => k != null) : [line];
}

function sequencesNow() {
  const lists = new Map();
  let rule = "due";
  for (const decision of decisionsUntil(state.decisions, state.time)) {
    if (decision.type === "sequence") {
      lists.forEach((orders, line) =>
        lists.set(
          line,
          orders.filter((no) => !decision.orders.includes(no)),
        ),
      );
      lists.set(decision.line, decision.orders);
    }
    if (decision.type === "dispatch") {
      ({ rule } = decision);
    }
  }
  return { lists, rule };
}

const pad = (value) => String(value).padStart(2, "0");
/** "06-14", or "06:30-14" when a shift does not start on the hour. */
const hoursOf = ({ a, b }) =>
  [a % DAY, b % DAY || DAY]
    .map((time) => {
      const minutes = Math.round(time / 60);
      return pad(Math.floor(minutes / 60)) + (minutes % 60 ? ":" + pad(minutes % 60) : "");
    })
    .join("-");

const boardAxis = () => timeAxis(state.run.des.periods, state.day, DAYS);

function chart() {
  const { spans, at, from, to } = boardAxis();
  const place = (a, b) => `left:${at(a).toFixed(3)}%;width:${(at(b) - at(a)).toFixed(3)}%`;
  const row = (name, content) => `<b>${name}</b><div class="lane">${content}</div>`;
  const bar = ({ kind, line, job, a, b, main }) => {
    const order = job && state.run.orders[job - 1];
    // With a dock, a bar that stands for a stop leads to its cause, else to its order.
    const isWhy = site && isStop({ state: kind });
    const action = isWhy ? `why:${line}:${Math.round((main.a + main.b) / 2)}` : order && "order:" + order.no;
    const title = `${isWhy ? "Why? " : ""}${order ? order.no + " · " + MATERIAL_NAMES[order.m] + " · " : ""}${kind === "Setup" ? "Working" : kind} · ${timestamp(a)} to ${timestamp(b)}`;
    const tone = kind === "Cleaning" ? "cleaning" : (TONES[kind] ?? medicineOf(order));
    // The style sheet shows the whole number, the day in it, or nothing, by the width of the bar.
    const text =
      order && !TONES[kind]
        ? `<span class="whole">${order.no}</span><span class="short">${order.no.match(/D\d+/)?.[0] ?? ""}</span>`
        : "";
    return action
      ? `<button data-action="${action}" class="${tone}" style="${place(a, b)}" title="${title}" aria-label="${title}">${text}</button>`
      : `<i class="${tone}" style="${place(a, b)}" title="${title}"></i>`;
  };
  const { plant, site } = state.config;
  let html = "";
  const cleanings = [];
  lineNames().forEach((name, line) => {
    const list = bars(line, from, to);
    cleanings.push(...list.filter((entry) => entry.kind === "Cleaning").map((entry) => ({ ...entry, line })));
    html += row(name, list.map(bar).join(""));
  });
  if (plant) {
    html += row(
      "Cleaning unit",
      cleanings
        .map(
          (entry) =>
            `<i class="cleaning" style="${place(entry.a, entry.b)}" title="${LINE_NAMES[entry.line]} · ${timestamp(entry.a)} to ${timestamp(entry.b)}"></i>`,
        )
        .join(""),
    );
  }
  if (site) {
    const visits = state.run.repairs.filter(
      ({ start, b }) =>
        start != null &&
        start < to &&
        !(b != null && b <= from) &&
        !(state.config.world && start > state.time),
    );
    html += row(
      "Technician",
      visits
        .map(({ line, kind, start, b }) => {
          const end = b ?? HORIZON;
          const title = `${LINE_NAMES[line]} · ${kind} · ${timestamp(start)} to ${b == null ? "after D28" : timestamp(b)}`;
          return `<i class="${TONES[kind]}" style="${place(Math.max(start, from), Math.min(end, to))}" title="${title}"></i>`;
        })
        .join(""),
    );
  }
  const now =
    state.time >= from && state.time < to
      ? `<u style="left:${at(state.time).toFixed(3)}%;height:${20 + 36 * (state.run.des.periods.length + (plant ? 1 : 0) + (site ? 1 : 0))}px"></u>`
      : "";
  const days = spans
    .map(
      (span) =>
        `<span style="left:${span.from.toFixed(3)}%;width:${(span.to - span.from).toFixed(3)}%">${WEEKDAYS[span.day % 7]} ${dayCode(span.day)} · ${hoursOf(span)}</span>`,
    )
    .join("");
  return (
    `<div class="scroll"><div class="gantt"><b></b><div class="lane days">${days}${now}</div>${html}</div></div>` +
    '<div class="helper ganttkey">' +
    [
      ["antibiotic", "Antibiotic"],
      ...(state.config.mats.length > 6 ? [["vitamin", "Vitamin"]] : []),
      ...(plant ? [["cleaning", "Cleaning"]] : []),
      ["waiting", plant ? "Waits for stock or people" : "Waits for stock"],
      ["stuck", "Blocked"],
      ...(site
        ? [
            ["repair", "Repair"],
            ["noteam", "Waits for a technician"],
            ["service", "Service"],
            ["dark", "No power"],
          ]
        : []),
      ["closed", "Closed"],
    ]
      .map(([tone, name]) => `<span><i class="${tone}"></i>${name}</span>`)
      .join("") +
    "</div>" +
    (site
      ? `<div class="helper asks"><span>Select a stop to see why the line stands still.${state.config.world ? " After the clock you see the jobs, not the stops: nobody knows them yet." : ""}</span>${button("queue", "Trace the queue at " + shortTime(state.time), "secondary")}</div>`
      : "")
  );
}

const SHOWN = 6;
function queues() {
  const { lists } = sequencesNow();
  return (
    '<div class="queues">' +
    lineNames()
      .map((name, line) => {
        const queue = queueOf(line);
        const { job, state: doing } = state.now.stations[line];
        const cards = queue.slice(0, SHOWN).map((order, k) => {
          const pinned = lists.get(line)?.includes(order.no);
          const others = linesOf(order, line).filter((other) => other !== line);
          return (
            `<li draggable="true" data-no="${order.no}" data-line="${line}" class="${medicineOf(order)}">` +
            button("order:" + order.no, order.no, "link") +
            `<small>${MATERIAL_NAMES[order.m]} · ${formatNumber(order.q)} · due ${dayCode(order.d)} · starts ${timestamp(order.at).slice(0, -3)}${pinned ? " · set by you" : ""}</small><div class="moves">` +
            (k
              ? button(`shift:${line}:${order.no}:${k - 1}`, "Earlier", "link", `Move ${order.no} earlier`)
              : "") +
            (k < queue.length - 1
              ? button(`shift:${line}:${order.no}:${k + 1}`, "Later", "link", `Move ${order.no} later`)
              : "") +
            others
              .map((other) =>
                button(
                  `shift:${other}:${order.no}:0`,
                  "To " + LINE_NAMES[other].toLowerCase(),
                  "link",
                  `Move ${order.no} to ${LINE_NAMES[other].toLowerCase()}`,
                ),
              )
              .join("") +
            "</div></li>"
          );
        });
        return (
          `<section><h3>${name}</h3><p class="small">${job ? "Now " + state.run.orderNo(job) + " · " + stateWords(doing) : doing}</p>` +
          `<ol data-queue="${line}">${cards.join("") || "<li class='none'>Nothing waits</li>"}</ol>` +
          (queue.length > SHOWN ? `<p class="small">and ${queue.length - SHOWN} more</p>` : "") +
          "</section>"
        );
      })
      .join("") +
    "</div>"
  );
}

const outcome = ({ day, late, left }, qty) =>
  (day == null ? `Not complete, ${formatNumber(left)} missing` : dayCode(day)) +
  (late > 1e-6 ? ` · ${formatNumber(late)} of ${formatNumber(qty)} late` : " · on time");

/** Promises to customers whose order has come in by now. */
const promisesNow = (moved) => {
  const ids = new Set(salesAt(state.run, state.time).map(({ id }) => id));
  return moved.filter(({ id }) => ids.has(id));
};

export function promiseList(all) {
  const moved = promisesNow(all);
  const entry = (one) =>
    `<li><div class="row"><b>${saleLink(one.id)}</b><small>${MATERIAL_NAMES[one.m]} · due ${dayCode(one.d)}</small></div>` +
    `<div>${outcome(one.was, one.q)} → <b class="${one.later ? "bad" : "good"}">${outcome(one.is, one.q)}</b></div>` +
    `<small>${one.why}. ${one.order ? button("order:" + one.order, "Open " + one.order, "link") : ""}</small></li>`;
  return moved.length
    ? '<ul class="promises">' + moved.map(entry).join("") + "</ul>"
    : '<div class="helper">No existing customer order changed.</div>';
}

/** The decisions without the last one, and those made together with it. */
export function beforeLast(decisions) {
  const { group } = decisions.at(-1);
  return decisions.filter((entry, k) =>
    group === undefined ? k < decisions.length - 1 : entry.group !== group,
  );
}

/** What the last decision did to orders that already existed, worked out once per run. */
const moves = new WeakMap();
export function lastMoved() {
  const last = state.decisions.at(-1);
  if (!last) {
    return null;
  }
  if (!moves.has(state.run)) {
    const { opening, decisions } = currentGame();
    const before = runGame({ opening, decisions: beforeLast(decisions) });
    moves.set(state.run, { t: last.t, list: movedPromises(before, state.run, last.t) });
  }
  const { t, list } = moves.get(state.run);
  return { t, list: promisesNow(list) };
}

export function boardSheets() {
  const { rule, lists } = sequencesNow();
  const rules = Object.keys(DISPATCH_RULES).filter(
    (key) => state.config.mats.length > 6 || ["due", "short"].includes(key),
  );
  const { kpi } = state.run;
  const { plant } = state.config;
  const moved = lastMoved();
  return (
    sheet(
      "Schedule board",
      chart(),
      '<div class="dayskip">' +
        iconButton("prev", "ChevronLeft", "Previous day") +
        daySelect() +
        iconButton("next", "ChevronRight", "Next day") +
        "</div>",
    ) +
    sheet(
      "Next jobs at " + timestamp(state.time),
      `<div class="helper">Drag a job, or use its buttons. You see what changes for customers before anything moves. A job whose components are missing is passed over until they arrive.${
        plant
          ? ` Crew ${plant.crew}, cleaning units ${plant.cleaners}. Across the run: ${Math.round(kpi.clean)} h cleaning, ${Math.round(kpi.noCrew)} h waiting for people or the cleaning unit.`
          : ""
      }</div>` +
        queues() +
        `<div class="helper rules"><label>Otherwise a free line takes <select data-rule aria-label="Dispatching rule">${rules.map((key) => `<option value="${key}" ${key === rule ? "selected" : ""}>${DISPATCH_RULES[key]}</option>`).join("")}</select></label>` +
        ([...lists.values()].some((orders) => orders.length)
          ? button("clearSequence", "Clear my sequence", "link")
          : "") +
        button("comparePlans", "Compare plans", "secondary") +
        "</div>",
    ) +
    (moved
      ? `<div id="promises">${sheet("Promises moved by your decision of " + timestamp(moved.t), promiseList(moved.list))}</div>`
      : "")
  );
}

let plan = null; // the change being previewed
let plans = []; // those being compared, "Now" first; dropped when the dialog closes
let search = null; // { t, tried, done }: how far the comparison is

/** Plays the decisions at the clock position and shows what they bring. `change`: "With this truck". */
export function preview(decisions, title, done, change) {
  const t = state.time;
  const { opening, decisions: all } = currentGame();
  const kept = decisionsUntil(all, t);
  let run = null;
  try {
    run = runGame({ opening, decisions: [...kept, ...decisions.map((entry) => ({ t, ...entry }))] });
  } catch (error) {
    openDialog("Not possible", "<p>" + error.message + "</p>" + dialogActions(""));
    return;
  }
  const before = kept.length === all.length ? state.run : runGame({ opening, decisions: kept });
  showPreview(before, run, decisions, title, done, { change });
}

/** `done` says what happened once the player applies it. A plan from the list leads back to the list. */
function showPreview(before, run, decisions, title, done, { listed, change } = {}) {
  plan = { decisions, done };
  const row = (name, key, show) => statRow(name, show(before.kpi[key]) + " → " + show(run.kpi[key]));
  const hours = (value) => formatNumber(Math.round(value * 10) / 10) + " h";
  openDialog(
    title,
    (change ? "<p>" + forecast(before, run, change) + "</p>" : "") +
      pane(
        row("On-time delivery", "service", percent) +
          row("Packs late at due date", "late", formatNumber) +
          row("Backlog on day 28", "backlog", formatNumber) +
          (state.config.plant ? row("Cleaning", "clean", hours) : "") +
          (state.config.site ? row("Blocked", "blocked", hours) + row("Total cost", "siteCost", money) : "") +
          (state.config.customers ? row("Margin", "margin", signedMoney) : ""),
      ) +
      promiseList(movedPromises(before, run, state.time)) +
      dialogActions(
        listed ? button("backToPlans", "Back to plans", "link") : button("closeDialog", "Cancel", "link"),
        "applyPlan",
        "Apply",
      ),
  );
}

/** Puts an order at a place in a line's queue. Everything before that place keeps its order. */
function shiftJob(line, no, place) {
  const numbers = queueOf(line)
    .map((order) => order.no)
    .filter((other) => other !== no);
  numbers.splice(place, 0, no);
  const { lists } = sequencesNow();
  const fixed = lists.get(line) ?? [];
  const last = Math.max(place, ...numbers.map((other, k) => (fixed.includes(other) ? k : 0)));
  preview(
    [{ type: "sequence", line, orders: numbers.slice(0, last + 1) }],
    `Move ${no} on ${LINE_NAMES[line].toLowerCase()}`,
    no + " moved",
  );
}

function openPlans() {
  openDialog(
    "Compare plans",
    '<div id="planList"><p class="small" id="planNote"></p><div id="planTable"></div></div>',
    "wide",
  );
  drawPlans();
}

/** Draws the list if it is on the screen. What did not change stays, so that a click is never lost. */
function drawPlans() {
  if (!byId("planList")) {
    return;
  }
  const { plant, site } = state.config;
  const fewest = Math.min(...plans.map(({ run }) => run.kpi.late));
  const best = plans.findIndex(({ run }) => run.kpi.late === fewest);
  const look = (k, className) =>
    button("usePlan:" + k, "Look", (k === best ? "primary " : "link ") + className);
  byId("planNote").textContent =
    `Each plan is played by the simulator from ${timestamp(search.t).slice(0, -3)}. ` +
    (search.done
      ? "Finished. The search result is a good plan, not a proven best one."
      : "Working · " + search.tried);
  const html = table(
    ["Plan", "On time", "Late", ...(site ? ["Total cost"] : plant ? ["Cleaning"] : []), ""],
    plans.map(({ name, run, decisions }, k) =>
      tableRow(
        [
          (name === "Search" ? "Search: best rule plus moved jobs" : name) +
            (decisions ? look(k, "below") : ""),
          percent(run.kpi.service),
          formatNumber(run.kpi.late) + (run.kpi.late === fewest ? " " + chip("Fewest", "ok") : ""),
          ...(site ? [money(run.kpi.siteCost)] : plant ? [Math.round(run.kpi.clean) + " h"] : []),
          decisions ? look(k, "beside") : "",
        ],
        decisions ? "usePlan:" + k : "",
        k === best ? "active" : "",
      ),
    ),
  );
  if (byId("planTable").shown !== html) {
    byId("planTable").innerHTML = html;
    byId("planTable").shown = html;
  }
}

/** Plays every plan one by one, also while one of them is looked at; the page stays usable in between. */
function comparing() {
  const t = state.time;
  const { opening, decisions } = currentGame();
  const kept = decisionsUntil(decisions, t);
  const before = runGame({ opening, decisions: kept });
  const steps = comparePlans({ opening, decisions: kept }, t);
  plans = [{ name: "Now", run: before, decisions: null }];
  search = { t, tried: 0, done: false };
  const session = plans;
  const progress = search;
  openPlans();
  const started = Date.now();
  const next = () => {
    if (plans !== session) {
      return;
    }
    const { value, done } = Date.now() - started < 30000 ? steps.next() : { done: true };
    progress.tried++;
    progress.done = done;
    if (value) {
      plans.push(value);
    }
    drawPlans();
    if (!done) {
      setTimeout(next, 15);
    }
  };
  setTimeout(next, 15);
}

/** Once the dialog is closed the clock can move and the plant can change, so its plans are over. */
export function dropPlans() {
  if (!dialogEl.open) {
    plans = [];
  }
}

/** True if the action belonged to the board. */
export function boardAction(action, first, rest) {
  if (action === "shift") {
    shiftJob(+first, rest[0], +rest[1]);
  } else if (action === "clearSequence") {
    const { lists } = sequencesNow();
    preview(
      [...lists]
        .filter(([, orders]) => orders.length)
        .map(([line]) => ({ type: "sequence", line, orders: [] })),
      "Clear my sequence",
      "Sequence cleared",
    );
  } else if (action === "comparePlans") {
    comparing();
  } else if (action === "usePlan") {
    const { run, decisions, name } = plans[+first];
    showPreview(
      plans[0].run,
      run,
      decisions.map(({ t, ...entry }) => entry),
      name,
      "Plan applied",
      { listed: true },
    );
  } else if (action === "backToPlans") {
    openPlans();
  } else if (action === "applyPlan") {
    decide(clone(plan.decisions), plan.done);
  } else if (action === "closeDialog") {
    dialogEl.close();
  } else {
    return false;
  }
  return true;
}

export function boardChange(field) {
  if (field.dataset.rule != null) {
    preview([{ type: "dispatch", rule: field.value }], DISPATCH_RULES[field.value], "Rule changed");
    field.value = sequencesNow().rule; // until it is applied
  }
}

let dragged = null;
export function listenToDrags(root) {
  root.addEventListener("dragstart", (event) => {
    const card = event.target.closest?.("[data-no]");
    dragged = card && { no: card.dataset.no, line: +card.dataset.line };
    event.dataTransfer?.setData("text/plain", dragged?.no ?? "");
  });
  const target = (event) => dragged && event.target.closest?.("[data-queue]");
  root.addEventListener("dragover", (event) => target(event) && event.preventDefault());
  root.addEventListener("drop", (event) => {
    const queue = target(event);
    if (!queue) {
      return;
    }
    event.preventDefault();
    const line = +queue.dataset.queue;
    const { no, line: from } = dragged;
    dragged = null;
    const order = queueOf(from).find((entry) => entry.no === no);
    if (!order || !linesOf(order, from).includes(line)) {
      toast(LINE_NAMES[line] + " cannot make " + no + ".");
      return;
    }
    const cards = [...queue.querySelectorAll("[data-no]")].filter((card) => card.dataset.no !== no);
    const place = cards.findIndex((card) => {
      const { top, height } = card.getBoundingClientRect();
      return event.clientY < top + height / 2;
    });
    shiftJob(line, no, place < 0 ? cards.length : place);
  });
}
