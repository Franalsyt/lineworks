// The dock and its trucks on the screens: where the packs are, why a line stands still, and what would help.
import { LINE_NAMES, MATERIALS, MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { decisionsUntil } from "../engine/prepare.js";
import { missEffect, whyStopped, withoutMiss } from "../engine/queue.js";
import { dayCode, formatNumber, sum } from "../engine/util.js";
import { preview } from "./board.js";
import { button, byId } from "./dom.js";
import { dialogActions, openDialog, toast } from "./dialogs.js";
import {
  bestWay,
  customerTruckAt,
  daysToBook,
  dockAt,
  nextStop,
  nextTruck,
  packsByPlace,
  racksAt,
  rentedAt,
  stoppedLines,
  vehiclesAt,
  wearAt,
} from "./dock.js";
import { DAY, clock, money, oneDecimal, percent, shortTime } from "./format.js";
import { note, sheet, table, tableRow } from "./parts.js";
import { decide } from "./run.js";
import { saleLink } from "./sale.js";
import { currentGame, runGame, state } from "./state.js";

const hour = (value) => clock(value * 3600).slice(0, -3);
const flavour = (m) => MATERIALS[m].flavour;
const unbroken = (text) => text.replaceAll(" ", "\u00a0");
const packs = (m) => flavour(m).toLowerCase() + " packs";

// ---- The sheet "Dock and trucks" ----
/** The dock in one or two sentences: full or not, and which truck is next. */
function headline() {
  const { run, time } = state;
  const { pallets, lanes, waitSince } = dockAt(run, time);
  const here = customerTruckAt(run, time);
  const next = nextTruck(run, time);
  const last = run.des.pickups.findLast(({ come }) => come <= time);
  return [
    `${pallets.length} of ${lanes} dock places are taken.`,
    waitSince == null ? "" : `Packs have had to wait in the rack since ${unbroken(shortTime(waitSince))}.`,
    last?.state === "Missed" ? `The truck of ${dayCode(last.d)} did not come.` : "",
    here
      ? `Truck ${here.no} has ${here.loaded} of ${here.room} pallets and leaves at ${unbroken(shortTime(here.leave))}.`
      : next
        ? `The next truck comes at ${unbroken(shortTime(next.come))}.`
        : "No more truck comes before the end of D28.",
  ].join(" ");
}

function placesStrip() {
  const { ordered, toTake, dock, road, arrived } = packsByPlace(state.run, state.time);
  const place = (name, q) => `<div><b>${formatNumber(q)}</b><small>${name}</small></div>`;
  return (
    '<div class="places">' +
    place("not taken from the rack yet", toTake) +
    place(customerTruckAt(state.run, state.time) ? "on the dock or its truck" : "on the dock", dock) +
    place("on the road", road) +
    place("arrived", arrived) +
    `</div><div class="helper">Of ${formatNumber(ordered)} packs that customers ordered for the 28 days.</div>`
  );
}

/** One truck of the calendar: how much it took, or will take. */
function visit(truck, room) {
  if (!truck) {
    return "<i></i>";
  }
  const { no, state: how, come, leave, load, extra } = truck;
  const isDue = leave > state.time;
  const missed = how === "Missed";
  const text = missed ? "did not come" : `${isDue ? "will take" : "took"} ${load.length} of ${room} pallets`;
  const tone = missed ? "missed" : isDue ? "due" : "";
  return (
    `<span class="visit ${tone}${extra ? " extra" : ""}" role="img" title="${no} · ${shortTime(come)} · ${text}" ` +
    `aria-label="${no}, ${text}">${missed ? "×" : load.length + "/" + room}</span>`
  );
}

function calendar() {
  const { pickup } = state.config.site;
  const { pickups } = state.run.des;
  const free = daysToBook(state.run, state.time);
  const find = (d, second) => pickups.find((truck) => truck.d === d && truck.extra === second);
  const days = Array.from({ length: 28 }, (_, d) => {
    const second = free.includes(d)
      ? button("bookTruck:" + d, "+", "visit book", "Book a second truck on " + dayCode(d))
      : visit(find(d, true), pickup.room);
    return (
      `<div class="pickday${d % 7 < 5 ? "" : " weekend"}">` +
      button("day:" + d, d + 1, d === state.day ? "day current" : "day", "Go to " + dayCode(d)) +
      visit(find(d, false), pickup.room) +
      second +
      "</div>"
    );
  });
  return (
    `<div class="pickbox"><div class="pickups"><div class="pickday names"><b>Day</b><b>Truck ${hour(pickup.come)}</b><b>Second ${hour(pickup.extra)}</b></div>${days.join("")}</div>` +
    '<div class="helper pickkey">' +
    `<span class="only">Under each day: the truck of ${hour(pickup.come)}, then the second one of ${hour(pickup.extra)}.</span>` +
    `<span><i class="visit">6/${pickup.room}</i>Pallets taken</span><span><i class="visit due">6/${pickup.room}</i>Still to come</span>` +
    '<span><i class="visit missed">×</i>Did not come</span>' +
    (free.length ? '<span><i class="visit book">+</i>Book a second truck</span>' : "") +
    "</div></div>"
  );
}

function dockTable() {
  const { pallets, lanes, coming } = dockAt(state.run, state.time);
  return (
    `<h3>On the dock · ${pallets.length} of ${lanes} places</h3>` +
    (coming ? note(coming + " more on the way from the rack.") : "") +
    table(
      ["Pallet", "Packs", "Order", "Due", "Since"],
      pallets.map(({ m, q, sales, due, since }) =>
        tableRow([
          flavour(m),
          formatNumber(q),
          sales.map(saleLink).join(", "),
          due < state.day ? `<span class="bad">${dayCode(due)}</span>` : dayCode(due),
          shortTime(since),
        ]),
      ),
      "The dock is empty.",
    )
  );
}

const goods = (rest) =>
  rest.map(({ m, q }) => `${formatNumber(q)} ${UNITS[m]} ${MATERIAL_NAMES[m]}`).join("<br>") || "Empty";

function vehicleState({ atDoor, moving, wait }) {
  if (moving) {
    return "Unloading";
  }
  if (wait?.why === "No free place in the store") {
    return `<span class="bad">No room in the store for ${MATERIAL_NAMES[wait.m]}</span> since ${shortTime(wait.a)}`;
  }
  return atDoor ? "At the door" : "Waits for the door";
}

function truckTable() {
  const { run, time } = state;
  const here = customerTruckAt(run, time);
  const loaded = here && run.des.moves.filter(({ to, b }) => to === here.no && b <= time);
  const rows = [
    ...(here
      ? [
          [
            here.no,
            formatNumber(sum(loaded, ({ q }) => q)) + " packs",
            `${here.atDoor ? "Loading" : "Waits for the door"}, leaves ${shortTime(here.leave)}`,
          ],
        ]
      : []),
    ...vehiclesAt(run, time).map((vehicle) => [vehicle.no, goods(vehicle.rest), vehicleState(vehicle)]),
    ...run.des.trucks
      .filter(({ arrive, t }) => t <= time && arrive > time)
      .map(({ no, items, arrive }) => [
        no,
        formatNumber(sum(items, ({ q }) => q)) + " packs",
        "On the road, arrives " + shortTime(arrive),
      ]),
  ];
  return (
    "<h3>Trucks here and on the road</h3>" +
    table(
      ["Truck", "On it", "What it does"],
      rows.map((cells) => tableRow(cells)),
      "No truck is here or on the road.",
    ).replace("<table>", '<table class="wraps">')
  );
}

function rackTable() {
  const { rates } = state.config.site;
  return (
    "<h3>Pack racks</h3>" +
    table(
      ["Rack", "Packs", "Places", "Of these rented"],
      racksAt(state.run, state.time).map(({ m, q, places, rented }) =>
        tableRow([
          flavour(m),
          q >= places ? `<span class="bad">${formatNumber(q)}</span>` : formatNumber(q),
          formatNumber(places),
          `<span class="rent"><input id="rent${m}" type="number" inputmode="numeric" min="0" max="400" step="1" value="${rented}" aria-label="Rented places for ${packs(m)}">` +
            button("rent:" + m, "See forecast", "link") +
            "</span>",
        ]),
      ),
    ) +
    note(`Rent up to 400 places per rack, for €${rates.room} per place and day. 0 gives them back.`)
  );
}

function wearTable() {
  const { repair, hours } = state.config.site;
  const { teams } = state.run.staff.findLast(({ t }) => t <= state.time);
  const list = wearAt(state.run, state.time, state.decisions);
  const never = LINE_NAMES.filter((_, line) => state.run.des.periods[line] && !repair.after[line]);
  return (
    `<h3>Repairs · ${teams === 1 ? "1 technician" : teams + " technicians"}</h3>` +
    table(
      ["Line", "Running hours", "Next stop", ""],
      list.map(({ line, hours: worn, after, now, next, planned }) =>
        tableRow([
          LINE_NAMES[line],
          `${oneDecimal(worn)} of ${after}`,
          now
            ? now.start != null && now.start <= state.time
              ? `${now.kind} until ${now.b == null ? "after D28" : unbroken(shortTime(now.b))}`
              : "Waits for a technician"
            : planned
              ? "Service planned"
              : next
                ? `${next.kind} ${unbroken(shortTime(next.a))}`
                : "None by D28",
          now || planned || !teams ? "" : button("service:" + line, "Service now", "link"),
        ]),
      ),
      "No line needs repairs.",
    ).replace("<table>", '<table class="wear">') +
    note(
      `At its limit of running hours a line stops for a repair of ${formatNumber(repair.hours)} h. A service takes ${formatNumber(repair.service)} h and starts the count again. Work is done from ${hour(hours[0])} to ${hour(hours[1])}.` +
        (never.length ? ` ${never.join(" and ")} never need${never.length > 1 ? "" : "s"} one.` : ""),
    )
  );
}

/** For the Schedule view, after the batches. */
export function siteSheet() {
  if (!state.config.site) {
    return "";
  }
  const part = (content) => "<section>" + content + "</section>";
  return (
    '<div id="site">' +
    sheet(
      "Dock and trucks at " + shortTime(state.time),
      `<p class="lead">${headline()}</p>` +
        placesStrip() +
        calendar() +
        `<div class="siteparts">${[dockTable, truckTable, rackTable, wearTable].map((make) => part(make())).join("")}</div>`,
      button("ways", "Second truck or more storage", "secondary"),
    ) +
    "</div>"
  );
}

// ---- Why did it stop? ----
const twins = new WeakMap(); // per run, the same game with one missed truck coming, by day
function twinOf(run, day) {
  if (!twins.has(run)) {
    twins.set(run, new Map());
  }
  const known = twins.get(run);
  if (!known.has(day)) {
    known.set(day, withoutMiss(currentGame(), day));
  }
  return known.get(day);
}

/** What one missed truck did, measured: the game is played once more with it. */
function measured(run, day) {
  const { run: twin, refused } = twinOf(run, day);
  if (!twin) {
    return `<p>This decision was not possible with the truck: ${refused}</p>`;
  }
  const { come } = run.des.pickups.find(({ d, extra }) => d === day && !extra);
  return (
    `<p>${missEffect(run, twin, day).text}</p>` +
    note(
      `Blocked hours from ${shortTime(come)} to the end of ${dayCode(Math.min(27, day + 4))}. Late packs over the 28 days.`,
    )
  );
}

/** The missed trucks an explanation names, and the others that may still be felt at `t`, latest first. */
function missesFor(steps, t) {
  const missed = state.run.des.pickups.filter(({ state: how, come }) => how === "Missed" && come <= t);
  const isNamed = ({ no }) => steps.some(({ place }) => place === no);
  return {
    named: missed.filter(isNamed).reverse(),
    others: missed.filter((truck) => !isNamed(truck) && t < (truck.d + 5) * DAY).reverse(),
  };
}

/** The end of the queue, where it began: the last step, or all the trucks that did not come. */
const shortAnswer = (steps, named) =>
  named.length > 1
    ? `the trucks of ${named.map(({ d }) => dayCode(d)).join(" and ")} did not come.`
    : steps.at(-1).text[0].toLowerCase() + steps.at(-1).text.slice(1);

function whyDialog(line, t, asked = []) {
  const { run } = state;
  const lines = stoppedLines(run, t);
  const { job } = run.des.at(t).stations[line];
  const steps = whyStopped(run, line, t);
  const { named, others } = missesFor(steps, t);
  const days = [...named.map(({ d }) => d), ...asked];
  const rest = others.filter(({ d }) => !days.includes(d));
  openDialog(
    "Why did it stop?",
    `<p>${LINE_NAMES[line]} at ${shortTime(t)}: <b>${shortAnswer(steps, named)}</b></p>` +
      (lines.length > 1
        ? '<div class="segments">' +
          lines.map((k) => button(`why:${k}:${t}`, LINE_NAMES[k], k === line ? "selected" : "")).join("") +
          "</div>"
        : "") +
      '<ol class="chain">' +
      steps.map((step) => `<li>${step.text}</li>`).join("") +
      "</ol>" +
      (days.length
        ? `<h3>What the missed ${days.length > 1 ? "trucks" : "truck"} changed</h3>` +
          note(
            "Measured: the 28 days are played once more with the truck." +
              (days.length > 1 ? " Each figure is for one truck alone. Do not add them up." : ""),
          ) +
          days
            .map(
              (d) =>
                `<div class="pane"><h3>Truck of ${dayCode(d)}</h3><div id="miss${d}"><p>Working …</p></div></div>`,
            )
            .join("")
        : "") +
      rest
        .map(({ d }) =>
          button(
            `why:${line}:${t}:${[...asked, d].join(",")}`,
            `What did the missed truck of ${dayCode(d)} change?`,
            "link wide",
          ),
        )
        .join("") +
      dialogActions(
        (job ? button("order:" + run.orderNo(job), "Open order", "link") : "") +
          button("at:" + t, "Go to this moment", "link") +
          (t <= state.time && named.length ? button("ways", "What would help?", "secondary") : ""),
      ),
    "why",
  );
  // One run each, so that the explanation is on the screen first.
  const next = (list) => {
    const [day, ...later] = list;
    const box = byId("miss" + day);
    if (day == null || !box || state.run !== run) {
      return;
    }
    box.innerHTML = measured(run, day);
    setTimeout(next, 15, later);
  };
  setTimeout(next, 30, days);
}

/** From the clock position: the line of the Lines tab if it stands still, else the first that does. */
function traceQueue() {
  const { run, time, line } = state;
  const lines = stoppedLines(run, time);
  if (lines.length) {
    whyDialog(lines.includes(line) ? line : lines[0], Math.floor(time));
    return;
  }
  const next = nextStop(run, time);
  openDialog(
    "Why did it stop?",
    `<p>No line stands still at ${shortTime(time)}.</p>` +
      (next
        ? note(
            `Next stop of 10 minutes or more: ${LINE_NAMES[next.line].toLowerCase()}, ${shortTime(next.t)}.`,
          )
        : note("No line stops for 10 minutes or more after this.")) +
      dialogActions(
        next ? button(`why:${next.line}:${Math.ceil(next.t) + 60}`, "Show the next stop", "secondary") : "",
      ),
  );
}

// ---- Second truck or more storage ----
const MORE = [
  [0, 160],
  [6, 80],
];
let ways = null; // { t, before, rows: [{ name, done, decisions, run, refused }], later }

const blockedHours = (run) => sum([1, 2], (line) => sum(run.snap, (snap) => snap.lines[line].blocked)); // filling and packing

/**
 * The four games, from the clock position, after the decisions that are `kept`. A truck comes on the next
 * working day that has no second one.
 */
function choices(kept) {
  const booked = kept.filter(({ type }) => type === "truck").map(({ d }) => d);
  const [day] = daysToBook(state.run, state.time, booked);
  const truck = day == null ? null : [{ type: "truck", d: day }];
  const rent = MORE.map(([m, more]) => ({
    type: "storage",
    m,
    q: rentedAt(state.run, m, state.time) + more,
  }));
  const name = day == null ? "Second truck" : "Second truck on " + dayCode(day);
  const places = MORE.map(([m, more]) => `+${more} ${flavour(m).toLowerCase()}`).join(", ") + " places";
  const none = "No working day is left for a second truck.";
  return [
    { name: "As now", decisions: [] },
    { name, decisions: truck, done: name + " booked", refused: truck ? null : none },
    { name: places, decisions: rent, done: "Places rented" },
    {
      name: "Both",
      decisions: truck && [...truck, ...rent],
      done: name + " booked and places rented",
      refused: truck ? null : none,
    },
  ];
}

/** Draws the table if it is on the screen. */
function drawWays() {
  if (!byId("wayTable")) {
    return;
  }
  const { rows, t, later } = ways;
  const left = rows.filter(({ run, refused }) => !run && !refused).length;
  byId("wayNote").textContent = left
    ? `Playing the 28 days four times from ${shortTime(t)}. ${4 - left} of 4 done.`
    : bestWay(rows.flatMap(({ name, run }) => (run ? [{ name, kpi: run.kpi }] : []))) +
      (later ? " Decisions you made after this moment are left out." : "");
  const now = rows[0].run?.kpi;
  const cost = ({ siteCost }) => {
    const change = siteCost - now.siteCost;
    return (
      money(siteCost) +
      `<small>${Math.abs(change) < 0.5 ? "" : (change > 0 ? "+" : "-") + money(Math.abs(change))}</small>`
    );
  };
  const html = table(
    ["From " + shortTime(t), "On time", "Late packs", "Blocked", "Total cost", ""],
    rows.map(({ name, run, refused, decisions }, k) =>
      tableRow(
        refused
          ? [name, `<span class="refused">${refused}</span>`, "", "", "", ""]
          : [
              name,
              ...(run
                ? [
                    percent(run.kpi.service),
                    formatNumber(run.kpi.late),
                    oneDecimal(blockedHours(run)) + " h",
                    cost(run.kpi),
                  ]
                : ["…", "", "", ""]),
              run && decisions.length ? button("useWay:" + k, "Apply", "link") : "",
            ],
      ),
    ),
  );
  if (byId("wayTable").shown !== html) {
    byId("wayTable").innerHTML = html;
    byId("wayTable").shown = html;
  }
}

/** Plays the four games one by one; the page stays usable in between. */
function compareWays() {
  const t = state.time;
  const { opening, decisions } = currentGame();
  const kept = decisionsUntil(decisions, t);
  const mine = { t, rows: choices(kept), later: kept.length < decisions.length };
  ways = mine;
  openDialog(
    "Second truck or more storage",
    '<p id="wayNote"></p><div id="wayTable"></div>' +
      note(
        "Blocked: hours in which filling and packing could not put down what they made, over the 28 days.",
      ) +
      dialogActions(""),
    "wide ways",
  );
  drawWays();
  const next = (k) => {
    if (ways !== mine || !byId("wayTable") || k >= mine.rows.length) {
      return;
    }
    const row = mine.rows[k];
    if (!row.refused) {
      try {
        const extra = row.decisions.map((entry) => ({ t, ...entry }));
        const same = !extra.length && !mine.later;
        row.run = same ? state.run : runGame({ opening, decisions: [...kept, ...extra] });
      } catch (error) {
        row.refused = error.message;
      }
    }
    drawWays();
    setTimeout(next, 15, k + 1);
  };
  setTimeout(next, 30, 0);
}

// ---- Actions ----
function rent(m) {
  const field = byId("rent" + m);
  const q = Math.round(Number(field.value));
  if (q === rentedAt(state.run, m, state.time)) {
    toast(`${formatNumber(q)} places are rented for ${packs(m)} now. Enter another number.`);
    return;
  }
  const what = q ? `${formatNumber(q)} rented places for ${packs(m)}` : `No rented places for ${packs(m)}`;
  preview([{ type: "storage", m, q }], what, what, "With this");
}

/** True if the action belonged to the dock, its trucks or the technicians. */
export function siteAction(action, first, rest) {
  if (action === "bookTruck") {
    const what = "Second truck on " + dayCode(+first);
    preview([{ type: "truck", d: +first }], what, what + " booked", "With this truck");
  } else if (action === "rent") {
    rent(+first);
  } else if (action === "service") {
    const what = "Service of " + LINE_NAMES[+first].toLowerCase();
    preview([{ type: "service", line: +first }], what, what + " planned", "With this service");
  } else if (action === "why") {
    const asked = rest[1] ? rest[1].split(",").map(Number) : [];
    whyDialog(+first, rest[0] == null ? Math.floor(state.time) : +rest[0], asked);
  } else if (action === "queue") {
    traceQueue();
  } else if (action === "ways") {
    compareWays();
  } else if (action === "useWay") {
    const { decisions, done } = ways.rows[+first];
    ways = null;
    decide(decisions, done);
  } else {
    return false;
  }
  return true;
}
