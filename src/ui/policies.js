// "Which plan is better?": plays the plans over many futures, beside the page, and shows what that says.
import { configAt } from "../engine/prepare.js";
import { CAUSES, scorecard } from "../engine/review.js";
import {
  COSTS,
  COUNTS,
  GROUPS,
  JOINT_EFFECT,
  LUCK,
  VERDICTS,
  createStudy,
  describePlan,
  futures,
  inFuture,
  playCard,
  refusePlans,
  sameStart,
} from "../engine/study.js";
import { clone, formatNumber } from "../engine/util.js";
import { withWorld } from "../engine/world.js";
import { button, byId, chip, dialogEl } from "./dom.js";
import { confirmDialog, dialogActions, openDialog, toast } from "./dialogs.js";
import { downloadTable } from "./exports.js";
import { money, oneDecimal, percent } from "./format.js";
import { note, section, segments, sheet, table, tableRow } from "./parts.js";
import { renderReport, showView } from "./reports.js";
import { keepSession, refreshAll } from "./run.js";
import { recompute, sameData, state } from "./state.js";

const cache = new Map(); // the cards that were played, for as long as the page is open
let count = 20;
let asked = null; // the study that was started last: { study, code, seeds, fresh, running, stop }

const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** A plan is played in every future, so the one it was kept in does not matter. */
const inThisWorld = (config) => ({
  ...withWorld(config, { world: state.config.world, missed: state.config.site.pickup.missed }),
  manual: { buy: false, make: false }, // a study places and releases everything itself
});

/** The plans: [{ name, config, refused }], the baseline first. */
function plansNow() {
  const base = configAt(state.base.opening, state.base.decisions, Infinity);
  const list = [
    ["Baseline", base],
    ["Current plan", state.config],
    ...state.policies.map((config, k) => ["Plan " + "CD"[k], config]),
  ].map(([name, config]) => ({ name, config: inThisWorld(config) }));
  return list.map((plan) => ({ ...plan, refused: sameStart(list[0].config, plan.config) }));
}

const playable = (plans) => plans.filter(({ refused }) => !refused);

/** Why nothing can be played, or null. */
const refusal = (plans) =>
  playable(plans).length < 2
    ? "No plan here can be compared with the baseline. Set the current plan as baseline to go on from it."
    : refusePlans(playable(plans).map(({ config }) => config));

/** Two studies with the same code are about the same plans: the future on the screen does not count. */
const codeOf = (plans) =>
  JSON.stringify(
    playable(plans).map(({ name, config }) => {
      const { world, site, ...rest } = config;
      return [name, rest, world.dial, { ...site, pickup: { ...site.pickup, missed: null } }];
    }),
  );

// ---- Playing ----

/** Plays the runs of a study one by one. A worker keeps the page free; without one the page does it. */
function play(entry) {
  const { study } = entry;
  let worker = null;
  let waiting = null; // the run the worker has now
  const isOver = () => asked !== entry || !entry.running;
  const finish = () => {
    entry.running = false;
    worker?.terminate();
    if (state.view === 3) {
      renderReport();
    } else {
      toast("The futures are played", { compare: "See the result" });
    }
  };
  const next = () => {
    if (isOver()) {
      return;
    }
    showProgress();
    waiting = study.next();
    if (!waiting) {
      finish();
    } else if (worker) {
      worker.postMessage({ id: waiting.key, config: waiting.config });
    } else {
      setTimeout(() => !isOver() && answered(waiting.key, playCard(waiting.config, scorecard)), 15);
    }
  };
  const answered = (key, answer) => {
    study.take(key, answer);
    next();
  };
  const withoutWorker = () => {
    worker?.terminate();
    worker = null;
    next();
  };
  entry.stop = () => {
    entry.running = false;
    worker?.terminate();
  };
  entry.running = true;
  try {
    const url = URL.createObjectURL(new Blob([byId("engine").textContent], { type: "text/javascript" }));
    worker = new Worker(url);
    worker.onmessage = ({ data: { id, ...answer } }) => !isOver() && answered(id, answer);
    worker.onerror = (event) => {
      event.preventDefault();
      if (!isOver()) {
        withoutWorker();
      }
    };
  } catch {
    worker = null;
  }
  next();
}

function start(fresh) {
  const plans = plansNow();
  const refused = refusal(plans);
  if (refused) {
    toast(refused);
    return;
  }
  asked?.stop();
  const seeds = futures(count, fresh);
  asked = { study: createStudy({ plans: playable(plans), seeds, cache }), code: codeOf(plans), seeds, fresh };
  play(asked);
  renderReport();
}

/** Another plant: nothing that was played for the old one is of use. */
export function endStudy() {
  asked?.stop();
  asked = null;
  cache.clear();
}

const progressText = () => {
  const { run, total } = asked.study.progress();
  return `Run ${run} of ${total}`;
};

function showProgress() {
  const place = byId("studyProgress");
  if (place && asked.study.progress().total) {
    const { run, total } = asked.study.progress();
    place.querySelector("b").textContent = progressText();
    place.querySelector("progress").value = (run - 1) / total;
  }
}

// ---- The sheet ----

/** Never "-€0". */
const signedMoney = (value) => (Math.round(value) < 0 ? "-" : "") + money(Math.abs(value));
const MEASURES = [
  ["service", "On time", percent, (value) => oneDecimal(value) + " points"],
  ["value", "Average stock value", money, signedMoney],
  ["cost", "Total cost", money, signedMoney],
];
const plus = (value, write) => (/[1-9]/.test(write(value)) && value > 0 ? "+" : "") + write(value);
const TONES = { [VERDICTS.better]: "ok", [VERDICTS.worse]: "bad" };

/** The range as a line, with a mark at no difference. */
function rangeLine({ mean, low, high }, reach) {
  const x = (value) => 60 + (54 * value) / (reach || 1);
  return (
    `<svg class="range" viewBox="0 0 120 18" aria-hidden="true"><path d="M4 9H116" stroke="#e0e9e6" stroke-width="2"/>` +
    `<path d="M60 1V17" stroke="#809ba8" stroke-width="1.5"/>` +
    `<path d="M${x(low)} 9H${x(high)}" stroke="#169b81" stroke-width="5" stroke-linecap="round"/>` +
    `<circle cx="${x(mean)}" cy="9" r="4.5" fill="#17342d"/></svg>`
  );
}

function verdictTable(base, others) {
  const rows = others.flatMap(({ name, mean, against }) =>
    MEASURES.map(([key, label, format, change], k) => {
      const pair = against[key];
      const reach = Math.max(
        ...others.flatMap((plan) => [plan.against[key].low, plan.against[key].high].map(Math.abs)),
      );
      return tableRow(
        [
          (others.length > 1 && !k ? `<b>${name}</b><br>` : "") + label,
          chip(pair.verdict, TONES[pair.verdict] ?? ""),
          `<b>${plus(pair.mean, change)}</b>`,
          rangeLine(pair, reach) + `<small>${change(pair.low)} to ${change(pair.high)}</small>`,
          format(base.mean[key]),
          format(mean[key]),
          `${pair.better} / ${pair.equal} / ${pair.worse}`,
        ],
        "",
        k ? "" : "first",
      );
    }),
  );
  return table(
    [
      "Average per future",
      "Verdict",
      "Difference",
      "Range of the true difference",
      "Baseline",
      others.length > 1 ? "Plan" : others[0].name,
      "Better / equal / worse",
    ],
    rows,
  );
}

/** One button per future: how many points more or less on time than the baseline. */
function futureStrip(result, plan, k) {
  const [base] = result.plans;
  return (
    `<div class="futures">` +
    result.seeds
      .map((seed, n) => {
        const change = Math.round((plan.cards[n].service - base.cards[n].service) * 10) / 10;
        const tone = change > 0 ? "ok" : change < 0 ? "bad" : "";
        return button(
          `future:${k}:${n}`,
          `<small>${seed}</small>${plus(Math.round(change), formatNumber)}`,
          tone,
          `Future ${seed}: ${plus(change, oneDecimal)} points on time`,
        );
      })
      .join("") +
    "</div>"
  );
}

function details({ plans }) {
  const rows = (names, read, write = (value) => formatNumber(Math.round(value))) =>
    names.map(([key, label]) => tableRow([label, ...plans.map(({ mean }) => write(read(mean)[key]))]));
  const block = (title, list) => table([title, ...plans.map(({ name }) => name)], list);
  return section(
    "studyDetails",
    "Averages behind it",
    "ClipboardList",
    block(
      "Late packs",
      rows([...CAUSES.entries()], ({ causes }) => causes),
    ) +
      block(
        "Cost",
        rows(
          Object.entries(COSTS).map(([key, label]) => [key, capital(label)]),
          ({ lines }) => lines,
          money,
        ),
      ) +
      block(
        "Stock value",
        rows(
          Object.entries(GROUPS).map(([key, label]) => [key, capital(label)]),
          (mean) => mean,
          money,
        ),
      ) +
      block(
        "Hours the lines lost",
        rows(
          [
            ["waiting", "Waiting for components"],
            ["repair", "Repairs"],
            ["people", "Waiting for people"],
            ["blocked", "Blocked"],
          ],
          ({ hours }) => hours,
        ),
      ),
  );
}

function resultPart() {
  const { study, fresh } = asked;
  const result = study.result();
  if (!result) {
    return study.error ? `<div class="helper">${study.error}</div>` : "";
  }
  const [base, ...others] = result.plans;
  const left = result.left.map((text) => `<div class="helper">${text}</div>`).join("");
  if (result.seeds.length < 2) {
    return left + `<div class="helper">${VERDICTS.few}.</div>`;
  }
  const told = others
    .map((plan, k) => {
      const { differs, sentences } = plan;
      const texts = [sentences.service, sentences.why, sentences.value, sentences.cost];
      return (
        `<div class="told"><h3>${plan.name}</h3>` +
        (differs.length
          ? `<p>${differs.join(". ")}.${differs.length > 1 ? " " + JOINT_EFFECT : ""}</p>`
          : "<p>The same as the baseline.</p>") +
        (differs.length
          ? `<ul>${texts
              .filter(Boolean)
              .map((text) => `<li>${text}</li>`)
              .join("")}</ul>` + futureStrip(result, plan, k + 1)
          : "") +
        "</div>"
      );
    })
    .join("");
  return (
    `<div class="helper">Played in futures ${result.seeds[0]} to ${result.seeds.at(-1)}${fresh ? ", which are new to these plans" : ""}.</div>` +
    left +
    verdictTable(base, others) +
    `<div class="helper">${LUCK}</div>` +
    told +
    '<div class="helper">Points on time against the baseline, per future. Select one to see it, or to open it in the plant.</div>' +
    `<div class="below">${details(result)}</div>`
  );
}

/** The first sheet of Compare in a world. */
export function studySheet() {
  if (!state.config.world) {
    return "";
  }
  const plans = plansNow();
  const refused = refusal(plans);
  const isMine = asked?.code === codeOf(plans);
  const { running } = asked ?? {};
  const done = isMine && !running && asked.study.result();
  const isNew =
    state.policies.length < 2 && plans.slice(2).every(({ config }) => !sameData(config, plans[1].config));
  const rows = plans.map(({ name, config, refused: why }, k) => {
    const differs = k ? describePlan(plans[0].config, config) : [];
    return tableRow([
      `<b>${name}</b>`,
      why ?? (k ? differs.join("<br>") || "Nothing" : "—"),
      k > 1 ? button("dropPlan:" + (k - 2), "Delete", "link", "Delete " + name) : "",
    ]);
  });
  let controls;
  if (running && isMine) {
    controls =
      `<div class="playing" id="studyProgress"><b>${progressText()}</b><progress max="1" value="0"></progress>` +
      button("stopStudy", "Stop", "secondary") +
      "</div>";
  } else {
    const isPaused = isMine && !done && !asked.study.error && asked.study.next();
    controls =
      `<div class="playing">` +
      `<span>Futures</span>${segments("futureCount", COUNTS, COUNTS.indexOf(count))}` +
      (isPaused ? button("continueStudy", "Continue", "primary") : "") +
      button("playStudy", isPaused ? "Start again" : "Play", isPaused ? "secondary" : "primary") +
      (done ? button("freshStudy", "Check on new futures", "secondary") : "") +
      (done ? button("cardcsv", "CSV", "secondary") : "") +
      "</div>" +
      (refused
        ? `<div class="helper">${refused}</div>`
        : isPaused
          ? `<div class="helper">Stopped after ${asked.study.progress().run - 1} of ${asked.study.progress().total} runs. The result shows once all are played, so that a good start does not decide.</div>`
          : "");
  }
  return `<div id="study">${sheet(
    "Which plan is better?",
    '<div class="helper">One future can be luck. Here every plan is played from day 1 in the same futures, with all orders placed and released by itself. Your decisions by hand belong to one future and are left out.</div>' +
      `<div class="plans">${table(["Plan", "Differs from the baseline in", ""], rows)}</div>` +
      controls +
      (isMine && !running ? resultPart() : ""),
    isNew ? button("keepPlan", "Keep this plan", "secondary") : "",
  )}</div>`;
}

// ---- One future ----

function futureDialog(k, n) {
  const { plans, seeds } = asked.study.result();
  const pair = [plans[0], plans[k]];
  const cards = pair.map(({ cards: list }) => list[n]);
  const row = (label, read) => tableRow([label, ...cards.map(read)]);
  openDialog(
    "Future " + seeds[n],
    table(
      ["", ...pair.map(({ name }) => name)],
      [
        ...MEASURES.map(([key, label, format]) => row(label, (card) => format(card[key]))),
        row("Late packs", ({ late }) => formatNumber(late)),
        ...CAUSES.map((cause, c) => row(cause, ({ causes }) => formatNumber(causes[c]))),
      ],
    ) +
      note("Open it to see both plans in this future: the plan in the plant, the baseline next to it.") +
      dialogActions("", `openFuture:${k}:${n}`, "Open this future"),
    "future",
  );
}

function openFuture(k, n, confirmed = false) {
  const { plans, seeds } = asked.study.result();
  if (!confirmed && (state.decisions.length || !sameData(state.draft, state.config))) {
    state.pending = () => openFuture(k, n, true);
    confirmDialog(
      "Open future " + seeds[n] + "?",
      "This starts the plant again from day 1. Your decisions and pending edits are lost.",
      "pendingNow",
      "Open",
    );
    return;
  }
  dialogEl.close();
  const [base, plan] = [plans[0], plans[k]].map(({ config }) => inFuture(config, seeds[n]));
  state.base = { opening: base, decisions: [] };
  state.opening = plan;
  state.decisions = [];
  recompute();
  refreshAll(false);
  showView(3);
  toast("This is future " + seeds[n]);
}

/** One line per plan and future, with the code that shows that the plans had the same world. */
function exportCards() {
  const { plans, seeds } = asked.study.result();
  const rows = plans.flatMap(({ name, cards }) =>
    cards.map((card, n) => [
      name,
      seeds[n],
      card.world,
      card.service,
      card.late,
      ...card.causes,
      card.value,
      card.cost,
      ...Object.keys(COSTS).map((key) => card.lines[key]),
      ...Object.values(card.hours),
    ]),
  );
  downloadTable("Lineworks-futures.csv", [
    [
      "Plan",
      "Future",
      "World code",
      "On time %",
      "Late packs",
      ...CAUSES,
      "Average stock value",
      "Total cost",
      ...Object.values(COSTS).map((label) => "Cost: " + label),
      ...Object.keys(asked.study.result().plans[0].cards[0].hours).map((key) => "Hours: " + key),
    ],
    ...rows,
  ]);
}

/** True if the action belonged to this sheet. */
export function policyAction(action, first, [second] = []) {
  if (action === "futureCount") {
    count = COUNTS[+first];
    renderReport();
  } else if (action === "playStudy" || action === "freshStudy") {
    start(action === "freshStudy");
  } else if (action === "stopStudy") {
    asked.stop();
    renderReport();
  } else if (action === "continueStudy") {
    play(asked);
    renderReport();
  } else if (action === "keepPlan") {
    state.policies.push(clone(state.config));
    keepSession();
    renderReport();
    toast("Kept as Plan " + "CD"[state.policies.length - 1]);
  } else if (action === "dropPlan") {
    state.policies.splice(+first, 1);
    keepSession();
    renderReport();
  } else if (action === "future") {
    futureDialog(+first, +second);
  } else if (action === "openFuture") {
    openFuture(+first, +second);
  } else if (action === "cardcsv") {
    exportCards();
  } else {
    return false;
  }
  return true;
}
