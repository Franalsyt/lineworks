// How the page answers a hand: presses, figures that roll, sounds, and what the plant does about a result.
// It only decorates. With "reduced motion" nothing moves, and every figure and message is the same.
import { ICONS } from "./icons.js";
import { byId, dialogEl } from "./dom.js";
import { money } from "./format.js";
import { METRICS, changeOf } from "./metrics.js";
import { state } from "./state.js";

const SPRING = "cubic-bezier(.3,1.7,.5,1)";
const isCalm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function animate(element, frames, options) {
  if (element && !isCalm()) {
    element.animate(frames, options);
  }
}

const kept = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

function keep(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // It holds until the page is closed.
  }
}

// ---- Sound: a few soft notes, only as the answer to something the player did ----

let muted = kept("lineworks.sound") === "off";
let audio;

/** Per sound: the notes as [frequency, start, length, loudness]. */
const SOUNDS = {
  up: [[587, 0, 0.07, 0.03]],
  down: [[440, 0, 0.07, 0.03]],
  pick: [[523, 0, 0.06, 0.025]],
  same: [[392, 0, 0.16, 0.04]],
  doom: [
    [55, 0, 1.5, 0.16],
    [110, 0, 1.4, 0.09],
    [116.5, 0.12, 1.3, 0.09],
    [155.6, 0.5, 1.1, 0.07],
  ],
  choir: [
    [523, 0, 1.2, 0.04],
    [659, 0.06, 1.2, 0.04],
    [784, 0.12, 1.2, 0.04],
    [1047, 0.18, 1.3, 0.04],
  ],
  better: [
    [523, 0, 0.14, 0.045],
    [659, 0.08, 0.14, 0.045],
    [784, 0.16, 0.3, 0.05],
  ],
  worse: [
    [392, 0, 0.18, 0.035],
    [330, 0.13, 0.3, 0.035],
  ],
  goal: [
    [523, 0, 0.16, 0.05],
    [659, 0.1, 0.16, 0.05],
    [784, 0.2, 0.16, 0.05],
    [1047, 0.32, 0.5, 0.055],
    [784, 0.32, 0.5, 0.03],
  ],
};

export function sound(name) {
  if (muted || !window.AudioContext) {
    return;
  }
  audio ??= new AudioContext();
  audio.resume();
  for (const [pitch, start, length, loudness] of SOUNDS[name]) {
    const tone = audio.createOscillator();
    const level = audio.createGain();
    const at = audio.currentTime + 0.01 + start;
    tone.type = "triangle";
    tone.frequency.value = pitch;
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(loudness, at + 0.012);
    level.gain.exponentialRampToValueAtTime(0.0001, at + length);
    tone.connect(level).connect(audio.destination);
    tone.start(at);
    tone.stop(at + length + 0.02);
  }
}

export function renderSound() {
  const button = byId("sound");
  const title = muted ? "Turn sound on" : "Turn sound off";
  button.innerHTML = ICONS[muted ? "VolumeX" : "Volume2"];
  button.title = title;
  button.setAttribute("aria-label", title);
}

export function toggleSound() {
  muted = !muted;
  keep("lineworks.sound", muted ? "off" : "on");
  renderSound();
  sound("pick");
}

// ---- Presses ----

const GROUPS = "#views, #tabs, .segments";

/**
 * A click often redraws the control it was made on, so the answer is played on the one now in its place:
 * a small bounce, the selection sliding over from where it was, a figure rolling up or down.
 */
function answerPress(event) {
  const pressed = event.target.closest?.("[data-action], .tag, .boardchip");
  if (!pressed) {
    return;
  }
  const { action } = pressed.dataset;
  const [verb] = (action ?? "").split(":");
  const by = verb === "step" ? Number(action.split(":").at(-1)) : 0;
  if (by) {
    sound(by > 0 ? "up" : "down");
  } else if (verb === "pick") {
    sound("pick");
  }
  if (isCalm()) {
    return;
  }
  const from = pressed.closest(GROUPS)?.querySelector(".selected")?.getBoundingClientRect();
  requestAnimationFrame(() => {
    const root = dialogEl.open ? dialogEl : document;
    const now = pressed.isConnected ? pressed : root.querySelector(`[data-action="${CSS.escape(action)}"]`);
    if (!now?.offsetWidth) {
      return;
    }
    if (from && now.closest(GROUPS) && now.classList.contains("selected")) {
      slide(now, from);
      return;
    }
    const share = Math.min(0.12, 7 / now.offsetWidth); // the same few pixels for a small and a wide control
    animate(now, { scale: [1 - share, 1 + share / 2, 1] }, { duration: 260, easing: "ease-out" });
    if (by) {
      animate(
        now.parentElement.querySelector("input"),
        { transform: [`translateY(${by > 0 ? 11 : -11}px)`, "none"], opacity: [0.2, 1] },
        { duration: 240, easing: SPRING },
      );
    }
  });
}

/** The mark of a selection comes from the place it had before. */
function slide(selected, from) {
  const to = selected.getBoundingClientRect();
  if (Math.abs(from.top - to.top) > 4 || Math.abs(from.left - to.left) < 1) {
    return;
  }
  const transform = [`translateX(${from.left - to.left}px) scaleX(${from.width / to.width})`, "none"];
  animate(
    selected,
    { transform },
    {
      duration: 280,
      easing: "cubic-bezier(.3,1.3,.5,1)",
      pseudoElement: "::after",
    },
  );
}

export function bindFeel() {
  document.addEventListener("click", answerPress, true); // before the page is redrawn
  renderSound();
}

// ---- The result of a run ----

/**
 * What a run means to the player: "better", "worse" or "same". Packs on time decide. If they did not change,
 * the other figures do, but only if they agree: less blocked time for more spending is neither.
 */
export function moodOf(from, to) {
  const verdict = (metric) => changeOf(metric, from, to)?.better;
  const service = verdict(METRICS.find(([, , key]) => key === "service"));
  const others = [...METRICS, [, , "siteCost", money, ""]].map(verdict);
  const isBetter = service ?? others.includes(true);
  const isWorse = service == null ? others.includes(false) : !service;
  return isBetter === isWorse ? "same" : isBetter ? "better" : "worse";
}

/** The digits that changed roll in: from below when the figure rose, from above when it fell. */
export function rollFigure(element, before, up) {
  const text = element.textContent;
  if (isCalm() || text === before) {
    return;
  }
  const old = before.padStart(text.length);
  const shift = old.length - text.length;
  element.replaceChildren(
    ...[...text].map((sign, k) => {
      const digit = document.createElement("span");
      digit.className = "digit";
      digit.textContent = sign;
      if (sign !== old[k + shift]) {
        animate(
          digit,
          { transform: [`translateY(${up ? 0.8 : -0.8}em)`, "none"], opacity: [0, 1] },
          { duration: 420, delay: 45 * k, easing: SPRING, fill: "backwards" },
        );
      }
      return digit;
    }),
  );
}

/** The plant and a sound answer a finished run. */
export function reactToRun(from, to) {
  const mood = moodOf(from, to);
  sound(mood);
  state.floorView?.react?.(mood);
}

// ---- A goal ----

/** The scenarios whose goal was reached in this browser, by number. */
export function goalsWon() {
  try {
    const won = JSON.parse(kept("lineworks.won"));
    return Array.isArray(won) ? won.filter(Number.isInteger) : [];
  } catch {
    return [];
  }
}

export function celebrate(scene) {
  keep("lineworks.won", JSON.stringify([...new Set([...goalsWon(), scene])]));
  sound("goal");
  state.floorView?.react?.("goal");
  if (!isCalm()) {
    throwPacks();
  }
}

const COLORS = ["#f29a3f", "#efdf72", "#2eaf90", "#4fc9a4", "#ffffff", "#e57352"];

/** Vials and packs fly up from the middle of the screen, for a second and a half. */
function throwPacks() {
  const canvas = document.createElement("canvas");
  canvas.className = "party";
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  canvas.popover = "manual"; // over the open dialog, and no click lands on it
  document.body.append(canvas);
  canvas.showPopover();
  const context = canvas.getContext("2d");
  const pieces = Array.from({ length: 80 }, (_, k) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
    const speed = 450 + Math.random() * 650;
    return {
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      turn: Math.random() * 6,
      spin: (Math.random() - 0.5) * 14,
      color: COLORS[k % COLORS.length],
      isVial: k % 2,
    };
  });
  const began = performance.now();
  const draw = () => {
    const t = (performance.now() - began) / 1000;
    if (t > 1.6) {
      canvas.remove();
      return;
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.globalAlpha = Math.min(1, (1.6 - t) * 2.5);
    for (const { vx, vy, turn, spin, color, isVial } of pieces) {
      context.save();
      context.translate(canvas.width / 2 + vx * t, canvas.height * 0.42 + vy * t + 750 * t * t);
      context.rotate(turn + spin * t);
      context.fillStyle = color;
      context.strokeStyle = "#1d333740";
      context.beginPath();
      context.roundRect(...(isVial ? [-4, -7, 8, 16, 3] : [-8, -6, 16, 12, 2]));
      context.fill();
      context.stroke();
      context.fillStyle = "#107e69";
      context.fillRect(...(isVial ? [-3, -11, 6, 4] : [-8, -1.5, 16, 3]));
      context.restore();
    }
    requestAnimationFrame(draw);
  };
  draw();
}

// ---- While the plant runs ----

let waiting = 0;
let isLate = false;
let shoutedAt = -Infinity;

/** Says over the customers what has just left the plant. Close shipments are told as one. */
export function tellShipments(run, before, now, format) {
  const { events, des } = run;
  for (let k = des.upper(events, before, "t"); k < events.length && events[k].t <= now; k++) {
    const { why, q, d, ref } = events[k];
    if (why === "Shipped" && q < 0) {
      waiting -= q;
      isLate ||= d + 1 > Number(ref.slice(-2)); // "Due D05" is day 4
    }
  }
  if (waiting && performance.now() - shoutedAt > 700) {
    shoutedAt = performance.now();
    state.floorView?.shout?.(format(waiting) + " packs shipped" + (isLate ? ", some late" : ""), isLate);
    waiting = 0;
    isLate = false;
  }
}
