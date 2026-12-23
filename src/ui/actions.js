import { ELEMENT_NAMES, LINE_NAMES, MATERIAL_NAMES, SCENARIO_NAMES } from "../engine/catalog.js";
import { clone, formatNumber } from "../engine/util.js";
import { createScenario } from "../engine/scenarios.js";
import { simulate } from "../engine/simulate.js";
import { ICONS } from "./icons.js";
import { button, byId, dialogEl, query } from "./dom.js";
import { DAY, DAY_LABELS } from "./format.js";
import { recompute, saveSession, state, writePath } from "./state.js";
import { HINTS, note, pane, statRow } from "./parts.js";
import { METRICS } from "./metrics.js";
import { renderCamera } from "./header.js";
import { materialCard, renderDesk, renderPending } from "./desk.js";
import {
  goToDay,
  goToTime,
  refreshLive,
  renderTimeline,
  replayBlock,
  stepMovement,
  stopPlayback,
  togglePlayback,
  watchNextBlock,
} from "./playback.js";
import { renderReport, showView } from "./reports.js";
import {
  confirmDialog,
  dialogActions,
  elementDialog,
  eventsDialog,
  goalDialog,
  helpDialog,
  issuesDialog,
  openDialog,
  orderDialog,
  scenarioDialog,
  selectLine,
  storeDialog,
  toast,
  unitDialog,
} from "./dialogs.js";
import { refreshAll, runLotExperiment, runMrp, startLotExperiment } from "./run.js";
import { download, exportEvents, exportReport } from "./exports.js";

let scrubbing = false;

/** Throws unless a loaded file has the structure the engine expects. */
function checkConfigShape(config) {
  const assertValid = (ok) => {
    if (!ok) {
      throw Error();
    }
  };
  assertValid(config.mats.length === 6 && config.shifts.length === 3 && !(config.orders.length > 300));
  assertValid(Number.isInteger(config.scene) && SCENARIO_NAMES[config.scene]);
  config.mats.forEach((mat, material) => {
    assertValid(!(mat.size < 1 || mat.rop < 0 || mat.make < 0));
    assertValid(mat.versions.length === 2 && mat.vendors.length === 2);
    mat.versions.forEach((version) => {
      assertValid(version.ops.length && !(version.ops.length > 4));
      assertValid(!version.ops.some((op) => op.rate < 1 || !LINE_NAMES[op.line]));
      assertValid(!version.bom.some((item) => item.m <= material || !MATERIAL_NAMES[item.m] || item.q < 0));
    });
  });
  assertValid(
    !config.orders.some(
      (order) =>
        !ELEMENT_NAMES[order.type] || !MATERIAL_NAMES[order.m] || !DAY_LABELS[order.d] || order.q <= 0,
    ),
  );
  if (config.limits) {
    assertValid(Array.isArray(config.limits) && config.limits.length === 3);
    assertValid(!config.limits.some((limit) => !Number.isInteger(limit) || limit < 1 || limit > 99999));
  }
}

export function applyField(path, value) {
  if (path.startsWith("edit.")) {
    writePath({ edit: state.editing }, path, value);
    if (state.editing.type === 0) {
      state.editing.m = 0;
    }
    if (path !== "edit.q") {
      elementDialog(-2);
    }
  } else {
    if (path.endsWith(".out")) {
      value = Number(value);
    }
    writePath(state.draft, path, value);
    renderDesk(true);
  }
}

export function clampInput(input, value) {
  const clamped = Math.max(+input.min, Math.min(+input.max, Number(value) || 0));
  return +(Math.round(clamped / +input.step) * +input.step).toFixed(4);
}

export function handleAction(command) {
  const [action, first, second] = command.split(":");
  const index = +first;
  if (action === "close") {
    dialogEl.close();
    return;
  }
  if (action === "event") {
    stepMovement(index);
    return;
  }
  if (action === "watch") {
    watchNextBlock();
    return;
  }
  if (action === "cancelReplay") {
    stopPlayback();
    renderTimeline();
    return;
  }
  if (action === "replayLine") {
    const blocks = state.run.des.blocks.filter((block) => block.l === index && block.d === state.day);
    replayBlock(blocks.sort((a, b) => b.b - b.a - (a.b - a.a))[0]);
    return;
  }
  if (action === "replay") {
    replayBlock(state.run.des.blocks.find((block) => block.l === +second && block.a === index));
    return;
  }
  if (action === "flow") {
    eventsDialog(index || 0, index === 3 ? -1 : 0);
    return;
  }
  if (action === "page") {
    eventsDialog(index, +second);
    return;
  }
  if (action === "demo") {
    startLotExperiment();
    return;
  }
  if (action === "demoNow") {
    runLotExperiment();
    return;
  }
  if (action === "at") {
    dialogEl.close();
    goToTime(index);
    return;
  }
  if (action === "focus") {
    state.floorView?.focus(index);
    return;
  }
  if (action === "store") {
    storeDialog(index);
    return;
  }
  if (action === "stopAt") {
    dialogEl.close();
    goToTime(index);
    selectLine(+second);
    return;
  }
  if (action === "clearJam") {
    const station = state.now.stations[index];
    const store = station.m;
    const next = state.run.des.series[store].find((movement) => movement.t > state.time && movement.q < 0);
    if (next) {
      goToTime(next.t + 1e-4);
    } else {
      toast("No more withdrawals in this run.");
    }
    return;
  }
  if (action === "unit") {
    const unit = state.run.des.units.flat().find((entry) => entry.id === index);
    if (unit) {
      unitDialog(unit);
    }
    return;
  }
  if (action === "from") {
    const offset = Number(command.split(":")[3]);
    const unit = state.run.des.units[index].find(
      (entry) => entry.j.id === +second && entry.index <= offset && entry.index + entry.q > offset,
    );
    if (unit) {
      unitDialog(unit);
    } else if (+second) {
      orderDialog(+second);
    } else {
      storeDialog(index);
    }
    return;
  }
  if (action === "eventcsv") {
    exportEvents();
    return;
  }
  if (action === "step") {
    const field = document.querySelector('[data-key="' + first + '"]');
    if (field) {
      const value = clampInput(field, +field.value + Number(second));
      field.value = value;
      applyField(first, value);
    }
    return;
  }
  if (action === "pick") {
    applyField(first, second);
    return;
  }
  if (action === "hint") {
    openDialog(HINTS[first][0], "<p>" + HINTS[first][1] + "</p>" + dialogActions(""));
    return;
  }
  if (action === "view") {
    showView(index);
    return;
  }
  if (action === "traceLine") {
    state.line = index;
    if (state.tab === 2) {
      renderDesk(true);
    }
    renderReport();
    return;
  }
  if (action === "tab") {
    if (state.playing && index === 2) {
      stopPlayback();
      renderTimeline();
    }
    state.tab = index;
    renderDesk();
    return;
  }
  if (action === "materials") {
    openDialog("Select material", MATERIAL_NAMES.map((_, material) => materialCard(material, true)).join(""));
    return;
  }
  if (action === "choose" || action === "recipe" || action === "ledger") {
    dialogEl.close();
    state.material = index;
    state.tab = 0;
    renderDesk();
    if (action === "ledger") {
      state.ledgerTab = 0;
      showView(2);
    } else if (state.view === 2) {
      renderReport();
    }
    if (action === "recipe" && byId("recipe")) {
      byId("recipe").open = true;
      byId("recipe").scrollIntoView({ block: "nearest" });
    }
    return;
  }
  if (action === "camera") {
    if (first === "tags") {
      state.showTags = !state.showTags;
    }
    renderCamera();
    state.floorView?.control(first);
    return;
  }
  if (action === "day") {
    goToDay(index);
    return;
  }
  if (action === "jump") {
    goToTime(index * DAY + 17 * 3600);
    selectLine(2);
    return;
  }
  if (action === "prev" || action === "next") {
    goToDay(state.day + (action === "next" ? 1 : -1));
    return;
  }
  if (action === "play") {
    togglePlayback();
    return;
  }
  if (action === "help") {
    helpDialog();
    return;
  }
  if (action === "metric") {
    const [_icon, title, key, format] = METRICS[index];
    const kpi = state.run.kpi;
    openDialog(
      title,
      pane(statRow("28-day run", format(kpi[key])) + statRow("Baseline", format(state.baseRun.kpi[key]))) +
        "<p>" +
        [
          formatNumber(kpi.ontime) +
            " out of " +
            formatNumber(kpi.total) +
            " packs shipped by their due date. Partial shipments count by quantity.",
          "Total finished packs completed in-house. Excludes opening stock and purchased packs.",
          "Total scheduled line-hours lost because completed output could not leave the machine. Click Events to review each stop.",
          "Committed purchase value, including planned purchases and priced inbound receipts. It excludes manufacturing, holding and transfer costs.",
        ][index] +
        "</p>" +
        dialogActions(
          (index === 2 ? button("flow", ICONS.History + " Events", "link") : "") +
            button("compare", "Compare runs", "secondary"),
        ),
    );
    return;
  }
  if (action === "compare") {
    dialogEl.close();
    showView(3);
    return;
  }
  if (action === "line") {
    selectLine(index);
    return;
  }
  if (action === "cell") {
    goToDay(+second);
    selectLine(index);
    return;
  }
  if (action === "mode") {
    state.scheduleMode = index;
    renderReport();
    return;
  }
  if (action === "log") {
    state.ledgerTab = index;
    renderReport();
    return;
  }
  if (action === "otype") {
    state.orderTab = index;
    renderDesk();
    return;
  }
  if (action === "new") {
    elementDialog();
    return;
  }
  if (action === "edit") {
    if (state.scene && state.draft.orders[index].type === 0) {
      openDialog(
        "Challenge demand",
        note("Customer orders stay fixed during challenges. Use Sandbox to edit all demand.") +
          dialogActions(""),
      );
      return;
    }
    elementDialog(index);
    return;
  }
  if (action === "delete" || action === "applyOrder") {
    const { index: position, ...order } = state.editing;
    if (position >= 0 && order.m !== state.draft.orders[position].m) {
      delete order.vendor;
      delete order.price;
    }
    if (action === "delete") {
      state.draft.orders.splice(position, 1);
    } else {
      if (position === -1) {
        state.draft.orders.push(order);
      } else {
        state.draft.orders[position] = order;
      }
      state.orderTab = order.type >= 3 ? 1 : 0;
      state.orderFilter = -1;
    }
    dialogEl.close();
    renderDesk(true);
    return;
  }
  if (action === "order") {
    orderDialog(index);
    return;
  }
  if (action === "firm") {
    const proposal = state.run.plan.find((entry) => entry.id === index);
    state.draft.orders.push({
      type: proposal.ops ? 7 : 4,
      m: proposal.m,
      d: proposal.ops ? proposal.d : proposal.arrival,
      q: proposal.q,
      locked: true,
      ...(proposal.vendor != null ? { price: proposal.price, vendor: proposal.vendor } : {}),
    });
    dialogEl.close();
    state.orderTab = 1;
    state.orderFilter = proposal.m;
    state.tab = 1;
    renderDesk();
    toast("Receipt added to draft. Run MRP to apply.");
    return;
  }
  if (action === "addOp" || action === "delOp") {
    const mat = state.draft.mats[state.material];
    const ops = mat.versions[mat.version].ops;
    if (action === "addOp") {
      ops.push({ line: 2, rate: 200, setup: 0.5, wait: 0 });
    } else {
      ops.splice(index, 1);
    }
    renderDesk(true);
    return;
  }
  if (action === "pin") {
    state.baseConfig = clone(state.config);
    state.baseRun = state.run;
    saveSession();
    renderReport();
    renderDesk(true);
    toast("Last run set as baseline");
    return;
  }
  if (action === "restore") {
    confirmDialog(
      "Restore baseline?",
      "This will replace the active settings and any pending edits.",
      "restored",
      "Restore",
    );
    return;
  }
  if (action === "restored") {
    dialogEl.close();
    state.config = clone(state.baseConfig);
    recompute();
    refreshAll(false);
    return;
  }
  if (action === "discard") {
    state.draft = clone(state.config);
    renderDesk(true);
    return;
  }
  if (action === "scenarios") {
    scenarioDialog();
    return;
  }
  if (action === "goal") {
    goalDialog();
    return;
  }
  if (action === "reset") {
    confirmDialog(
      "Reset " + SCENARIO_NAMES[state.scene] + "?",
      "This restores the starting data and comparison baseline for this scenario.",
      "scene:" + state.scene,
      "Reset",
    );
    return;
  }
  if (action === "scene") {
    dialogEl.close();
    state.config = createScenario(index);
    state.baseConfig = clone(state.config);
    state.day = 0;
    state.time = 7.5 * 3600;
    state.material = 1;
    state.tab = 0;
    state.line = 1;
    state.orderFilter = -1;
    recompute();
    showView(0);
    refreshAll(false);
    if (index) {
      goalDialog();
    }
    return;
  }
  if (action === "issues") {
    issuesDialog();
    return;
  }
  if (action === "run") {
    runMrp();
    return;
  }
  if (action === "csv") {
    exportReport();
    return;
  }
  if (action === "backup") {
    download(
      "Lineworks.json",
      JSON.stringify({ v: 4, config: state.config, base: state.baseConfig }),
      "application/json",
    );
    return;
  }
  if (action === "import") {
    byId("loadfile").click();
    return;
  }
}

export function bindEvents() {
  document.addEventListener("change", async (event) => {
    const field = event.target;
    const path = field.dataset.key;
    if (field.id === "speed") {
      state.speed = Number(field.value);
      state.replay = null;
      renderTimeline();
      return;
    }
    if (path) {
      const value =
        field.type === "checkbox"
          ? field.checked
          : field.type === "number"
            ? clampInput(field, field.value)
            : field.dataset.text
              ? field.value
              : Number(field.value);
      if (field.type === "number") {
        field.value = value;
        if (path.startsWith("edit.")) {
          writePath({ edit: state.editing }, path, value);
        } else {
          writePath(state.draft, path, value);
          renderPending();
        }
      } else {
        applyField(path, value);
      }
    }
    if (field.hasAttribute("data-filter")) {
      state.orderFilter = +field.value - 1;
      renderDesk();
    }
    if (field.hasAttribute("data-mat")) {
      state.material = +field.value;
      state.tab = 0;
      renderDesk();
      renderReport();
    }
    if (field.hasAttribute("data-calendar")) {
      goToDay(+field.value);
    }
    if (field.id === "loadfile" && field.files[0]) {
      try {
        if (field.files[0].size > 800000) {
          throw Error();
        }
        const saved = JSON.parse(await field.files[0].text());
        if (saved.v !== 4) {
          throw Error();
        }
        for (const config of [saved.config, saved.base]) {
          const check = (value) => {
            if (
              (typeof value == "string" &&
                !["PD", "VB", "EX", "FX", "F", "X", "E", "A", "B", "Split", "Basic", "Routing"].includes(
                  value,
                )) ||
              (typeof value == "number" && (!Number.isFinite(value) || value > 999999 || value < -1))
            ) {
              throw Error();
            }
            if (typeof value == "object") {
              if (!value) {
                throw Error();
              }
              Object.values(value).forEach(check);
            }
          };
          check(config);
          checkConfigShape(config);
          simulate(config);
        }
        state.config = saved.config;
        state.baseConfig = saved.base;
        recompute();
        dialogEl.close();
        state.day = 0;
        state.time = 7.5 * 3600;
        refreshAll(false);
        toast("Scenario loaded");
      } catch {
        openDialog(
          "Could not load scenario",
          note("Choose a scenario JSON saved by Lineworks.") + dialogActions(""),
        );
      }
    }
  });
  document.addEventListener("input", (event) => {
    if (event.target.id !== "seek") {
      return;
    }
    stopPlayback();
    state.time = state.day * DAY + Number(event.target.value);
    const playButton = document.querySelector('[data-action="play"]');
    playButton.innerHTML = ICONS.Play;
    playButton.setAttribute("aria-label", "Play simulation");
    playButton.title = "Play simulation";
    refreshLive(true);
  });
  document.addEventListener("change", (event) => {
    if (event.target.id === "seek") {
      renderTimeline();
    }
  });
  document.addEventListener("click", (event) => {
    const plot = event.target.closest("[data-plot]");
    if (plot) {
      const box = plot.getBoundingClientRect();
      goToTime(
        state.day * DAY + Math.max(0, Math.min(DAY - 1, (DAY * (event.clientX - box.left)) / box.width)),
      );
      return;
    }
    const target = event.target.closest("[data-action]");
    if (target) {
      handleAction(target.dataset.action);
      return;
    }
    if (event.target === dialogEl) {
      const box = dialogEl.getBoundingClientRect();
      if (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      ) {
        dialogEl.close();
      }
    }
  });
  document.addEventListener("keydown", (event) => {
    if (
      dialogEl.open ||
      state.view ||
      ["BUTTON", "INPUT", "SELECT", "SUMMARY"].includes(event.target.tagName)
    ) {
      return;
    }
    if (event.code === "Space") {
      event.preventDefault();
      togglePlayback();
    }
    if (event.key === "ArrowRight") {
      goToDay(state.day + 1);
    }
    if (event.key === "ArrowLeft") {
      goToDay(state.day - 1);
    }
  });
  document.addEventListener("pointerdown", (event) => {
    scrubbing = !!event.target.closest(".scrub");
  });
  document.addEventListener("pointermove", (event) => {
    if (!scrubbing) {
      return;
    }
    const box = query(".scrub").getBoundingClientRect();
    const day = Math.max(0, Math.min(27, Math.floor((28 * (event.clientX - box.left)) / box.width)));
    if (day !== state.day) {
      goToDay(day);
    }
  });
  for (const type of ["pointerup", "pointercancel"]) {
    document.addEventListener(type, () => (scrubbing = false));
  }
}
