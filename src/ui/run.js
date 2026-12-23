import { clone } from "../engine/util.js";
import { createScenario } from "../engine/scenarios.js";
import { simulate } from "../engine/simulate.js";
import { dialogEl } from "./dom.js";
import { oneDecimal, percent } from "./format.js";
import { sameData, saveSession, state } from "./state.js";
import { SERVICE_GOALS } from "./metrics.js";
import { renderHeader } from "./header.js";
import { renderDesk } from "./desk.js";
import { renderTimeline, replayBlock, stopPlayback } from "./playback.js";
import { renderReport } from "./reports.js";
import { confirmDialog, dialogActions, goalDialog, issuesDialog, openDialog, toast } from "./dialogs.js";

export function startLotExperiment() {
  if (!sameData(state.draft, state.config)) {
    confirmDialog(
      "Run with your edits?",
      "This experiment sets the filled bottle to FX with a fixed lot of 1,440 units. Your other pending edits will also be applied.",
      "demoNow",
      "Run experiment",
    );
    return;
  }
  runLotExperiment();
}

export function runLotExperiment() {
  dialogEl.close();
  state.draft.mats[1].lot = "FX";
  state.draft.mats[1].size = 1440;
  runMrp(true);
}

export function refreshAll(keepPlace = true) {
  stopPlayback();
  renderHeader();
  renderTimeline();
  renderDesk(keepPlace);
  renderReport();
  saveSession();
}

export function runMrp(replay = false) {
  try {
    const config = clone(state.draft);
    config.orders = config.orders.filter((order) => order.type < 3 || order.locked);
    const run = simulate(config);
    const change = run.kpi.service - state.run.kpi.service;
    state.config = config;
    state.draft = clone(state.config);
    state.run = run;
    refreshAll();
    let message =
      "MRP complete · " +
      run.plan.filter((order) => !order.fixed).length +
      " proposals · " +
      percent(run.kpi.service) +
      " on time";
    if (Math.abs(change) > 0.05) {
      message += " (" + (change > 0 ? "+" : "") + oneDecimal(change) + " pp)";
    }
    if (replay && !run.issues.length) {
      const block = run.des.blocks.find((candidate) => candidate.l === 1 && candidate.b - candidate.a >= 5);
      if (block) {
        replayBlock(block);
        if (innerWidth <= 800) {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
        return;
      }
      message = "No filler blockage with the current settings.";
    }
    toast(message);
    if (run.issues.length) {
      issuesDialog();
    } else if (
      state.scene &&
      state.run.kpi.service >= SERVICE_GOALS[state.scene] &&
      state.run.kpi.total >=
        createScenario(state.scene)
          .orders.filter((order) => order.type === 0)
          .reduce((total, order) => total + order.q, 0)
    ) {
      goalDialog();
    } else if (innerWidth <= 800) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  } catch (error) {
    openDialog("Check the plan", "<p>" + error.message + "</p>" + dialogActions(""));
  }
}
