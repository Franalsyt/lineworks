import { judge, wantsDominoes } from "./chaos.js";
import { openRipple, rippleAfterDialog } from "./ripple.js";
import { factsOf } from "./jury.js";
import { decisionsUntil, prepareConfig } from "../engine/prepare.js";
import { clone } from "../engine/util.js";
import { createScenario } from "../engine/scenarios.js";
import { dialogEl } from "./dom.js";
import { timestamp } from "./format.js";
import { checkHours } from "./savefile.js";
import { adoptGame, currentGame, runGame, sameData, saveSession, state, matchBaseline } from "./state.js";
import { beforeLast, lastMoved } from "./board.js";
import { SERVICE_GOALS, resultText } from "./metrics.js";
import { reactToRun } from "./feel.js";
import { renderHeader, showChange } from "./header.js";
import { renderDesk } from "./desk.js";
import { goToTime, renderTimeline, replayBlock, showPlant, stopPlayback } from "./playback.js";
import { renderReport } from "./reports.js";
import {
  confirmDialog,
  dialogActions,
  goalDialog,
  hideToast,
  issuesDialog,
  openDialog,
  toast,
} from "./dialogs.js";

export function startLotExperiment() {
  if (!sameData(state.draft, state.config)) {
    confirmDialog(
      "Run with your edits?",
      "This experiment sets the filled vial to FX with a fixed lot of 1,440 units. Your other pending edits will also be applied.",
      "demoNow",
      "Run experiment",
    );
    return;
  }
  runLotExperiment();
}

const RESTART_WARNING =
  "Running from day 1 starts a new factory and removes #. To keep them, replan from the clock position instead.";

export function runLotExperiment(confirmed = false) {
  const erased = confirmed ? 0 : state.decisions.length;
  if (!eraseCheck(erased, RESTART_WARNING, () => runLotExperiment(true))) {
    return;
  }
  dialogEl.close();
  state.draft.mats[1].lot = "FX";
  state.draft.mats[1].size = 1440;
  runMrp(true, true);
}

export function refreshAll(keepPlace = true) {
  stopPlayback();
  hideToast(); // it tells about the run before, and so does its Undo
  renderHeader();
  renderTimeline();
  renderDesk(keepPlace);
  renderReport();
  keepSession();
}

let warned = false;

/** Saves the session, and tells the player once if that no longer works. */
export function keepSession() {
  const problem = saveSession();
  if (problem && !warned) {
    const text =
      problem === "storage"
        ? "This browser cannot keep your game. Use Save scenario to keep it."
        : "A value in this game is out of range, so it is not kept after you close the page.";
    setTimeout(() => toast(text), 2500);
  }
  warned = !!problem;
}

/** Edits without the receipts the player unlocked: the plan makes its own supply for those. */
function readyDraft(draft = state.draft) {
  const config = clone(draft);
  config.orders = config.orders.filter((order) => order.type < 3 || order.locked);
  if (config.site) {
    checkHours(config.site);
  }
  return prepareConfig(config);
}

/** Asks first when a change would erase decisions; `confirmed` skips the question. */
function eraseCheck(count, message, action) {
  if (!count) {
    return true;
  }
  const decisions = count === 1 ? "1 decision" : count + " decisions";
  state.pending = action;
  confirmDialog("Remove " + decisions + "?", message.replace("#", decisions), "pendingNow", "Continue");
  return false;
}

/** True if the run on the screen meets the goal with all the sales the scenario came with, or in its world. */
function meetsGoal() {
  const { service, total } = state.run.kpi;
  if (!state.scene || !(service >= SERVICE_GOALS[state.scene])) {
    return false;
  }
  const { world, orders } = createScenario(state.scene);
  if (world) {
    return sameData(state.opening.world, world);
  }
  return total >= orders.filter(({ type }) => type === 0).reduce((qty, order) => qty + order.q, 0);
}

/** Runs the 28 days again from the start with the edited data. */
export function runMrp(replay = false, confirmed = false) {
  const erased = confirmed ? 0 : state.decisions.length;
  if (!eraseCheck(erased, RESTART_WARNING, () => runMrp(replay, true))) {
    return;
  }
  dialogEl.close();
  try {
    const opening = readyDraft();
    const same = !state.decisions.length && sameData(opening, readyDraft(state.config));
    const game = same ? currentGame() : { opening, decisions: [] };
    const run = same ? state.run : runGame(game);
    const { kpi } = state.run;
    const known = factsOf(state.run);
    adoptGame(game, run);
    matchBaseline(); // the edits may have drawn another future
    showChange(kpi);
    const { buy, make, issue, confirm } = game.opening.manual;
    const isByHand = buy || make || issue || confirm;
    if (isByHand) {
      // The player decides now, so nothing is due before the clock starts.
      state.time = 0;
      state.day = 0;
      state.tab = 3;
    }
    refreshAll();
    judge(known);
    let message = same ? "Nothing changed, so the result is the same." : resultText(kpi, run.kpi);
    if (isByHand) {
      message = "Planned. Nothing you took over moves until you place, release or post it.";
    }
    if (replay && !run.issues.length) {
      const block = run.des.blocks.find((candidate) => candidate.l === 1 && candidate.b - candidate.a >= 5);
      if (block) {
        replayBlock(block);
        toast(message);
        return;
      }
      message = "No filler blockage with these settings. " + message;
    }
    const isWon = meetsGoal() && !same && !run.issues.length;
    if (!isWon) {
      reactToRun(kpi, run.kpi); // a goal has its own answer
    }
    if (run.issues.length) {
      toast(message);
      issuesDialog();
    } else if (isWon) {
      goalDialog(true);
      if (wantsDominoes()) {
        rippleAfterDialog();
      }
    } else if (!same && wantsDominoes()) {
      showPlant();
      openRipple();
    } else {
      toast(message);
      showPlant();
    }
  } catch (error) {
    openDialog("Check the plan", "<p>" + error.message + "</p>" + dialogActions(""));
  }
}

/** Decisions made together carry the same group number, so that they are undone together. */
function grouped(before, decision) {
  if (!Array.isArray(decision)) {
    return [decision];
  }
  const group = 1 + Math.max(0, ...before.map((entry) => entry.group ?? 0));
  return decision.map((entry) => ({ ...entry, group }));
}

/**
 * Adds a decision, or several, at the clock position and runs the plan again. Everything before that moment
 * stays as it is; decisions made later are removed, after asking.
 */
export function decide(decision, message, confirmed = false) {
  stopPlayback();
  const t = state.time;
  const kept = decisionsUntil(state.decisions, t);
  const erased = confirmed ? 0 : state.decisions.length - kept.length;
  const warning = "You are deciding at " + timestamp(t) + ". This removes # made after that moment.";
  if (!eraseCheck(erased, warning, () => decide(decision, message, true))) {
    return;
  }
  dialogEl.close();
  try {
    const { opening } = currentGame();
    const game = {
      opening,
      decisions: [...clone(kept), ...grouped(kept, decision).map((entry) => ({ t, ...entry }))],
    };
    const edited = !sameData(state.config, state.draft);
    const { kpi } = state.run;
    const known = factsOf(state.run);
    const met = meetsGoal();
    adoptGame(game, runGame(game), edited && decision.type !== "replan");
    showChange(kpi);
    refreshAll();
    judge(known);
    if (!met && meetsGoal() && !state.run.issues.length) {
      goalDialog(true);
      return;
    }
    reactToRun(kpi, state.run.kpi);
    const later = lastMoved().list.filter((entry) => entry.later).length;
    toast(message + ". " + resultText(kpi, state.run.kpi), {
      undo: "Undo",
      ...(later && { promises: `See ${later} later ${later === 1 ? "promise" : "promises"}` }),
    });
    if (decision.type === "replan" && state.run.issues.length) {
      issuesDialog();
    }
  } catch (error) {
    openDialog("Check the plan", "<p>" + error.message + "</p>" + dialogActions(""));
  }
}

export function replanNow() {
  let config;
  try {
    config = readyDraft();
  } catch (error) {
    openDialog("Check the plan", "<p>" + error.message + "</p>" + dialogActions(""));
    return;
  }
  decide({ type: "replan", config }, "Replanned from " + timestamp(state.time).slice(0, -3));
}

export function undoDecision() {
  const game = currentGame();
  const last = game.decisions.at(-1);
  if (last) {
    game.decisions = beforeLast(game.decisions);
    const edited = !sameData(state.config, state.draft);
    const { kpi } = state.run;
    adoptGame(game, runGame(game), edited);
    showChange(kpi);
    if (last.config && !edited) {
      state.draft = last.config; // the edits that were replanned are pending again
    }
    refreshAll();
    toast("Undone. " + resultText(kpi, state.run.kpi));
  }
}

/** A checkpoint is the game up to now, with a fingerprint of the factory state. */
export function saveCheckpoint() {
  const t = state.time;
  const { opening, decisions } = currentGame();
  const game = { opening, decisions: decisionsUntil(decisions, t) };
  const { fingerprint } = runGame(game, [t]).captured[0];
  state.checkpoints.push({ t, ...game, fingerprint });
  refreshAll();
  toast("Checkpoint saved · " + timestamp(t));
}

export function restoreCheckpoint(index) {
  dialogEl.close();
  const { t, opening, decisions, fingerprint } = clone(state.checkpoints[index]);
  let run = null;
  try {
    run = runGame({ opening, decisions }, [t]);
  } catch {}
  if (run?.captured[0]?.fingerprint !== fingerprint) {
    openDialog(
      "Checkpoint not restored",
      "<p>This version of Lineworks rebuilds a different factory state from it. Your current run is unchanged.</p>" +
        dialogActions(""),
    );
    return;
  }
  adoptGame({ opening, decisions }, run);
  matchBaseline();
  refreshAll(false);
  goToTime(t);
  renderDesk();
  toast("Checkpoint restored · " + timestamp(t));
}
