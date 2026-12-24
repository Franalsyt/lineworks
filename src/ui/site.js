// The dock and its trucks on the screens: where the packs are, why a line stands still, and what would help.
import { compareNearby, nearbyStarts } from "../engine/nearby.js";
import { VERDICTS } from "../engine/study.js";
import { playAll } from "./player.js";
import { LINE_NAMES, MATERIALS, MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { decisionsUntil } from "../engine/prepare.js";
import { missEffect, whyStopped, withoutMiss } from "../engine/queue.js";
import { dayCode, formatNumber, pickupsAt, sum } from "../engine/util.js";
import { preview } from "./board.js";
import { button, byId } from "./dom.js";
import { dialogActions, openDialog, toast } from "./dialogs.js";
import {
  bestWay,
  missedTrucks,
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
import { DAY, clock, money, oneDecimal, percent, shortTime, euroGap } from "./format.js";
import { cents, listed, moneyChange } from "./bill.js";
import { SERVICE_GOALS } from "./metrics.js";
import { goToTime } from "./playback.js";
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
        ? `The next truck ${run.config.world ? "is due" : "comes"} at ${unbroken(shortTime(next.come))}.`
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
    `</div><div class="helper">Of ${formatNumber(ordered)} packs that customers ${state.config.world ? "have ordered so far" : "ordered for the 28 days"}.</div>`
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
  if (state.config.world && isDue && !missed) {
    // How much it will take depends on what is not known yet.
    const here = come <= state.time;
    const { loaded } = here ? customerTruckAt(state.run, state.time) : {};
    const words = here ? `has ${loaded} of ${room} pallets` : `has room for ${room} pallets`;
    return (
      `<span class="visit due${extra ? " extra" : ""}" role="img" title="${no} · ${shortTime(come)} · ${words}" ` +
      `aria-label="${no}, ${words}">${here ? loaded + "/" + room : room}</span>`
    );
  }
  const text = missed ? "did not come" : `${isDue ? "will take" : "took"} ${load.length} of ${room} pallets`;
  const tone = missed ? "missed" : isDue ? "due" : "";
  return (
    `<span class="visit ${tone}${extra ? " extra" : ""}" role="img" title="${no} · ${shortTime(come)} · ${text}" ` +
    `aria-label="${no}, ${text}">${missed ? "×" : load.length + "/" + room}</span>`
  );
}

function calendar() {
  const { pickup } = state.config.site;
  const pickups = pickupsAt(state.run, state.time);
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
    `<span><i class="visit">6/${pickup.room}</i>Pallets taken</span><span><i class="visit due">${state.config.world ? "" : "6/"}${pickup.room}</i>Still to come</span>` +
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
          after ? `${oneDecimal(worn)} of ${after}` : "—",
          now
            ? now.start != null && now.start <= state.time
              ? `${now.kind} until ${now.b == null ? "after D28" : unbroken(shortTime(now.b))}`
              : "Waits for a technician"
            : planned
              ? "Service planned"
              : next
                ? `${next.kind} ${unbroken(shortTime(next.a))}`
                : state.config.world
                  ? `Repair after ${oneDecimal(Math.max(0, after - worn))} more hours`
                  : "None by D28",
          now || planned || !teams || !after ? "" : button("service:" + line, "Service now", "link"),
        ]),
      ),
      state.config.world ? "No line is under repair now." : "No line needs repairs.",
    ).replace("<table>", '<table class="wear">') +
    note(
      (state.config.world ? "A line can break down at any time. " : "") +
        (!repair.after.some(Boolean)
          ? `A repair takes ${formatNumber(repair.hours)} h.`
          : `At its limit of running hours a line stops for a repair of ${formatNumber(repair.hours)} h. A service takes ${formatNumber(repair.service)} h and starts the count again.`) +
        ` Work is done from ${hour(hours[0])} to ${hour(hours[1])}.` +
        (never.length && !state.config.world
          ? ` ${never.join(" and ")} never need${never.length > 1 ? "" : "s"} one.`
          : ""),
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
const MOST_MISSES = 3; // missed trucks that are measured at once
const twins = new WeakMap(); // per run, the same game with missed trucks coming, by their days
function twinOf(run, days) {
  if (!twins.has(run)) {
    twins.set(run, new Map());
  }
  const known = twins.get(run);
  const key = days.join(",");
  if (!known.has(key)) {
    known.set(key, withoutMiss(currentGame(), ...days));
  }
  return known.get(key);
}

/** What missed trucks did, measured: the game is played once more with them. `days`: the earliest first. */
function measured(run, days) {
  const { run: twin, refused } = twinOf(run, days);
  if (!twin) {
    return `<p>This decision was not possible with the ${days.length > 1 ? "trucks" : "truck"}: ${refused}</p>`;
  }
  const { come } = run.des.pickups.find(({ d, extra }) => d === days[0] && !extra);
  const packsLate = `Late packs with ${days.length > 1 ? "all of them" : "it"}: ${formatNumber(twin.kpi.late)} instead of ${formatNumber(run.kpi.late)}.`;
  return (
    `<p><b>${packsLate}</b> ${missEffect(run, twin, ...days).text}</p>` +
    note(
      `Blocked hours from ${shortTime(come)} to the end of ${dayCode(Math.min(27, days.at(-1) + 4))}. Late packs over the 28 days.`,
    )
  );
}

const dayList = (days) => listed([...days].sort((a, b) => a - b).map(dayCode));
/** The games to measure for some missed trucks: all of them together first, then each alone. */
const games = (days) => {
  const sorted = [...days].sort((a, b) => a - b);
  return [...(sorted.length > 1 ? [sorted] : []), ...sorted.map((day) => [day])];
};
const boxId = (days) => "miss" + days.join("-");
/** One box per game. fillBoxes() writes the figures into them. */
const missBoxes = (days) =>
  `<h3>What the missed ${days.length > 1 ? "trucks" : "truck"} changed</h3>` +
  note(
    "Measured: the 28 days are played once more with the truck." +
      (days.length > 1 ? " The figures for one truck alone do not add up to those for all of them." : ""),
  ) +
  games(days)
    .map(
      (list) =>
        `<div class="pane"><h3>${list.length > 1 ? "Trucks" : "Truck"} of ${dayList(list)}${list.length > 1 ? " together" : days.length > 1 ? " alone" : ""}</h3><div id="${boxId(list)}"><p>Working …</p></div></div>`,
    )
    .join("");
/** One game at a time, so that the dialog is on the screen first. */
function fillBoxes(run, days) {
  const next = ([list, ...later]) => {
    const box = list && byId(boxId(list));
    if (!box || state.run !== run) {
      return;
    }
    box.innerHTML = measured(run, list);
    setTimeout(next, 15, later);
  };
  setTimeout(next, 30, games(days));
}

/** From the late orders: what all the trucks that did not come changed. */
export const missButton = () =>
  state.config.site && missedTrucks(state.run, state.time).length
    ? button("misses", "What did the missed trucks change?", "secondary")
    : "";
function missesDialog() {
  const days = missedTrucks(state.run, state.time)
    .slice(-MOST_MISSES)
    .map(({ d }) => d);
  openDialog(
    "Missed trucks",
    missBoxes(days) + dialogActions(button("ways", "What would help?", "secondary")),
    "why",
  );
  fillBoxes(state.run, days);
}

/** The missed trucks an explanation names, and the others before `t`, latest first. */
function missesFor(steps, t) {
  const missed = state.run.des.pickups.filter(({ state: how, come }) => how === "Missed" && come <= t);
  const isNamed = ({ no }) => steps.some(({ place }) => place === no);
  return {
    named: missed.filter(isNamed).reverse(),
    others: missed
      .filter((truck) => !isNamed(truck))
      .slice(-MOST_MISSES)
      .reverse(),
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
      (days.length ? missBoxes(days) : "") +
      (rest.length
        ? button(
            `why:${line}:${t}:${rest.map(({ d }) => d).join(",")}`,
            `What did the missed ${rest.length > 1 ? "trucks" : "truck"} of ${dayList(rest.map(({ d }) => d))} change?`,
            "link wide",
          )
        : "") +
      dialogActions(
        (job ? button("order:" + run.orderNo(job), "Open order", "link") : "") +
          button("at:" + t, "Go to this moment", "link") +
          (t <= state.time && named.length + others.length
            ? button("ways", "What would help?", "secondary")
            : ""),
      ),
    "why",
  );
  fillBoxes(run, days);
}

/** From the clock position: a stop spreads upstream, so the last blocked line is the one to begin with. */
function traceQueue() {
  const { run, time } = state;
  const lines = stoppedLines(run, time);
  if (lines.length) {
    const { stations } = run.des.at(time);
    whyDialog(lines.findLast((line) => stations[line].state === "Blocked") ?? lines[0], time);
    return;
  }
  const next = run.config.world ? null : nextStop(run, time);
  openDialog(
    "Why did it stop?",
    `<p>No line stands still at ${shortTime(time)}.</p>` +
      (next
        ? note(
            `Next stop of 10 minutes or more: ${LINE_NAMES[next.line].toLowerCase()}, ${shortTime(next.t)}.`,
          )
        : note(
            run.config.world
              ? "Stops show here once they happen."
              : "No line stops for 10 minutes or more after this.",
          )) +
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

const MOST_PLACES = 400; // per rack

/**
 * The four games, from the clock position, after the decisions that are `kept`. A truck comes on the next
 * working day that has no second one.
 */
function choices(kept) {
  const booked = kept.filter(({ type }) => type === "truck").map(({ d }) => d);
  const [day] = daysToBook(state.run, state.time, booked);
  const truck = day == null ? null : [{ type: "truck", d: day }];
  const more = MORE.map(([m, wanted]) => {
    const rented = rentedAt(state.run, m, state.time);
    return { m, rented, add: Math.min(wanted, MOST_PLACES - rented) };
  }).filter(({ add }) => add > 0);
  const rent = more.map(({ m, rented, add }) => ({ type: "storage", m, q: rented + add }));
  const name = day == null ? "Second truck" : "Second truck on " + dayCode(day);
  const places = more.length
    ? more.map(({ m, add }) => `+${add} ${flavour(m).toLowerCase()}`).join(", ") + " places"
    : "More places";
  const allRented = more.length ? null : `All ${MOST_PLACES} places of both racks are rented already.`;
  const none = "No working day is left for a second truck.";
  return [
    { name: "As now", decisions: [] },
    { name, decisions: truck, done: name + " booked", refused: truck ? null : none },
    { name: places, decisions: rent, done: "Places rented", refused: allRented },
    {
      name: "Both",
      decisions: truck && [...truck, ...rent],
      done: name + " booked and places rented",
      refused: truck ? allRented : none,
    },
  ];
}

/** Five minutes after the first truck that does not come: the moment to decide. Null if they all come. */
export const firstMiss = () => {
  const [first] = missedTrucks(state.run, state.time);
  return first ? first.come + 300 : null;
};
/** The same choices are worth more or less at another moment. This leads to the one after the first missed truck. */
function wayBack(rows, t) {
  const moment = firstMiss();
  if (moment == null || Math.floor(t / 3600) === Math.floor(moment / 3600)) {
    return "";
  }
  const goal = SERVICE_GOALS[state.scene];
  const isShort = goal && !rows.some(({ run }) => run?.kpi.service >= goal);
  const text =
    t < moment
      ? "No truck is missing yet. The result depends on the moment you decide."
      : isShort
        ? `No choice reaches ${goal}% from here.`
        : "The result depends on the moment you decide.";
  return `<p>${text} ${button("waysMiss", "Compare from " + shortTime(moment), "link")}</p>`;
}

/** What the second truck and the places cost, and why the total can fall all the same. */
function wayPrices({ rows }) {
  const { rates } = state.config.site;
  const places = sum(rows[2].decisions, ({ m, q }) => q - rentedAt(state.run, m, state.time));
  return (
    `A second truck costs ${money(rates.extra)}.` +
    (places ? ` ${places} more places cost ${cents(places * rates.room)} a day.` : "") +
    " The total falls if fewer packs are late or missing because of that."
  );
}

/** Draws the table if it is on the screen. */
function drawWays() {
  if (!byId("wayTable")) {
    return;
  }
  const { rows, t, later } = ways;
  const left = rows.filter(({ run, refused }) => !run && !refused).length;
  byId("wayBack").innerHTML = left ? "" : wayBack(rows, t);
  byId("wayNote").textContent = left
    ? `Playing the 28 days four times from ${shortTime(t)}. ${4 - left} of 4 done.`
    : bestWay(rows.flatMap(({ name, run }) => (run ? [{ name, kpi: run.kpi }] : []))) +
      (later ? " Decisions you made after this moment are left out." : "");
  const now = rows[0].run?.kpi;
  const cost = ({ siteCost }) => {
    const change = euroGap(siteCost, now.siteCost);
    return money(siteCost) + `<small>${change ? moneyChange(change) : ""}</small>`;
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
                    oneDecimal(run.kpi.blocked) + " h",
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
    '<p id="wayNote"></p><div id="wayTable"></div><div id="wayBack"></div><div id="nearby"></div>' +
      note(wayPrices(mine)) +
      note("Blocked: hours in which a line could not put down what it made, all lines, over the 28 days.") +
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
    if (k === mine.rows.length - 1) {
      offerNearby();
    }
    setTimeout(next, 15, k + 1);
  };
  setTimeout(next, 30, 0);
}

/** Under the four games: one run each can name the wrong choice. */
function offerNearby() {
  byId("nearby").innerHTML =
    `<p>This is one run per choice. A few packs more in stock on day 1 can move a result by ten points and change the order.</p>` +
    button("nearby", "Check on 20 almost equal starts", "secondary");
}

/** Plays every choice from 20 starts that differ by a few packs. Says nothing before the end. */
function checkNearby() {
  const mine = ways;
  const { opening, decisions } = currentGame();
  const kept = decisionsUntil(decisions, mine.t);
  const starts = nearbyStarts(opening);
  const rows = mine.rows
    .filter(({ refused }) => !refused)
    .map(({ name, decisions: extra }) => ({
      name,
      cards: starts.map(() => null),
      decisions: [...kept, ...extra.map((entry) => ({ t: mine.t, ...entry }))],
    }));
  const total = rows.length * starts.length;
  const isShown = () => ways === mine && byId("nearby");
  let k = 0;
  playAll({
    next() {
      if (!isShown() || k === total) {
        return null;
      }
      byId("nearby").innerHTML =
        `<div class="playing"><b>Run ${k + 1} of ${total}</b><progress max="1" value="${k / total}"></progress></div>`;
      const row = rows[k % rows.length];
      return { key: k, config: starts[Math.floor(k / rows.length)], decisions: row.decisions };
    },
    take(key, { card }) {
      rows[key % rows.length].cards[Math.floor(key / rows.length)] = card ?? null;
      k = key + 1;
    },
    done() {
      if (isShown()) {
        byId("nearby").innerHTML = nearbyText(compareNearby(rows, SERVICE_GOALS[state.scene]));
      }
    },
  });
}

function nearbyText(result) {
  if (!result) {
    return note("Your decisions name orders that do not exist from other starts, so this cannot be checked.");
  }
  const { count, rows, best, second, pair, word } = result;
  const goal = SERVICE_GOALS[state.scene];
  const isClear = pair.low > 0;
  return (
    `<h3>From ${count} almost equal starts</h3>` +
    table(
      ["", "On time", "Lowest to highest", ...(goal ? [`${goal}% reached`] : [])],
      rows.map(({ name, service, low, high, reached }) =>
        tableRow([
          name,
          `<b>${percent(service)}</b>`,
          `${percent(low)} to ${percent(high)}`,
          ...(goal ? [`${reached} of ${count}`] : []),
        ]),
      ),
    ) +
    `<p>${
      isClear
        ? `Best on average: ${best.name}, ${oneDecimal(pair.mean)} points before ${second.name}. ${word === VERDICTS.small ? "Clear, but small." : `The true difference is probably between ${oneDecimal(pair.low)} and ${oneDecimal(pair.high)}.`}`
        : `No clear difference between ${best.name} and ${second.name}.`
    } Each start has up to 10 packs more or fewer on day 1.</p>`
  );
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
    whyDialog(+first, rest[0] == null ? state.time : +rest[0], asked);
  } else if (action === "queue") {
    traceQueue();
  } else if (action === "misses") {
    missesDialog();
  } else if (action === "nearby") {
    checkNearby();
  } else if (action === "ways") {
    compareWays();
  } else if (action === "waysMiss") {
    goToTime(firstMiss());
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
