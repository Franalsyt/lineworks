import { LINE_NAMES, MATERIALS, MATERIAL_NAMES, UNITS, WEEKDAYS } from "../engine/catalog.js";
import { dayCode, formatNumber, sum } from "../engine/util.js";
import { gapNote } from "../engine/queue.js";
import { ICONS } from "./icons.js";
import { button, byId, chip, dialogEl, iconButton, keepFocus } from "./dom.js";
import {
  DAY,
  DAY_LABELS,
  HORIZON,
  clock,
  oneDecimal,
  pad2,
  quantity,
  shortTime,
  stateTone,
  timestamp,
} from "./format.js";
import { currentStore, lineNames, manualNow, secondsIntoDay, state } from "./state.js";
import { quietUntil, skipRate, walkRate, walkingHome } from "./night.js";
import { note, statRow } from "./parts.js";
import { customerTruckAt, isStop, missedTruckAt, repairAt, stopNote, storeLabel } from "./dock.js";
import { bufferBar, customerOrders, proposalList, renderDesk } from "./desk.js";
import { postingList } from "./postings.js";
import { awaitsIssue } from "../engine/postings.js";
import { renderReport, showView } from "./reports.js";
import { tellShipments } from "./feel.js";
import { endDialog, goalStatus, toast } from "./dialogs.js";

/** Plant seconds per second, and how that reads on a wide and on a narrow screen. */
export const SPEEDS = [
  [1, "Real time", "Real time"],
  [10, "10 s per second", "10 s/s"],
  [60, "1 min per second", "1 min/s"],
  [180, "3 min per second", "3 min/s"],
  [600, "10 min per second", "10 min/s"],
  [3600, "1 h per second", "1 h/s"],
  [14400, "4 h per second", "4 h/s"],
];

let lastFrame = 0;

let frameRequest = null;

let lastRefresh = -1;

let skipping = 0; // real seconds since the clock began to run through a quiet night

export function beltCells(belt) {
  const slots = state.run.des.slots[belt];
  const cells = Array(slots).fill(null);
  for (const entry of state.now.conveyors[belt]) {
    let slot = Math.min(slots - 1, Math.floor(entry.pos * slots + 1e-6));
    for (; slot > 0 && cells[slot]; ) {
      slot--;
    }
    cells[slot] = entry.p;
  }
  return (
    '<div class="cells">' +
    cells
      .map((unit) =>
        unit
          ? button(
              "unit:" + unit.id,
              "",
              "position " +
                (belt ? "vial" : "case") +
                (MATERIALS[unit.j.m].medicine === "Vitamin" ? " vitamin" : ""),
              "Order " + unit.j.no + " · #" + formatNumber(unit.index + 1),
            )
          : "<i></i>",
      )
      .join("") +
    "</div>"
  );
}

export const lineStatus = (line) => {
  const station = state.now.stations[line];
  const store = station.state === "Blocked" ? station.m : currentStore(line);
  const belt = MATERIALS[store].belt?.id;
  const qty = state.now.stock[store];
  const limit = state.run.des.limitAt(store, state.time);
  const inTest = state.now.quarantine?.[store] ?? 0;
  const unit = station.part;
  const baseline = state.baseRun.des.at(state.time);
  const { site } = state.config;
  const stop = site && stopNote(state.run, line, state.time);
  const message = stop
    ? `<p class="blocked-text">${stop}</p>`
    : station.state === "Blocked"
      ? `<p class="blocked-text">${qty + inTest >= limit ? storeLabel(store, state.config.site) + " full. " : ""}${belt != null ? "All " + state.run.des.slots[belt] + " conveyor positions are occupied. " : ""}${line === 1 && state.now.stations[2].state === "Idle" ? "Packing has no active order. " : ""}The machine is holding ${quantity(store, station.q)}.</p>`
      : station.state === "Starved" && awaitsIssue(state.run, station.m, state.time, station.q)
        ? note(`Waits for the goods issue of ${MATERIAL_NAMES[station.m]}. Post it on the Release tab.`)
        : station.state === "Starved"
          ? note(
              "Missing " +
                quantity(station.m, station.q) +
                " of " +
                MATERIAL_NAMES[station.m] +
                " for the next cycle." +
                (state.now.quarantine?.[station.m]
                  ? ` ${quantity(station.m, state.now.quarantine[station.m])} are filling, in test or on hold.`
                  : "") +
                gapNote(state.run, station.m, state.time),
            )
          : station.state === "Off shift"
            ? note("This line is closed. Work resumes on its next open shift.")
            : station.state === "Setup"
              ? note(
                  "Preparing order " +
                    state.run.orderNo(station.job) +
                    ". Setup ends or pauses at " +
                    clock(station.b) +
                    ".",
                )
              : station.state === "Idle"
                ? note("No released operation is waiting on this line.")
                : station.state === "Indexing"
                  ? note("Waiting for space at the conveyor entrance.")
                  : unit
                    ? note(
                        "Processing " +
                          quantity(unit.j.m, unit.q) +
                          " for order " +
                          unit.j.no +
                          ". " +
                          Math.floor(station.progress * 100) +
                          "% of this cycle is complete.",
                      )
                    : "";
  return (
    '<div class="row"><b>' +
    timestamp(state.time) +
    "</b>" +
    chip(station.state, stateTone(station.state)) +
    "</div>" +
    message +
    (station.job
      ? button(
          "order:" + state.run.orderNo(station.job),
          "View order " + state.run.orderNo(station.job),
          "link wide",
        )
      : "") +
    (limit != null
      ? '<div style="margin-top:12px">' +
        statRow(storeLabel(store, state.config.site), formatNumber(qty) + " / " + quantity(store, limit)) +
        (inTest ? statRow("Filling, in test or on hold", quantity(store, inTest)) : "") +
        '<div class="meter"><i style="background:' +
        (qty + inTest >= limit ? "#de6a4e" : "#27ad91") +
        ";width:" +
        Math.min(100, ((qty + inTest) / limit) * 100) +
        '%"></i></div></div>'
      : "") +
    (belt != null
      ? statRow("On conveyor", state.now.conveyors[belt].length + " of " + state.run.des.slots[belt]) +
        beltCells(belt)
      : "") +
    (limit != null
      ? '<div class="atbase">' +
        statRow(
          "Baseline · " + baseline.stations[line].state.toLowerCase(),
          quantity(store, baseline.stock[store]),
        ) +
        "</div>"
      : "") +
    (site && isStop(station) ? button("why:" + line, "Why did it stop?", "secondary wide") : "") +
    (station.state === "Blocked"
      ? button("clearJam:" + line, "See when space opens", "secondary wide")
      : station.state === "Starved"
        ? button("ledger:" + station.m, "See missing material", "secondary wide")
        : "")
  );
};

export function renderTimeline() {
  state.day = Math.max(0, Math.min(27, state.day));
  if (Math.floor(state.time / DAY) !== state.day) {
    state.time = state.day * DAY + (state.time % DAY);
  }
  state.now = state.run.des.at(state.time);
  const timeline = `<div class="transport"><div class="quick">${iconButton("event:-1", "StepBack", "Previous stock movement")}${button("play", ICONS[state.playing ? "Pause" : "Play"], "play", state.playing ? "Pause simulation" : "Play simulation")}${iconButton("event:1", "StepForward", "Next stock movement")}<select id="speed" aria-label="Playback speed">${state.replay ? "<option selected disabled>Auto</option>" : ""}${SPEEDS.map(([speed, long, short]) => '<option value="' + speed + '" ' + (!state.replay && speed === state.speed ? "selected" : "") + ">" + (innerWidth <= 800 ? short : long) + "</option>").join("")}</select></div>
 <div class="date"><b>${WEEKDAYS[state.day % 7]} · D${pad2(state.day + 1)}</b><small id="clock">${clock(state.time)}</small></div>
 <div class="scrub" aria-label="Daily utilization">${state.run.snap
   .map((snap, day) => {
     const capacity = snap.lines.reduce((total, line) => total + line.cap, 0);
     const used = snap.lines.reduce((total, line) => total + line.used, 0);
     const blocked = snap.lines.reduce((total, line) => total + line.blocked, 0);
     return button(
       "day:" + day,
       `<i style="height:${3 + Math.round((capacity ? (used + blocked) / capacity : 0) * 23)}px;--red:${blocked ? (100 * blocked) / (used + blocked) : 0}%"></i><span>${day + 1}</span>`,
       "tick " +
         (day === state.day ? "current " : day < state.day ? "past " : "") +
         (capacity ? "" : "weekend"),
       DAY_LABELS[day] + " · " + oneDecimal(used) + " h used · " + oneDecimal(blocked) + " h blocked",
     );
   })
   .join(
     "",
   )}</div></div><div class="seekline"><small>00:00</small><div class="track"><canvas id="rail" height="${state.run.des.periods.length * 10 - 2}" width="1600"></canvas><input id="seek" aria-label="Time of day" type="range" min="0" max="86399" value="${Math.floor(secondsIntoDay())}"></div><small>24:00</small></div>`;
  keepFocus(byId("timeline"), () => (byId("timeline").innerHTML = timeline));
  drawRail();
  const issueCount = state.run.issues.length;
  const notice =
    (state.replay
      ? button("cancelReplay", ICONS.Pause + " Stop replay", "secondary")
      : button(
          "watch",
          ICONS.CirclePlay + " Watch blockage",
          "secondary",
          "Replay the buildup to the next blockage",
        )) +
    button("flow", ICONS.History + " Events", "secondary") +
    button(
      "setup",
      state.setup ? ICONS.Check + " Done" : ICONS.SlidersHorizontal + " Set up the plant",
      "secondary" + (state.setup ? " done" : ""),
      state.setup ? "Back to the running plant" : "See every main setting in the plant, and change it there",
    ) +
    (state.run !== state.baseRun
      ? button("ripple", ICONS.Waypoints + " Domino effect", "secondary", "See what your changes set in motion, step by step")
      : "") +
    (issueCount
      ? button("issues", ICONS.CircleAlert + issueCount + " exceptions", "link bad")
      : state.opening.hidden
        ? button("twin", ICONS.Layers3 + " System and floor", "link")
        : state.scene
        ? button("goal", ICONS.Trophy + goalStatus(), "link")
        : "");
  keepFocus(byId("notice"), () => (byId("notice").innerHTML = notice));
  refreshLive(true);
}

export function drawRail() {
  const rail = byId("rail");
  const context = rail.getContext("2d");
  const { world } = state.config;
  const until = world ? state.time : HORIZON; // in a world the rest of the day is not known yet
  context.clearRect(0, 0, rail.width, rail.height);
  for (let line = 0; line < state.run.des.periods.length; line++) {
    for (const period of state.run.des.periods[line]) {
      if (period.d === state.day && period.a < until) {
        context.fillStyle =
          {
            Blocked: "#e46750",
            Running: "#31ab92",
            Setup: "#87b8bd",
            Starved: "#e9ae42",
            Idle: "#d5e0dc",
            Indexing: "#b2c6c6",
            Cleaning: "#6fb4e0", // as on the schedule board
            "No crew": "#c9a0dc",
            "No cleaner": "#c9a0dc",
            Repair: "#8f3247",
            "No technician": "#c98a98",
            Service: "#5673d0",
            "No power": "#f3e04a",
          }[period.state] || "#eaf0ef";
        context.fillRect(
          ((period.a - state.day * DAY) / DAY) * rail.width,
          10 * line,
          Math.max(0.5, ((Math.min(period.b, until) - period.a) / DAY) * rail.width),
          8,
        );
      }
    }
  }
  rail.title =
    lineNames().join(", ") +
    " · Green running · Red blocked · Gold waiting for stock" +
    (state.config.plant ? " · Blue cleaning · Purple no crew or no cleaning unit" : "") +
    (state.config.site ? " · Dark red repair · Dark blue service · Yellow no power" : "");
}

/** Where the records drift, the plant shows what is really there, and every other screen what is booked. */
export function drawFloor() {
  const { floor } = state.run;
  state.floorView?.update(floor ?? state.run, floor ? floor.des.at(state.time) : state.now, manualNow());
}

export function refreshLive(force = false) {
  state.now = state.run.des.at(state.time);
  if (!state.view) {
    drawFloor();
  }
  for (const cue of document.querySelectorAll(".intrashift .cue")) {
    cue.style.left = (100 * secondsIntoDay()) / DAY + "%";
  }
  const clockEl = byId("clock");
  if (clockEl) {
    clockEl.textContent = clock(state.time);
  }
  const seek = byId("seek");
  if (seek) {
    seek.value = Math.floor(secondsIntoDay());
    seek.setAttribute("aria-valuetext", clock(state.time));
  }
  if (!force && performance.now() - lastRefresh < 100) {
    return;
  }
  lastRefresh = performance.now();
  if (state.config.world && byId("rail")) {
    drawRail();
  }
  for (const [id, draw] of [
    ["customerOrders", customerOrders],
    ["bufferBar", bufferBar],
  ]) {
    const box = byId(id);
    const html = box && draw();
    if (box && box.shown !== html) {
      box.innerHTML = html;
      box.shown = html;
    }
  }
  if (byId("watchLine") && !(state.playing && byId("watchLine").matches(":active"))) {
    byId("watchLine").innerHTML = lineStatus(state.line);
  }
  byId("replan").innerHTML = ICONS.History + " Replan from " + timestamp(state.time).slice(0, -3);
  byId("replan").title = "Keep everything before this moment and plan the rest again";
  if (byId("postings")) {
    const list = byId("postings");
    const html = postingList();
    if (html !== list.shown) {
      list.innerHTML = html;
      list.shown = html;
    }
  }
  if (byId("proposals")) {
    byId("releaseClock").textContent = timestamp(state.time);
    // Redraw only when something changed, so that buttons stay put while playing.
    const list = byId("proposals");
    const html = proposalList();
    if (html !== list.shown) {
      const open = byId("autolist")?.open;
      list.innerHTML = html;
      list.shown = html;
      if (byId("autolist")) {
        byId("autolist").open = !!open;
      }
    }
  }
  const liveStock = byId("liveStock");
  if (liveStock) {
    const material = state.material;
    const qty = state.now.stock[material];
    const unit = UNITS[material];
    const limit = state.run.des.limitAt(material, state.time);
    liveStock.innerHTML =
      "<span>" +
      (storeLabel(material, state.config.site) ??
        { 4: "Empty stock", 5: "Carton stock" }[material] ??
        MATERIAL_NAMES[material]) +
      "</span><b>" +
      formatNumber(qty) +
      (limit ? " / " + formatNumber(limit) : "") +
      " " +
      unit +
      "</b>";
  }
  showAlert();
}

/** With a dock: the truck at the door, and how far it is. */
function truckText(truck) {
  const here = customerTruckAt(state.run, state.time);
  if (here) {
    return `Truck ${here.no} ${here.atDoor ? "at the door" : "waits for the door"}, ${here.loaded} of ${here.room} pallets`;
  }
  if (truck.kind === "Outbound") {
    return `Truck ${truck.no} has left with ${formatNumber(sum(truck.items, ({ q }) => q))} packs`;
  }
  return (truck.kind === "Returns" ? "Returned packs " : "Delivery ") + truck.no + " at the door";
}

const DOWN_WORDS = {
  Repair: "under repair until",
  Service: "in service until",
  "No technician": "waits for a technician",
};

/** With a dock: the first line that a technician works on, or should. */
function downText(stations) {
  const station = stations.find(({ state: doing }) => DOWN_WORDS[doing]);
  if (!station) {
    return "";
  }
  const { b } = repairAt(state.run, station.l, state.time);
  const words = LINE_NAMES[station.l] + " " + DOWN_WORDS[station.state];
  return station.state === "No technician" ? words : words + " " + (b == null ? "after D28" : shortTime(b));
}

/** What stands in the corner of the plant: the replay, what stops the lines, a truck, or the night. */
function alertText() {
  const { stations, truck } = state.now;
  if (state.replay) {
    return "Replaying · " + LINE_NAMES[state.replay.l] + " blocks at " + clock(state.replay.a);
  }
  const { site } = state.config;
  const missed = site && missedTruckAt(state.run, state.time);
  if (missed) {
    return "The truck of " + dayCode(missed.d) + " did not come";
  }
  const blocked = stations.filter((station) => station.state === "Blocked");
  // A line that is down behind the blocked ones is the cause.
  const down = site && downText(stations.slice((blocked.at(-1)?.l ?? -1) + 1));
  if (down) {
    return down;
  }
  if (blocked.length) {
    const { l: line, m: store } = blocked.at(-1); // a stop spreads upstream, so the last line has the cause
    const inStore = state.now.stock[store] + (state.now.quarantine?.[store] ?? 0);
    const full = inStore >= state.run.des.limitAt(store, state.time);
    return blocked.length > 1
      ? (full ? storeLabel(store, state.config.site) : LINE_NAMES[line] + " conveyor") +
          " full · " +
          blocked.length +
          " lines blocked"
      : LINE_NAMES[line] +
          " blocked · " +
          (full ? storeLabel(store, state.config.site) : "conveyor") +
          " full";
  }
  if (truck) {
    return site ? truckText(truck) : truck.kind + " truck at dock";
  }
  const starved = stations.find((station) => station.state === "Starved");
  if (starved) {
    return awaitsIssue(state.run, starved.m, state.time, starved.q)
      ? LINE_NAMES[starved.l] + " waits for a goods issue"
      : LINE_NAMES[starved.l] + " needs " + MATERIAL_NAMES[starved.m];
  }
  if (state.time > HORIZON - 2) {
    return "End of the 28 days";
  }
  return stations.every((station) => station.state === "Off shift")
    ? "Off shift · Play skips overnight gaps"
    : "";
}

let alertSince = 0;

/** While playing, an alert stays long enough to be read. */
function showAlert() {
  const box = byId("stateText");
  const text = alertText();
  if (box.textContent === text || (state.playing && performance.now() - alertSince < 700)) {
    return;
  }
  alertSince = performance.now();
  box.textContent = text;
  const isMissing = state.config.site && missedTruckAt(state.run, state.time);
  const tone =
    !state.replay && (isMissing || state.now.stations.some((station) => station.state === "Blocked"));
  box.className = tone ? "jammed" : "";
}

export function stopPlayback() {
  state.playing = false;
  state.replay = null;
  cancelAnimationFrame(frameRequest);
}

export function togglePlayback() {
  if (state.playing) {
    stopPlayback();
    renderTimeline();
    return;
  }
  if (state.time >= HORIZON - 0.001) {
    state.time = 6 * 3600;
    state.day = 0;
  }
  state.playing = true;
  skipping = 0;
  lastFrame = performance.now();
  renderTimeline();
  frameRequest = requestAnimationFrame(tick);
}

export function tick(timestamp) {
  if (!state.playing) {
    return;
  }
  const elapsed = Math.min(0.65, (timestamp - lastFrame) / 1000);
  lastFrame = timestamp;
  let target = state.time + elapsed * state.speed;
  if (state.replay) {
    const remaining = state.replay.a - state.time;
    const rate = remaining > 420 ? 640 : remaining > 110 ? 98 : 26;
    target = state.time + elapsed * rate;
    if (target >= state.replay.a) {
      const block = state.replay;
      stopPlayback();
      state.time = Math.min(block.b - 1e-5, block.a + 1e-5);
      state.day = block.d;
      state.tab = 2;
      state.line = block.l;
      renderTimeline();
      renderDesk();
      return;
    }
  } else {
    const quiet = state.speed >= 60 ? quietUntil(state.run, state.now) : null;
    if (quiet == null) {
      skipping = 0;
    } else if (walkingHome(state.run, state.now)) {
      target = Math.min(quiet, state.time + elapsed * walkRate(state.speed));
    } else {
      skipping += elapsed;
      target = Math.min(quiet, state.time + elapsed * skipRate(state.speed, skipping));
    }
  }
  const before = state.time;
  state.time = Math.min(HORIZON - 1e-4, target);
  tellShipments(state.run, before, state.time, formatNumber);
  if (state.time >= HORIZON - 0.001) {
    stopPlayback();
    state.day = 27;
    renderTimeline();
    endDialog();
    return;
  }
  if (Math.floor(state.time / DAY) !== state.day) {
    state.day = Math.floor(state.time / DAY);
    renderTimeline();
    if (state.tab === 2) {
      renderDesk(true);
    }
  } else {
    refreshLive();
  }
  frameRequest = requestAnimationFrame(tick);
}

/** On a phone the plant is at the top of the page, often out of sight. */
export function showPlant() {
  if (innerWidth <= 800) {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
  }
}

export function goToTime(time, keepPlace = true) {
  stopPlayback();
  state.time = Math.max(0, Math.min(HORIZON - 1e-4, time));
  state.day = Math.floor(state.time / DAY);
  if (state.view) {
    showView(0);
  } else {
    renderTimeline();
  }
  if (state.tab === 2) {
    renderDesk(keepPlace);
  }
  showPlant();
}

export function goToDay(day) {
  stopPlayback();
  state.day = Math.max(0, Math.min(27, day));
  state.time = state.day * DAY + (state.time % DAY);
  renderTimeline();
  if (state.tab === 2) {
    renderDesk(true);
  }
  if (state.view) {
    renderReport();
  }
}

export function replayBlock(block) {
  if (!block) {
    toast("No blockage in this run. Try the 1,440-vial lot.");
    return;
  }
  stopPlayback();
  dialogEl.close();
  if (state.view) {
    showView(0);
  }
  state.line = block.l;
  state.tab = 2;
  state.time = Math.max(block.d * DAY, block.a - 3400);
  state.day = block.d;
  state.replay = block;
  renderDesk();
  togglePlayback();
  showPlant();
}

export function watchNextBlock() {
  let blocks = state.run.des.blocks.filter((block) => block.b - block.a >= 12);
  if (!blocks.length) {
    blocks = state.run.des.blocks;
  }
  const next = blocks.find((block) => block.a > state.time + 0.1) || blocks[0];
  replayBlock(next);
}

export function stepMovement(direction) {
  let index = state.run.des.upper(state.run.events, state.time + (direction > 0 ? 1e-5 : -1e-4), "t");
  if (direction < 0) {
    index--;
  }
  if (index >= 0 && index < state.run.events.length) {
    goToTime(state.run.events[index].t);
  } else {
    toast("No more movements in that direction.");
  }
}
