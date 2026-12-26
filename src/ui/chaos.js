// A hidden mode. Type the word outside a field and three people take over: they stare, they judge, they remember.
// It changes nothing in the plan, and every number they throw at the player comes from the run or the draft.
import { formatNumber } from "../engine/util.js";
import { byId, dialogEl } from "./dom.js";
import { sound } from "./feel.js";
import { angerOf, factsOf, next, remarkOn } from "./jury.js";
import { lateReason, makerOf } from "./late.js";
import { state } from "./state.js";

const WORD = "chaos";
const KEPT = "lineworks.chaos";

/** { on, worst: { scene: late packs } }: what is kept in this browser. */
function memory() {
  try {
    const { on = false, worst = {} } = JSON.parse(localStorage.getItem(KEPT)) ?? {};
    return { on: on === true, worst: worst && typeof worst == "object" ? worst : {} };
  } catch {
    return { on: false, worst: {} };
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
let seenRun = null; // the run their faces are about
let before = null; // the settings as they were when somebody last spoke about them
let bubbleTimer;
let idleTimer;
let verdictTimer;
let leftAt = 0;
const title = document.title;

// ---- What they say ----

/** Why the largest late order was late, in the words of the report. */
function worstReason(run) {
  const worst = run.sales.reduce((most, sale) => (sale.late > (most?.late ?? 0) ? sale : most), null);
  return worst && `${worst.id}, ${formatNumber(worst.late)} packs late. ${lateReason(worst, makerOf(worst, run), run)}.`;
}

const NAMES = { bruno: "Bruno, filling", magda: "Magda, warehouse", voss: "Dr. Voss, hospital pharmacy" };
/** Headline and a line below it, per person and anger. */
const VERDICTS = {
  voss: ({ late }) => [
    ["Zero late.", "I checked twice. I had a speech ready. I had props."],
    [`${late} late.`, "Small number. I have framed it. It hangs over my bed."],
    [`${late} late.`, "I refresh the tracking page. I refresh it at dinner. I have no more dinner guests."],
    [`${late} late!`, "I named every one of them. Would you like to hear the names?"],
    [`${late} LATE!`, "I no longer sleep. I stand at the dock. The dock knows my name."],
  ],
  magda: ({ blocked }) => [
    [`${blocked} h blocked.`, "I can see the floor. I had forgotten the floor. It is beautiful."],
    [`${blocked} h blocked.`, "I moved my desk outside. It is fine. It rains only on the left side."],
    [`${blocked} h blocked.`, "There is a tray on my chair. There is a tray on the tray. I am the tray."],
    [`${blocked} h blocked!`, "Full. FULL. I put a pallet in my car. I live in the pallet now."],
    [`${blocked} H BLOCKED!`, "I can hear the shelves breathing. They say your name."],
  ],
  bruno: ({ lots }) => [
    [`${lots} lots.`, "I filled. I just filled. Is this what other people call joy?"],
    [`${lots} lots.`, "One wrench. One dream. The wrench is winning."],
    [`${lots} lots.`, "I set up, I tear down, I set up. My children call me 'the changeover'."],
    [`${lots} lots!`, "I dreamed of a large lot. I woke up crying. There was a changeover."],
    [`${lots} LOTS!`, "I am more setup than person now. Do not look at me. LOOK AT ME."],
  ],
};

/** Lines for someone who does nothing. They hold in any plan. */
function idleLine() {
  const { late, blocked } = factsOf(state.run);
  const worst = memory().worst[state.scene];
  return next("idle", [
    ["voss", late ? `You stopped. The ${formatNumber(late)} late packs did not.` : "Nothing is late. So why do I feel nothing?", 2],
    ["magda", `${formatNumber(Math.round(blocked))} hours blocked and you are just looking at me. Say something.`, 3],
    ["bruno", "I can see your cursor. It is not moving. Blink twice if you need a plan.", 2],
    ["voss", worst ? `Remember your ${formatNumber(worst)} late packs? We do. We have a small anniversary.` : "I am not angry. I am writing. It is a long letter.", 3],
  ]);
}

// ---- Faces ----

const SKIN = ["#f2c9a1", "#f0b48c", "#ee9a74", "#ea7a5c", "#e2503f"];
const HAIR = {
  bruno: (skin) =>
    `<path d="M12 58Q10 8 60 8t48 50l-4 52H16Z" fill="#f4f9fb" stroke="#9fc3d2" stroke-width="3"/><ellipse cx="60" cy="64" rx="38" ry="40" fill="${skin}"/>`,
  magda: (skin) =>
    `<ellipse cx="60" cy="66" rx="42" ry="44" fill="${skin}"/><path d="M16 42Q18 4 60 4t44 38Z" fill="#ffc448"/><rect x="8" y="38" width="104" height="9" rx="4" fill="#f0a91e"/><rect x="54" y="2" width="12" height="38" rx="4" fill="#f0a91e"/>`,
  voss: (skin) =>
    `<path d="M10 66Q-4 40 16 26 20 2 44 8q16-12 32 0 26-6 28 18 18 14 6 40Z" fill="#dfe7ea"/><ellipse cx="60" cy="68" rx="40" ry="43" fill="${skin}"/>`,
};
const MOUTHS = [
  '<path d="M38 88q22 22 44 0Z" fill="#6d2323"/>',
  '<path d="M42 93h36" stroke="#6d2323" stroke-width="4" stroke-linecap="round"/>',
  '<path d="M42 97q18-12 36 0" fill="none" stroke="#6d2323" stroke-width="4" stroke-linecap="round"/>',
  '<path d="M40 100q20-22 40 0Z" fill="#6d2323"/><path d="M46 95h28" stroke="#fff" stroke-width="4"/>',
  '<ellipse cx="60" cy="95" rx="20" ry="15" fill="#5a1717"/><path d="M45 86h30" stroke="#fff" stroke-width="5"/><ellipse cx="60" cy="104" rx="10" ry="5" fill="#f36f52"/>',
];

/** A head that stares. The pupils follow --lookx and --looky, see stare(). */
function face(who, anger) {
  const eye = 11 + 1.6 * anger;
  const tilt = 7 * (anger - 1);
  const brow = (x, side) =>
    `<rect x="${x - 14}" y="${41 - 1.5 * anger}" width="28" height="6" rx="3" fill="#3a2a22" transform="rotate(${side * tilt} ${x} 44)"/>`;
  const vein = anger > 2 ? '<path d="M88 24l6 7-7 5 8 7" fill="none" stroke="#b3261e" stroke-width="3" stroke-linecap="round"/>' : "";
  const eyes = [42, 78]
    .map(
      (x) =>
        `<circle cx="${x}" cy="62" r="${eye}" fill="#fff" stroke="${who === "voss" ? "#355261" : "#0002"}" stroke-width="${who === "voss" ? 4 : 1}"/>` +
        `<circle class="pupil" cx="${x}" cy="62" r="${Math.max(3, 6.5 - 0.8 * anger)}" fill="#1b2226"/>`,
    )
    .join("");
  return `<svg viewBox="0 0 120 116" aria-hidden="true">${HAIR[who](SKIN[anger])}${eyes}${brow(42, 1)}${brow(78, -1)}${vein}${MOUTHS[anger]}</svg>`;
}

function drawJury() {
  const jury = byId("jury");
  if (!jury) {
    return;
  }
  const anger = angerOf(factsOf(state.run));
  jury.innerHTML =
    Object.keys(NAMES)
      .map((who) => `<div class="juror anger${anger[who]}" data-who="${who}">${face(who, anger[who])}</div>`)
      .join("") + '<div class="rant" role="status" hidden></div>';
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
    for (const head of document.querySelectorAll(".juror, .verdict .head")) {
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
    if (!state.playing && !dialogEl.open && !state.view) {
      speak(idleLine());
    }
    waitForPlayer();
  }, 40000);
}

// ---- The verdict: it takes the whole screen ----

function endVerdict() {
  clearTimeout(verdictTimer);
  document.querySelector(".verdict")?.remove();
}

function showVerdict(who, anger, [headline, text], detail, lasts = 4600) {
  endVerdict();
  const box = document.createElement("div");
  box.className = `verdict anger${anger}`;
  box.innerHTML = `<div class="rays"></div><div class="head">${face(who, anger)}</div><h2></h2><p></p><small></small><em>Click or press any key. They will still be here.</em>`;
  box.querySelector("h2").textContent = headline;
  box.querySelector("p").textContent = text;
  box.querySelector("small").textContent = [NAMES[who], detail].filter(Boolean).join(" · ");
  box.onclick = endVerdict;
  document.body.append(box);
  sound(anger > 1 ? "doom" : "choir");
  verdictTimer = setTimeout(endVerdict, lasts);
}

/** After a run: who was hurt most speaks. `from` is what the three knew before it. */
export function judge(from) {
  if (!isOn) {
    return;
  }
  const facts = factsOf(state.run);
  const [was, anger] = [angerOf(from), angerOf(facts)];
  const people = Object.keys(NAMES);
  const loss = { voss: facts.late - from.late, magda: (facts.blocked - from.blocked) * 3, bruno: (facts.lots - from.lots) * 10 };
  const isWon = people.every((who) => anger[who] < 2) && !facts.late;
  const hurt = [...people].sort((a, b) => anger[b] - was[b] - (anger[a] - was[a]) || loss[b] - loss[a]);
  // Nobody was hurt: then whoever is angriest anyway.
  const who = isWon ? "voss" : loss[hurt[0]] > 0 ? hurt[0] : [...people].sort((a, b) => anger[b] - anger[a])[0];
  const { worst } = memory();
  const record = worst[state.scene] ?? 0;
  const grudge =
    facts.late > record && record
      ? `Your worst plan here so far. The old record was ${formatNumber(record)}.`
      : record > facts.late
        ? `We still remember your ${formatNumber(record)}.`
        : "";
  if (facts.late > record) {
    remember({ worst: { ...worst, [state.scene]: facts.late } });
  }
  const shown = { late: formatNumber(facts.late), blocked: formatNumber(Math.round(facts.blocked)), lots: formatNumber(facts.lots) };
  const verdict = VERDICTS[who](shown)[anger[who]];
  const detail = who === "voss" ? [worstReason(state.run), grudge].filter(Boolean).join(" ") : grudge;
  drawJury();
  setTimeout(() => {
    if (!isOn) {
      return;
    }
    if (dialogEl.open || state.view) {
      speak([who, verdict.join(" "), anger[who]]); // something else needs the screen
    } else {
      showVerdict(who, anger[who], verdict, detail);
    }
  }, 60);
}

/** Called whenever the draft may have changed. */
export function heckle() {
  if (!isOn) {
    return;
  }
  const { mats, limits, shifts, scene } = state.draft;
  const now = JSON.stringify({ mats, limits, shifts, scene });
  const remark = before && before !== now && remarkOn(JSON.parse(before), JSON.parse(now));
  if (seenRun !== state.run) {
    seenRun = state.run;
    drawJury();
  }
  before = now;
  if (remark) {
    speak(remark);
  }
}

// ---- In and out ----

function noticeAbsence() {
  if (document.hidden) {
    leftAt = Date.now();
    const { late } = factsOf(state.run);
    document.title = late ? `(${formatNumber(late)} late) Dr. Voss is waiting` : "Magda can see you left";
    return;
  }
  document.title = title;
  const seconds = Math.round((Date.now() - leftAt) / 1000);
  if (leftAt && seconds > 5) {
    const time = seconds < 90 ? seconds + " seconds" : Math.round(seconds / 60) + " minutes";
    speak(["voss", `You were gone for ${time}. I counted. Out loud.`, 3]);
  }
}

function turn(on, isLoud = true) {
  isOn = on;
  remember({ on });
  document.body.classList.toggle("chaos", on);
  document.title = title;
  clearTimeout(idleTimer);
  clearTimeout(bubbleTimer);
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
    showVerdict("magda", 4, ["YOU LET US OUT.", "Bruno fills. Magda stores. Dr. Voss waits. You disappoint one of us. Always."], `Type ${WORD} again to put us back`, 6000);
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
  if (memory().on) {
    turn(true, false);
  }
}
