// A hidden mode. Type the word outside a field and three people take over: they stare, they judge, they remember.
// The bet on who pays for a plan can also be had without them, from the domino effect.
// It changes nothing in the plan, and every number they throw at the player comes from the run or the draft.
import { editsBetween } from "../engine/ripple.js";
import { formatNumber } from "../engine/util.js";
import { button, byId, dialogEl } from "./dom.js";
import { sound } from "./feel.js";
import {
  COMPLAINTS,
  PEOPLE,
  SHRUGS,
  THANKS,
  VERDICTS,
  angerOf,
  factsOf,
  figuresOf,
  idleLines,
  memoryLine,
  next,
  remarkOn,
  whoPays,
} from "./jury.js";
import { lateReason, makerOf } from "./late.js";
import { toast } from "./dialogs.js";
import { closeRipple, isRippleWaiting, onRipple, redrawRipple } from "./ripple.js";
import { sameData, state } from "./state.js";

const WORD = "chaos";
const KEPT = "lineworks.chaos";

/**
 * What is kept in this browser: on, bets, worst: { scene: late packs }, lessons: { setting and value: { who, cost } }
 * and calls: [bets won, bets made].
 */
function memory() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT)) ?? {};
    const own = (value) => (value && typeof value == "object" ? value : {});
    const { calls } = kept;
    return {
      on: kept.on === true,
      bets: kept.bets === true,
      worst: own(kept.worst),
      lessons: own(kept.lessons),
      calls: Array.isArray(calls) && calls.every(Number.isInteger) ? calls : [0, 0],
    };
  } catch {
    return { on: false, bets: false, worst: {}, lessons: {}, calls: [0, 0] };
  }
}
function remember(change) {
  try {
    localStorage.setItem(KEPT, JSON.stringify({ ...memory(), ...change }));
  } catch {
    // They forget when the page is closed.
  }
}

let isOn = false;
let hasBets = false; // the bet without the three around
let seenRun = null; // the run their faces are about
let before = null; // the settings as they were when somebody last spoke about them
let bubbleTimer;
let answerTimer;
let idleTimer;
let verdictTimer;
let leftAt = 0;
let bet = null; // who the player thinks will pay: a person or "nobody"
let known = null; // what the three knew before the last run
let blame = ""; // the last part of the domino list
const title = document.title;

/** Why the largest late order was late, in the words of the report. */
function worstReason(run) {
  const worst = run.sales.reduce((most, sale) => (sale.late > (most?.late ?? 0) ? sale : most), null);
  return worst && `${worst.id}, ${formatNumber(worst.late)} packs late. ${lateReason(worst, makerOf(worst, run), run)}.`;
}

const NAMES = { bruno: "Bruno, filling", magda: "Magda, warehouse", voss: "Dr. Voss, hospital pharmacy" };

// ---- Faces ----

/** Bruno: a big wet heart in a clean room hood. The worse it gets, the more he cries. */
function bruno(anger) {
  const wet = 13 + anger;
  const tilt = -6 - 5 * anger; // the inner ends go up
  const eye = (x) =>
    `<circle cx="${x}" cy="62" r="${wet}" fill="#fff" stroke="#0002"/><circle class="pupil" cx="${x}" cy="63" r="8" fill="#3b2415"/><circle class="pupil" cx="${x + 3}" cy="59" r="3" fill="#fff"/>`;
  const tears = anger
    ? [30, 90].map((x) => `<path class="tear" d="M${x} 72q-7 13 0 17 7-4 0-17Z" fill="#5fb8f2"/>`).join("") +
      (anger > 2 ? `<path d="M25 74Q20 96 30 108M95 74q5 22-5 34" fill="none" stroke="#5fb8f2" stroke-width="5" stroke-linecap="round"/>` : "")
    : "";
  const mouth = [
    '<path d="M42 87q18 18 36 0" fill="none" stroke="#6d2323" stroke-width="4" stroke-linecap="round"/>',
    '<path d="M47 92q13 5 26 0" fill="none" stroke="#6d2323" stroke-width="4" stroke-linecap="round"/>',
    '<path d="M46 95q14-10 28 0" fill="none" stroke="#6d2323" stroke-width="4" stroke-linecap="round"/>',
    '<path d="M44 99q16-18 32 0Z" fill="#6d2323"/>',
    '<ellipse cx="60" cy="96" rx="17" ry="13" fill="#5a1717"/><ellipse cx="60" cy="104" rx="9" ry="4" fill="#f36f52"/>',
  ][anger];
  const sabine =
    '<g class="sabine"><path d="M111 112 103 56" stroke="#8fa3ad" stroke-width="8" stroke-linecap="round"/><path d="M94 50q0-14 9-14l1 9 7-1-1-9q9 3 6 16-4 8-12 7-8 0-10-8Z" fill="#8fa3ad"/><path d="m106 70-9-5v10Zm0 0 9-5v10Z" fill="#ee4b77"/><circle cx="106" cy="70" r="2.6" fill="#b92350"/></g>';
  return (
    `<path d="M12 58Q10 8 60 8t48 50l-4 52H16Z" fill="#f4f9fb" stroke="#9fc3d2" stroke-width="3"/><ellipse cx="60" cy="66" rx="38" ry="42" fill="${["#f2c9a1", "#f2c09a", "#f0b08c", "#ee9f80", "#ec8c72"][anger]}"/>` +
    [42, 78].map(eye).join("") +
    [[42, 1], [78, -1]].map(([x, side]) => `<rect x="${x - 13}" y="${43 - 2 * anger}" width="26" height="6" rx="3" fill="#5b3a22" transform="rotate(${side * tilt} ${x} 45)"/>`).join("") +
    `<circle cx="60" cy="78" r="6" fill="#e58a6c"/>` + mouth + tears + sabine
  );
}

/** Magda: a yellow helmet and lids that close. The worse it gets, the friendlier she smiles. */
function magda(anger) {
  const lid = 3 + 3.4 * anger;
  const eye = (x) =>
    `<circle cx="${x}" cy="64" r="12" fill="#fff"/><circle class="pupil" cx="${x}" cy="66" r="5.5" fill="#15100d"/><path d="M${x - 14} 50h28v${lid + 2}h-28Z" fill="#d99b76"/><path d="M${x - 13} ${52 + lid}h26" stroke="#4a2d1f" stroke-width="3" stroke-linecap="round"/>`;
  const smile = 2 + 3 * anger;
  const gold = anger > 1 ? `<rect x="66" y="${91 + smile / 3}" width="6" height="6" rx="1" fill="#ffc933"/>` : "";
  return (
    '<ellipse cx="60" cy="68" rx="42" ry="44" fill="#e3a883"/><path d="M16 44Q18 4 60 4t44 40Z" fill="#ffc448"/><rect x="8" y="40" width="104" height="9" rx="4" fill="#f0a91e"/><rect x="54" y="2" width="12" height="40" rx="4" fill="#f0a91e"/>' +
    [42, 78].map(eye).join("") +
    '<path d="M91 70l6 18" stroke="#b5694b" stroke-width="3" stroke-linecap="round"/><path d="M60 68v12h-6" fill="none" stroke="#b5694b" stroke-width="3" stroke-linecap="round"/>' +
    `<path d="M40 92q22 ${smile} 40 -${smile / 2}" fill="none" stroke="#5a1f1a" stroke-width="4" stroke-linecap="round"/>${gold}<path d="M41 92 24 99" stroke="#c9a16a" stroke-width="3" stroke-linecap="round"/>`
  );
}

/** Dr. Voss: white hair, round glasses, no mouth to speak of. The worse it gets, the smaller the pupils. */
function voss(anger) {
  const eye = (x, r) =>
    `<circle cx="${x}" cy="62" r="${r}" fill="#fff" stroke="#253942" stroke-width="4"/><circle class="pupil" cx="${x}" cy="62" r="${7 - 1.35 * anger}" fill="#101c22"/>`;
  return (
    `<path d="M10 66Q-4 40 16 26 20 2 44 8q16-12 32 0 26-6 28 18 18 14 6 40Z" fill="#fff" stroke="#8fa9b3" stroke-width="2.5"/><ellipse cx="60" cy="68" rx="37" ry="44" fill="${["#f0d0b4", "#ead0ba", "#e2d0c1", "#d9d0c8", "#cfd2d1"][anger]}"/>` +
    '<path d="M54 60h12" stroke="#253942" stroke-width="4"/>' +
    eye(41, 15) +
    `<g class="${anger > 1 ? "twitch" : ""}">${eye(79, 15 + (anger > 2 ? 3 : 0))}</g>` +
    '<path d="M60 74v9" stroke="#b08f78" stroke-width="3" stroke-linecap="round"/>' +
    (anger
      ? `<path d="M${46 + 2 * anger} 96h${28 - 4 * anger}" stroke="#5b3a34" stroke-width="3" stroke-linecap="round"/>`
      : '<ellipse cx="60" cy="96" rx="6" ry="8" fill="#5b3a34"/>') +
    '<path d="M100 40l12 34" stroke="#ffc233" stroke-width="5" stroke-linecap="round"/><path d="M112 74l2 6" stroke="#22343c" stroke-width="3" stroke-linecap="round"/>'
  );
}
const FACES = { bruno, magda, voss };
/** A head that stares. The pupils follow --lookx and --looky, see stare(). */
const face = (who, anger) => `<svg viewBox="0 0 122 116" aria-hidden="true">${FACES[who](anger)}</svg>`;

function drawJury() {
  const jury = byId("jury");
  if (!jury) {
    return;
  }
  const anger = angerOf(factsOf(state.run));
  jury.innerHTML =
    PEOPLE.map((who) => `<div class="juror anger${anger[who]}" data-who="${who}">${face(who, anger[who])}</div>`).join("") + '<div class="rant" role="status" hidden></div>';
}

/** One of them speaks: the face changes for as long as the words are there. */
function speak([who, text, anger]) {
  const jury = byId("jury");
  if (!jury) {
    return;
  }
  clearTimeout(bubbleTimer);
  drawJury();
  const juror = jury.querySelector(`[data-who="${who}"]`);
  juror.className = `juror anger${anger} speaks`;
  juror.innerHTML = face(who, anger);
  const rant = jury.querySelector(".rant");
  rant.hidden = false;
  rant.className = "rant by-" + who;
  const name = document.createElement("b");
  name.textContent = NAMES[who];
  rant.replaceChildren(name, text);
  const card = byId("setting");
  jury.classList.toggle("left", !card.hidden && card.offsetLeft > card.parentElement.clientWidth / 2);
  bubbleTimer = setTimeout(drawJury, 7000);
}

let staring = 0;
function stare({ clientX, clientY }) {
  waitForPlayer();
  staring ||= requestAnimationFrame(() => {
    staring = 0;
    for (const head of document.querySelectorAll(".juror, .verdict .head, .bet .head")) {
      const { left, top, width, height } = head.getBoundingClientRect();
      const [dx, dy] = [clientX - left - width / 2, clientY - top - height / 2];
      const far = Math.max(1, Math.hypot(dx, dy));
      const reach = 5 * Math.min(1, far / 60);
      head.style.setProperty("--lookx", (dx / far) * reach + "px");
      head.style.setProperty("--looky", (dy / far) * reach + "px");
    }
  });
}

/** After 40 quiet seconds somebody loses patience; then every 40 seconds. */
function waitForPlayer() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!state.playing && !dialogEl.open && !state.view && !state.ripple && !document.querySelector(".bet")) {
      const facts = factsOf(state.run);
      speak(next("idle", idleLines({ ...facts, worst: memory().worst[state.scene] })));
    }
    waitForPlayer();
  }, 40000);
}

// ---- The bet: before a run ----

/** Asks who will pay for the edits, then goes on. False if there is nothing to bet on. */
export function askBet(go) {
  if (!(isOn || hasBets) || state.view || dialogEl.open || sameData(state.draft, state.config)) {
    return false;
  }
  closeRipple();
  bet = null;
  const anger = angerOf(factsOf(state.run));
  const box = document.createElement("dialog");
  box.className = isOn ? "bet" : "bet open";
  box.innerHTML =
    "<h2>Who pays for this?</h2><p>Compared with the baseline, who will be worse off?</p><div>" +
    PEOPLE.map((who) => button("bet:" + who, `<span class="head">${face(who, anger[who])}</span><b>${NAMES[who].split(",")[0]}</b><small>${{ bruno: "More changeovers or hours", magda: "More hours blocked", voss: "More late packs" }[who]}</small>`)).join("") +
    `</div><div>${button("bet:nobody", "Nobody", "secondary")}${button("bet:", "Plan without a bet", "link")}</div>`;
  box.onclick = (event) => {
    const choice = event.target.closest("[data-action]")?.dataset.action;
    if (choice) {
      event.stopPropagation();
      bet = choice.slice(4) || null;
      box.close();
      go();
    }
  };
  box.onclose = () => box.remove();
  document.body.append(box);
  box.showModal();
  return true;
}

// ---- The verdict: it takes the whole screen ----

function endVerdict() {
  clearTimeout(verdictTimer);
  document.querySelector(".verdict")?.remove();
}

function showVerdict(who, anger, [headline, text], detail, lasts = 5200) {
  endVerdict();
  const box = document.createElement("div");
  box.className = `verdict by-${who} anger${anger}`;
  box.innerHTML = `<div class="rays"></div><div class="head">${face(who, anger)}</div><h2></h2><p></p><small></small><em>Click or press any key. They will still be here.</em>`;
  box.querySelector("h2").textContent = headline;
  box.querySelector("p").textContent = text;
  box.querySelector("small").textContent = [NAMES[who], detail].filter(Boolean).join(" · ");
  box.onclick = endVerdict;
  document.body.append(box);
  sound(anger > 1 ? "doom" : "choir");
  verdictTimer = setTimeout(endVerdict, lasts);
}

const signed = (value) => (value > 0 ? "+" : "-") + formatNumber(Math.abs(Math.round(value)));

/** Settles the bet against the baseline and remembers what a single edit cost. */
function settle() {
  const [from, to] = [factsOf(state.baseRun), factsOf(state.run)];
  const { payer, winner } = whoPays(from, to);
  const figures = figuresOf(from, to);
  let call = "";
  if (bet) {
    const isRight = bet === (payer ?? "nobody");
    const [won, made] = memory().calls;
    const calls = [won + isRight, made + 1];
    remember({ calls });
    const name = (who) => (who && who !== "nobody" ? NAMES[who].split(",")[0].replace("Dr. ", "Dr. ") : "nobody");
    call = `<p class="call ${isRight ? "good" : "bad"}"><b>${isRight ? "You called it." : "You bet on " + name(bet) + ". It was " + name(payer) + "."}</b> ${calls[0]} of ${calls[1]} bets right.</p>`;
  }
  blame =
    `<h4 class="pays">${payer ? NAMES[payer].split(",")[0] + " pays" : "Nobody pays"}</h4>${call}<table>` +
    PEOPLE.map((who) => `<tr class="${who === payer ? "bad" : who === winner ? "good" : ""}"><td>${NAMES[who].split(",")[0]}<small>${figures[who][0]}</small></td><td>${figures[who][1]} → <b>${figures[who][2]}</b></td></tr>`).join("") +
    "</table>";
  const edits = state.ripple?.edits ?? [];
  if (payer && edits.length === 1 && !state.ripple.byHand) {
    const [{ key, name, to: value }] = edits;
    const cost = {
      bruno: signed(to.lots - from.lots) + " vial lots, " + signed(to.week - from.week) + " hours a week",
      magda: signed(to.blocked - from.blocked) + " hours blocked",
      voss: signed(to.late - from.late) + " late packs",
    }[payer];
    const { lessons } = memory();
    remember({ lessons: { ...lessons, [[state.scene, key, value].join("|")]: { who: payer, name, cost } } });
  }
  bet = null;
  return { from, to, payer, winner };
}

/** The one who pays speaks, and somebody answers. Only a disaster or a perfect plan takes the whole screen. */
function speakUp() {
  const { from, to, payer, winner } = settle();
  const anger = angerOf(to);
  const { worst } = memory();
  const record = worst[state.scene] ?? 0;
  if (to.late > record) {
    remember({ worst: { ...worst, [state.scene]: to.late } });
  }
  const was = angerOf(known ?? from);
  const shown = { late: formatNumber(to.late), blocked: formatNumber(Math.round(to.blocked)), lots: formatNumber(to.lots) };
  const isWon = !to.late && (known ?? from).late > 0;
  const loud = isWon ? "voss" : payer && anger[payer] === 4 && was[payer] < 4 ? payer : null;
  const lines = [];
  if (payer) {
    const more = (key) => formatNumber(Math.round(to[key] - from[key]));
    const change = { lots: more("lots"), week: Math.round(to.week - from.week), blocked: more("blocked"), late: more("late") };
    lines.push([payer, next("pays" + payer, COMPLAINTS[payer](change)), Math.max(3, anger[payer])]);
  }
  if (winner) {
    lines.push([winner, next("thanks" + winner, THANKS[winner]), 0]);
  }
  if (!lines.length) {
    lines.push(next("shrug", SHRUGS));
  }
  drawJury();
  speak(lines[0]);
  if (lines[1]) {
    answerTimer = setTimeout(() => isOn && speak(lines[1]), 5500);
  }
  if (loud && !dialogEl.open && !state.view) {
    const detail =
      loud !== "voss"
        ? ""
        : record > to.late && isWon
          ? `Your record here was ${formatNumber(record)}.`
          : worstReason(state.run);
    showVerdict(loud, anger[loud], VERDICTS[loud](shown)[anger[loud]], detail);
  }
}

/** After a run. `before` is what the three knew until then. The dominoes come first, if they are shown. */
export function judge(before) {
  blame = "";
  if (!isOn) {
    return;
  }
  known = before;
  clearTimeout(answerTimer);
  setTimeout(() => {
    if (isOn && !state.ripple && !state.view && !isRippleWaiting()) {
      speakUp();
    }
  }, 60);
}

/** Who comes first in the plant after a run: with the three around, always the dominoes. */
export const wantsDominoes = () => isOn || hasBets || !!state.setup;

/** Called whenever the draft may have changed. */
export function heckle() {
  if (!isOn) {
    return;
  }
  const { mats, limits, shifts, scene } = state.draft;
  const now = JSON.stringify({ mats, limits, shifts, scene });
  let remark = null;
  if (before && before !== now) {
    const [old, own] = [JSON.parse(before), JSON.parse(now)];
    remark = remarkOn(old, own);
    if (remark) {
      const { lessons } = memory();
      const [lesson, edit] = editsBetween(old, own)
        .map((edit) => [lessons[[scene, edit.key, edit.to].join("|")], edit])
        .find(([known]) => known && PEOPLE.includes(known.who)) ?? [null];
      remark = lesson ? memoryLine({ ...lesson, name: edit.name, to: edit.to }) : remark;
    }
  }
  if (seenRun !== state.run) {
    seenRun = state.run;
    drawJury();
  }
  before = now;
  if (remark) {
    clearTimeout(answerTimer);
    speak(remark);
  }
}

// ---- In and out ----

function noticeAbsence() {
  if (document.hidden) {
    leftAt = Date.now();
    const { late } = factsOf(state.run);
    document.title = late ? `(${formatNumber(late)} late) Dear planner` : "Magda saw you leave";
    return;
  }
  document.title = title;
  const seconds = Math.round((Date.now() - leftAt) / 1000);
  if (leftAt && seconds > 5) {
    const time = seconds < 90 ? seconds + " seconds" : Math.round(seconds / 60) + " minutes";
    speak(["voss", `Dear planner. You were gone for ${time}. The late packs asked for you. Voss`, 3]);
  }
}

const betButton = () =>
  isOn || !state.scene
    ? ""
    : button("bets", hasBets ? "Stop betting" : "Bet on who pays next time", "link wide", "Before each plan, say who will be worse off");

function listenToDominoes() {
  onRipple.done = isOn ? speakUp : hasBets ? settle : null;
  onRipple.footer = () => blame + betButton();
}

/** The bet for everybody: it is asked before each plan, and settled under the domino effect. */
export function toggleBets() {
  hasBets = !hasBets;
  bet = null;
  remember({ bets: hasBets });
  listenToDominoes();
  toast(hasBets ? "Before the next plan, you say who will pay for it." : "No more bets.");
  if (state.ripple) {
    redrawRipple();
  }
}

function turn(on, isLoud = true) {
  isOn = on;
  remember({ on });
  document.body.classList.toggle("chaos", on);
  document.title = title;
  clearTimeout(idleTimer);
  clearTimeout(bubbleTimer);
  clearTimeout(answerTimer);
  bet = null;
  blame = "";
  listenToDominoes();
  document.querySelector(".bet")?.remove();
  endVerdict();
  byId("jury")?.remove();
  const listen = on ? "addEventListener" : "removeEventListener";
  document[listen]("pointermove", stare, { passive: true });
  document[listen]("visibilitychange", noticeAbsence);
  if (!on) {
    return;
  }
  before = null;
  heckle();
  const jury = document.createElement("div");
  jury.id = "jury";
  byId("stage").append(jury);
  drawJury();
  waitForPlayer();
  if (isLoud) {
    showVerdict("magda", 4, ["You let us out.", "Bruno loves a wrench. Dr. Voss loves being right. I love silence. You plan, and one of us stops loving."], `Type ${WORD} again to put us back`, 6000);
  }
}

/** Listens for the word, and comes back after a reload if it was on. */
export function initChaos() {
  let typed = "";
  document.addEventListener(
    "keydown",
    (event) => {
      if (document.querySelector(".verdict") && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        event.stopPropagation(); // this key only sends them away
        endVerdict();
        return;
      }
      if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.target.closest?.("input, select, textarea")) {
        typed = "";
        return;
      }
      typed = (typed + event.key.toLowerCase()).slice(-WORD.length);
      if (typed === WORD) {
        typed = "";
        turn(!isOn);
      }
    },
    true,
  );
  hasBets = memory().bets;
  listenToDominoes();
  if (memory().on) {
    turn(true, false);
  }
}
