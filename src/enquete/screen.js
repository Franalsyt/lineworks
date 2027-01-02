// The investigation: a screen of its own over the game, with its own plant and its own clock. The game below is not
// touched, and no screen of it can give the case away.
import { WEEKDAYS } from "../engine/catalog.js";
import { dayCode } from "../engine/util.js";
import { createFloorView } from "../floor/view.js";
import { pickedStore } from "../floor/loads.js";
import { byId, dialogEl } from "../ui/dom.js";
import { clock } from "../ui/format.js";
import { ICONS } from "../ui/icons.js";
import { quietUntil } from "../ui/night.js";
import {
  CASES,
  ENDINGS,
  LAST,
  MEASURES,
  WAYS,
  WRITERS,
  compare,
  deskText,
  endingOf,
  freshSaga,
  isOver,
  moodOf,
} from "./adler.js";
import { PEOPLE, whoOf } from "./causes.js";
import { beliefs, checksAt, noteOf, placeName, proofOf, spotOf, story } from "./checks.js";
import { LEVELS, checksLeft, eveningOf, levelOf } from "./draw.js";
import { lifeOf } from "./life.js";
import { planPins } from "./plan.js";
import { drawCase, prepare, rest } from "./pool.js";
import { QUESTIONS, canReport, panel, press, tabsOf } from "./panels.js";

const KEY = "lineworks.enquete";
const SAGA = "lineworks.enquete.file"; // the story, over all cases
const DAY = 86400;
const END = 28 * DAY - 1;
/** Plant seconds per second. */
const SPEEDS = [
  [60, "1 min/s"],
  [600, "10 min/s"],
  [3600, "1 h/s"],
  [14400, "4 h/s"],
];
const NIGHT = 20; // how much faster the nights go by

const root = byId("enquete");
const part = (name) => root.querySelector("." + name);
let theCase = null;
let life = null; // what goes on in it besides the run
let saga = null; // the story of J. Adler: the reports, and what the player worked out
let file = null; // what the player has done: kept, but for the case itself
let view = null;
let viewStarts = null;
let time = 0;
let speed = 600;
let walk = null; // the errand that the camera follows
let frame = 0;
let last = 0;
let spare = null; // { seed, level } of the next case, which is drawn ahead
let first = null; // the same for the first case, while the player still reads a list
let drawing = 0; // counts the cases that were begun, so that an old one does not arrive late
let onLeave = () => {};
let comeFrom = null;

const freshFile = (seed, level = "planner") => ({
  seed,
  level,
  mood: moodOf(saga), // what the last reports changed about this evening
  desk: deskText(saga),
  saga,
  report: null,
  draft: {},
  checks: [],
  seen: [],
  guess: {},
  done: false,
  tab: "plan", // first what was wanted, then the letter
  week: 0,
  record: "stock",
  line: 0,
  picked: null,
  pins: true,
  ghosts: false, // whether the plant shows what the system believes
});

/** Only the number of the case and what the player did. The cause is in neither. */
function keep() {
  try {
    const { seed, level, checks, seen, guess, done, report, mood } = file;
    localStorage.setItem(KEY, JSON.stringify({ v: 2, seed, level, checks, seen, guess, done, report, mood }));
    localStorage.setItem(SAGA, JSON.stringify(saga));
  } catch {
    // Without storage the case lasts as long as the page.
  }
}
const texts = (list) =>
  Array.isArray(list) ? [...new Set(list.filter((one) => typeof one === "string"))] : [];
const isIn = (table, key) => typeof key === "string" && Object.hasOwn(table, key);
const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
const isReport = (one) =>
  isIn(WAYS, one?.way) &&
  isIn(PEOPLE, one.who) &&
  typeof one.isFit === "boolean" &&
  /^[\w -]+$/.test(one.place);

/** The story as it was kept. Whatever is not as the game writes it is left out. */
function keptSaga() {
  const old = read(SAGA);
  const ends = texts(old?.ends).filter((key) => isIn(ENDINGS, key));
  const reports = Array.isArray(old?.reports) ? old.reports : [];
  if (!reports.every(isReport) || !isObject(old?.said)) {
    return freshSaga(ends);
  }
  const allows = (key) => (LAST[key].some(([one]) => one === old[key]) ? old[key] : "");
  const end = isOver({ reports }) && isIn(ENDINGS, old.end) ? old.end : null;
  return {
    ...freshSaga(ends),
    reports,
    said: Object.fromEntries(
      Object.entries(old.said).filter(
        ([k, who]) => /^[0-5]$/.test(k) && WRITERS.some(([one]) => one === who),
      ),
    ),
    sure: Array.isArray(old.sure)
      ? old.sure.filter((k) => Number.isInteger(k) && k >= 0 && k < reports.length)
      : [],
    who: allows("who"),
    why: allows("why"),
    end,
    last: end && ["close", "keep"].includes(old.last) ? old.last : null,
  };
}
const isObject = (one) => !!one && typeof one === "object" && !Array.isArray(one);

function kept() {
  const old = read(KEY);
  if (old?.v !== 2 || !Number.isInteger(old.seed) || !isIn(LEVELS, old.level)) {
    return null; // an older game drew another case from the same number
  }
  const [checks, seen] = [texts(old.checks), texts(old.seen)];
  const people = (list) => texts(list).filter((who) => isIn(PEOPLE, who));
  const { mood } = old;
  return {
    ...freshFile(old.seed, old.level),
    ...((checks.length || seen.length) && { tab: "case" }), // the player is in the middle of it
    checks,
    seen,
    guess: Object.fromEntries(
      QUESTIONS.filter((key) => typeof old.guess?.[key] === "string").map((key) => [key, old.guess[key]]),
    ),
    done: old.done === true,
    report: isReport(old.report) ? old.report : null,
    ...(isObject(mood) && {
      mood: {
        more: [-1, 0, 1].includes(mood.more) ? mood.more : 0,
        silent: people(mood.silent),
        open: people(mood.open),
      },
    }),
    // The words are looked up again as long as nothing was reported since. They are never taken from the storage.
    ...(old.done && { desk: "" }),
  };
}

const latest = () => (file.done ? END : theCase.now);

function showFloor() {
  const { run } = theCase;
  const now = run.des.at(time);
  view?.update(run, now, []);
  if (file.ghosts && !file.done && file.tab !== "plan") {
    showBeliefs();
  }
  part("enqday").textContent = `${WEEKDAYS[Math.floor(time / DAY) % 7]} · ${dayCode(Math.floor(time / DAY))}`;
  part("enqclock").textContent = clock(time).slice(0, 5);
  const seek = part("enqseek");
  seek.value = time;
  seek.setAttribute("aria-valuetext", `${dayCode(Math.floor(time / DAY))}, ${clock(time).slice(0, 5)}`);
  return now;
}

/** What the player says happened, as far as it is said. */
function suspicion({ guess }) {
  const { place, dry, next } = guess;
  const { kind, place: claimed } = theCase.opening;
  const who = kind === "suspect" && place === claimed ? "The board says" : "You say";
  return [
    place && { place: spotOf(place), text: who + ": it begins here", tone: "yours" },
    dry && dry !== "none" && { place: { line: Number(dry) }, text: "You say: waits first", tone: "yours" },
    next && { place: { customer: true }, text: `You say: ${next} is next`, tone: "yours" },
  ].filter(Boolean);
}

/**
 * What lies over the plant: the plan while it is read, the way of the gap once the case is over, and else what the
 * player has found and suspects. Before the end nothing here comes from the answer.
 */
function showPins() {
  const { tab, done, pins, checks, seen } = file;
  const isPlan = tab === "plan";
  const isWhole = (isPlan || done) && pins;
  if (isWhole) {
    const list = isPlan ? planPins(theCase.honest) : storyPins();
    view?.pin(list, { way: { places: list.map(({ place }) => place), tone: isPlan ? "plan" : "bad" } });
  } else if (file.ghosts && !isPlan && !done) {
    believed = "";
    showBeliefs();
  } else {
    const said = tab === "accuse" && !done ? suspicion(file) : [];
    const list = [
      ...said,
      ...checks.map((id) => noteOf(theCase, id)),
      ...seen.map((clue) => ({ place: { clue }, text: "Looked at", tone: "" })),
    ];
    const way = said.length > 1 ? { places: said.map(({ place }) => place), tone: "yours" } : null;
    view?.pin(list.length ? list : null, { beside: true, way });
  }
  const toggle = part("enqpins");
  toggle.textContent =
    !isPlan && !done
      ? file.ghosts
        ? "Show the floor"
        : "Show what the system believes"
      : pins
        ? "Show the lines"
        : isPlan
          ? "Show the plan"
          : "Show the way";
  toggle.hidden = false;
}
let believed = "";
/** The figures of the records over the plant. They follow the clock. */
function showBeliefs() {
  const list = beliefs(theCase, file.checks, time);
  const key = JSON.stringify(list);
  if (key !== believed) {
    believed = key;
    view?.pin(list);
  }
}
const storyPins = () =>
  story(theCase)
    .filter(({ place }) => place)
    .map(({ day, pin, place, tone }) => ({ place, text: `${dayCode(day)} · ${pin}`, tone }));

function stop() {
  walk = null;
  cancelAnimationFrame(frame);
  frame = 0;
  drawPlay();
}

function drawPlay() {
  const play = part("enqplay");
  play.innerHTML = ICONS[frame ? "Pause" : "Play"];
  play.setAttribute("aria-label", frame ? "Pause" : "Play");
}

function step(stamp) {
  const passed = Math.min(0.2, (stamp - last) / 1000);
  last = stamp;
  // The nights go by quickly, but not while somebody is about.
  const next = life.errands.find(({ to }) => to > time);
  const sleeps = next?.from <= time ? null : quietUntil(theCase.run, theCase.run.des.at(time));
  const quiet = sleeps == null ? null : Math.min(sleeps, next?.from ?? Infinity);
  time = quiet == null ? time + passed * speed : Math.min(quiet, time + passed * speed * NIGHT);
  if (walk && time >= walk.to) {
    time = walk.to;
    showFloor();
    stop();
    view?.control("home");
    return;
  }
  if (time >= latest()) {
    time = latest();
    showFloor();
    stop();
    return;
  }
  frame = requestAnimationFrame(step);
  showFloor();
}

function play() {
  if (frame) {
    stop();
    return;
  }
  if (time >= latest() - 1) {
    time = 6 * 3600; // from the first morning
  }
  last = performance.now();
  frame = requestAnimationFrame(step);
  drawPlay();
}

/** Walks along with somebody, from the beginning of the next errand on, or of the last one there was. */
function follow(who) {
  const mine = life.errands.filter((one) => one.who === who && one.to < latest());
  const next = mine.find(({ from }) => from > time) ?? (time >= theCase.now - DAY ? mine[0] : mine.at(-1));
  if (!next) {
    return;
  }
  stop();
  time = next.from + 1;
  speed = 60;
  part("enqspeed").value = speed;
  showFloor();
  view?.follow(PEOPLE[who].name.split(",")[0]);
  play();
  walk = next;
}

function goTo(moment) {
  stop();
  time = Math.max(0, Math.min(latest(), moment));
  showFloor();
}

function drawPanel(isNew = false) {
  const body = part("enqbody");
  const held = body.contains(document.activeElement) ? document.activeElement : null;
  const again = held?.dataset.enq
    ? `[data-enq="${held.dataset.enq}"]`
    : held?.name
      ? `[name="${held.name}"]:checked`
      : held?.dataset.guess
        ? "[data-guess]"
        : held && "measure" in held.dataset
          ? "[data-measure]"
          : held?.dataset.said
            ? `[data-said="${held.dataset.said}"]`
            : null;
  part("enqtabs").innerHTML = tabsOf(file.done)
    .map(([key, text]) =>
      press("tab:" + key, text, file.tab === key ? "selected" : "", `aria-pressed="${file.tab === key}"`),
    )
    .join("");
  body.innerHTML = panel(theCase, file);
  if (isNew) {
    body.scrollTop = 0;
    // On a phone the whole screen scrolls. Whoever pressed a button far below would miss the new text above.
    const above = part("enqfile").getBoundingClientRect().top - part("enqbar").getBoundingClientRect().bottom;
    if (above < 0) {
      root.scrollTop += above;
    }
  }
  if (again) {
    const next = body.querySelector(again);
    (next && !next.disabled ? next : (body.querySelector(".place") ?? body)).focus?.({ preventScroll: true });
  }
}

/** Whoever is about to accuse will want another case soon: it is drawn while the player reads. */
function lookAhead() {
  if (!spare) {
    spare = { seed: newSeed(), level: file.level };
    prepare(spare.seed, spare.level);
  }
}
function another(level) {
  const seed = spare?.level === level ? spare.seed : newSeed();
  spare = null;
  openCase(freshFile(seed, level));
}

function showTab(tab) {
  file.tab = tab;
  if (tab === "accuse") {
    lookAhead();
  }
  drawPanel(true);
  showPins();
}

function pickPlace(place) {
  if (!theCase) {
    return;
  }
  file.picked = place;
  const [kind, key] = place.split(":");
  if (kind === "clue" && !file.seen.includes(key)) {
    file.seen.push(key);
    keep();
  }
  view?.select(kind === "line" ? Number(key) : null);
  showTab("check");
  showFile();
}

/** On a phone the case file is below the plant. */
function showFile() {
  if (innerWidth <= 800) {
    part("enqfile").scrollIntoView({ block: "start" });
  }
}

/** What was clicked in the plant, as a place. */
function onPick(hit) {
  const store = pickedStore(hit);
  if (hit.clue) {
    pickPlace("clue:" + hit.clue);
  } else if (hit.j) {
    pickPlace("store:" + hit.j.m); // a vial or a pack on its way to there
  } else if (store != null) {
    pickPlace("store:" + store);
  } else if (hit >= 1 && hit <= 4) {
    pickPlace("line:" + (hit - 1));
  }
}

/** Whether a check can still be made tonight. */
function isAllowed(id) {
  const evening = eveningOf(theCase, file.mood);
  const isMute = id.startsWith("ask:") && evening.silent.includes(id.slice(4));
  return !isMute && (evening.isFree(id) || checksLeft(evening, file.checks) > 0);
}

function check(id) {
  if (
    file.done ||
    !isAllowed(id) ||
    file.checks.includes(id) ||
    !checksAt(file.picked).some(([one]) => one === id)
  ) {
    return;
  }
  file.checks.push(id);
  keep();
  drawPanel();
  showPins();
}

function accuse() {
  if (file.done || QUESTIONS.some((key) => !file.guess[key])) {
    return;
  }
  file.done = true;
  file.pins = true;
  view?.control("home");
  keep();
  setRange();
  showFloor();
  showPins();
  drawPanel(true);
  showFile();
}

/** Hands in the report: it is a part of the story from now on, and one more posting comes to light. */
function report() {
  const { way, measure } = file.draft;
  const { cause, place, how } = theCase.answer;
  const isProven = file.checks.includes(proofOf(theCase.answer));
  if (
    !canReport(theCase, file) ||
    !isIn(WAYS, way) ||
    (way === "system" && !(isProven && isIn(MEASURES, measure)))
  ) {
    return;
  }
  const isFit = way === "system" && MEASURES[measure][1] === how;
  file.report = { way, who: whoOf(cause), how, isFit, place: placeName(place) };
  tell({ reports: [...saga.reports, file.report] });
  drawPanel();
  part("enqbody").querySelector(".outcome")?.scrollIntoView({ block: "nearest" });
}

/** Changes the story, and keeps it. */
function tell(change) {
  saga = file.saga = compare({ ...saga, ...change });
  keep();
  drawFile();
}
function drawFile() {
  const count = Math.min(saga.reports.length, CASES);
  part("enqsaga").textContent = "Adler file" + (count ? ` · ${count}/${CASES}` : "");
}

function setRange() {
  const days = Math.floor(latest() / DAY) + 1;
  part("enqseek").max = Math.floor(latest());
  part("enqdays").innerHTML = Array.from({ length: days }, (_, d) =>
    press("day:" + d, d + 1, d % 7 > 4 ? "free" : "", `aria-label="${dayCode(d)}"`),
  ).join("");
}

async function openCase(next) {
  const mine = ++drawing;
  stop();
  theCase = null;
  file = next;
  root.classList.add("busy");
  root.scrollTop = 0;
  view?.pin(null);
  view?.show(false);
  part("enqtabs").innerHTML = "";
  part("enqpins").hidden = true;
  part("enqsaga").disabled = true;
  part("enqnumber").textContent = `Case ${file.seed} · ${levelOf(file.level).name}`;
  part("enqbody").innerHTML =
    "<div class='wait' role='status'><h3>Something is going wrong somewhere…</h3><p>A month is being played, with one thing in it that no record shows. This takes a few seconds, and a stubborn month takes a little longer.</p></div>";
  await new Promise((go) => setTimeout(go, 20)); // the words first
  const [found] = await Promise.all([drawCase(file.seed, file.level), startView()]);
  if (mine !== drawing) {
    return;
  }
  theCase = found;
  life = lifeOf(theCase);
  theCase.deliveries = life.deliveries;
  const wished = file.checks.filter((id) =>
    /^(count:(\d|10)|(time|weigh):[0-3]|ask:(ilse|bruno|tomek|noor|magda))$/.test(id),
  );
  file.checks = [];
  const { kind, place, how } = theCase.opening;
  if (kind === "guard") {
    file.checks.push(place.replace("store", "count"));
  }
  if (kind === "suspect" && !file.done) {
    file.guess = { place, how, ...file.guess };
  }
  wished.forEach((id) => !file.checks.includes(id) && isAllowed(id) && file.checks.push(id));
  drawFile();
  file.seen = file.seen.filter((key) => theCase.clues.some(({ clue }) => clue === key));
  root.classList.remove("busy");
  part("enqsaga").disabled = false;
  time = theCase.now;
  if (file.done) {
    file.tab = "accuse";
  }
  keep();
  setRange();
  view?.litter(theCase.clues);
  view?.live(life.at);
  view?.show(!root.hidden);
  showFloor();
  showPins();
  view?.select(null);
  drawPanel(true);
}

const startView = () =>
  (viewStarts ??= createFloorView(root.querySelector("canvas"), onPick, { blind: true })
    .then((made) => (view = made))
    .catch(() => null)); // without 3D every place is in the list

const newSeed = () => 1 + Math.floor(Math.random() * 9999);

/** The player may open the investigation soon: its first case is drawn beside the page already. */
export function prepareEnquete() {
  if (!file) {
    saga ??= keptSaga();
    first ??= kept() ?? freshFile(newSeed());
    prepare(first.seed, first.level);
  }
}

/** Whether this browser holds a case that the player can go on with. */
export const hasCase = () => !!read(KEY);

/** Opens the investigation. `leave` is called when the player goes back. */
export function openEnquete(leave) {
  onLeave = leave;
  comeFrom = document.activeElement;
  dialogEl.close();
  root.hidden = false;
  for (const other of document.querySelectorAll("body > header, body > main")) {
    other.inert = true;
  }
  if (theCase) {
    view?.show(true);
    showFloor();
  } else if (file) {
    openCase(file); // the player left while it was being drawn
  } else {
    saga ??= keptSaga();
    openCase(first ?? kept() ?? freshFile(newSeed()));
  }
  part("enqleave").focus({ preventScroll: true });
}

function leave() {
  stop();
  if (theCase) {
    spare = null;
    rest();
  }
  view?.show(false);
  root.hidden = true;
  for (const other of document.querySelectorAll("body > header, body > main")) {
    other.inert = false;
  }
  onLeave();
  comeFrom?.focus?.({ preventScroll: true });
}

const DEEDS = {
  leave,
  play: () => play(),
  tab: (key) => {
    showTab(key);
    if (key === "file") {
      showFile();
    }
  },
  pick: (place) => pickPlace(place),
  do: (id) => check(id),
  record: (key) => {
    file.record = key;
    drawPanel();
  },
  week: (key) => {
    file.week = Number(key);
    drawPanel();
  },
  line: (key) => {
    file.line = Number(key);
    drawPanel();
  },
  day: (key) => goTo(Number(key) * DAY + (Number(key) === Math.floor(theCase.now / DAY) ? 18 : 10) * 3600),
  camera: (key) => view?.control(key),
  follow: (who) => follow(who),
  delivery: (k) => goTo(theCase.deliveries[Number(k)].t - 300),
  accuse,
  report,
  "close-file": () => {
    if (isOver(saga) && !saga.end && saga.who && saga.why) {
      const end = endingOf(saga);
      tell({ end, ends: [...new Set([...saga.ends, end])] });
      drawPanel(true);
    }
  },
  login: (key) => {
    if (saga.end && !saga.last && ["close", "keep"].includes(key)) {
      tell({ last: key });
      drawPanel(true);
    }
  },
  "file-again": () => {
    if (saga.end) {
      saga = freshSaga(saga.ends);
      another(file.level);
    }
  },
  pins: () => {
    if (file.tab === "plan" || file.done) {
      file.pins = !file.pins;
    } else {
      file.ghosts = !file.ghosts;
    }
    showPins();
  },
  another,
};
/** What works while a case is still being drawn. */
const ALWAYS = ["leave"];

export function bindEnquete() {
  part("enqtools").innerHTML = ["home:Scan:Whole plant", "out:ZoomOut:Zoom out", "in:ZoomIn:Zoom in"]
    .map((one) => one.split(":"))
    .map(([key, icon, title]) =>
      press("camera:" + key, ICONS[icon], "icon", `title="${title}" aria-label="${title}"`),
    )
    .join("");
  part("enqspeed").innerHTML = SPEEDS.map(
    ([value, text]) => `<option value="${value}" ${value === speed ? "selected" : ""}>${text}</option>`,
  ).join("");
  drawPlay();
  root.addEventListener("click", (event) => {
    const target = event.target.closest("[data-enq]");
    if (!target || target.disabled) {
      return;
    }
    const [deed, ...rest] = target.dataset.enq.split(":");
    if (theCase || ALWAYS.includes(deed)) {
      DEEDS[deed]?.(rest.join(":"));
    }
  });
  root.addEventListener("input", ({ target }) => {
    if (!theCase) {
      return;
    }
    if (target === part("enqseek")) {
      goTo(Number(target.value));
    } else if (target === part("enqspeed")) {
      speed = Number(target.value);
    } else if (target.name === "way" || "measure" in target.dataset) {
      file.draft[target.name === "way" ? "way" : "measure"] = target.value;
      drawPanel();
    } else if (target.dataset.said) {
      const wasSure = saga.sure.length;
      tell({ said: { ...saga.said, [target.dataset.said]: target.value } });
      drawPanel(saga.sure.length > wasSure);
    } else if (target.name?.startsWith("saga-")) {
      tell({ [target.name.slice(5)]: target.value });
      drawPanel();
    } else if (!file.done && (target.dataset.guess || QUESTIONS.includes(target.name))) {
      file.guess[target.dataset.guess ?? target.name] = target.value;
      keep();
      drawPanel();
      showPins();
    }
  });
  // The keys of the game below must not work from here, nor its secret words.
  addEventListener(
    "keydown",
    (event) => {
      if (root.hidden) {
        return;
      }
      event.stopImmediatePropagation();
      if (
        event.code === "Space" &&
        theCase &&
        !["BUTTON", "INPUT", "SELECT"].includes(event.target.tagName)
      ) {
        event.preventDefault();
        play();
      }
    },
    true,
  );
}
