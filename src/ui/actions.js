import { openEnquete } from "../enquete/screen.js";
import { MATERIALS } from "../engine/catalog.js";
import { followDemand, levelWeeks } from "../engine/master.js";
import { driftMonth } from "../engine/drift.js";
import { prepareConfig } from "../engine/prepare.js";
import { createScenario } from "../engine/scenarios.js";
import { averageUse } from "../engine/planning.js";
import { clone, formatNumber } from "../engine/util.js";
import { drawWorld, withWorld } from "../engine/world.js";
import { checkText } from "./promise.js";
import { documentDialog } from "./docs.js";
import { accountDialog } from "./accounting.js";
import { masterChange, refreshMaster } from "./master.js";
import { processAction, processFollow } from "./process.js";
import { toggleSound } from "./feel.js";
import { ICONS } from "./icons.js";
import { button, byId, dialogEl, query } from "./dom.js";
import { DAY, money, signedMoney } from "./format.js";
import {
  adoptGame,
  currentGame,
  isManual,
  openProposals,
  recompute,
  runGame,
  sameData,
  sceneName,
  isChallengeSale,
  matchBaseline,
  materialNames,
  packState,
  startFresh,
  state,
  writePath,
} from "./state.js";
import { HINTS, note, pane, statRow } from "./parts.js";
import { METRICS } from "./metrics.js";
import { renderCamera } from "./header.js";
import { bufferBar, materialCard, renderDesk, renderPending, weekCheck } from "./desk.js";
import {
  goToDay,
  goToTime,
  refreshLive,
  renderTimeline,
  replayBlock,
  showPlant,
  stepMovement,
  stopPlayback,
  togglePlayback,
  watchNextBlock,
} from "./playback.js";
import { forgetPlaces, renderReport, showView } from "./reports.js";
import {
  confirmDialog,
  dialogActions,
  elementDialog,
  eventsDialog,
  findOrder,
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
  welcomeDialog,
} from "./dialogs.js";
import {
  playFair,
  decide,
  keepSession,
  refreshAll,
  replanNow,
  restoreCheckpoint,
  runLotExperiment,
  runMrp,
  saveCheckpoint,
  startLotExperiment,
  undoDecision,
} from "./run.js";
import { unpackGames } from "./savefile.js";
import { endStudy, policyAction } from "./policies.js";
import { monthAction, monthChange } from "./months.js";
import { batchAction } from "./batches.js";
import { postingAction } from "./postings.js";
import { batchDialog, recordDialog } from "./batchrecord.js";
import { boardAction, boardChange, dropPlans, listenToDrags } from "./board.js";
import { firstMiss, siteAction } from "./site.js";
import { importAction, importChange } from "./importer.js";
import {
  download,
  exportCosts,
  exportEvents,
  exportJournal,
  exportMoves,
  exportOrders,
  exportReport,
} from "./exports.js";
import { saleDialog } from "./sale.js";
import { wikiAction } from "./wiki.js";
import { rippleAction } from "./ripple.js";
import { askBet, toggleBets } from "./chaos.js";
import { checkSturdy } from "./stars.js";
import { dealDialog, isCrooked } from "./tycoon.js";
import { twinAction, twinDialog } from "./twin.js";
import { setupAction } from "./setup.js";

/** True, with a message, if the draft can hold no more order lines. */
function isFull() {
  const full = state.draft.orders.length >= 300;
  if (full) {
    dialogEl.close();
    toast("A scenario holds 300 demand lines and receipts at most.");
  }
  return full;
}

let scrub = null; // { x, y, active }: a pointer that went down on the day bars

let discarded = null; // { draft, config }: the edits thrown away last, and the data they belong to

/** True if another scenario would throw away something the player made. Checkpoints stay either way. */
function hasChanges() {
  const { hidden } = state.opening;
  const fresh = { opening: hidden ? driftMonth(hidden.seed) : prepareConfig(createScenario(state.scene)), decisions: [] };
  return (
    !sameData(state.draft, state.config) ||
    !sameData(state.base, currentGame()) ||
    !sameData(fresh, currentGame()) // their own plan, also when it is the baseline
  );
}

/** Changes the draft. A change of what the future is drawn from draws all of it again. */
function writeDraft(path, value) {
  writePath(state.draft, path, value);
  if (!path.startsWith("world.")) {
    return;
  }
  const { dial, seed } = state.draft.world;
  const [, , name, end] = path.split(".");
  if (Array.isArray(dial[name]) && ["notice", "gapDays"].includes(name) && dial[name][0] > dial[name][1]) {
    dial[name][1 - end] = value; // from and to: the other end gives way
  }
  state.draft = withWorld(state.draft, drawWorld(dial, seed));
}

/** Buying by a buffer needs its four figures. */
function startBuffer(mat) {
  mat.buffer ??= {
    use: averageUse(state.draft, state.material),
    factor: 0.5,
    spread: 0.5,
    cycle: 2,
  };
}

/** The dialog of a customer order: its availability check follows the quantity. */
function showCheck() {
  const box = byId("atp");
  if (box) {
    box.innerHTML = checkText(state);
  }
}

export function applyField(path, value) {
  if (path.startsWith("edit.")) {
    if (["edit.type", "edit.m", "edit.c"].includes(path)) {
      value = Number(value);
    }
    writePath({ edit: state.editing }, path, value);
    if (state.editing.type === 0 && !MATERIALS[state.editing.m].finished) {
      state.editing.m = 0;
    }
    if (path !== "edit.q" && !state.editing.no) {
      elementDialog(-2);
    }
    if (path === "edit.q") {
      showCheck();
    }
  } else {
    if (path.endsWith(".out") || path.startsWith("site.rank.")) {
      value = Number(value);
    }
    writeDraft(path, value);
    const mat = state.draft.mats[state.material];
    if (path.endsWith(".mrp") && value !== "PD" && ["WB", "MB"].includes(mat.lot)) {
      mat.lot = "EX"; // lots per week or month need the demand of the days ahead
    }
    if (path.endsWith(".mrp") && value === "DD") {
      startBuffer(mat);
    }
    if (path.endsWith(".source") && value !== "F" && mat.mrp === "DD") {
      mat.mrp = "PD"; // a buffer is for bought materials only
    }
    if (path.endsWith(".mrp") && value === "M0") {
      mat.weeks ??= followDemand(state.draft, state.material);
    }
    renderDesk(true);
    refreshMaster();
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
  if (rippleAction(action)) {
    return;
  }
  if (setupAction(action, command, applyField)) {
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
    eventsDialog(index || 0, [3, 4].includes(index) ? -1 : 0); // these two begin near the clock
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
    showPlant();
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
      orderDialog(state.run.orderNo(+second));
    } else {
      storeDialog(index);
    }
    return;
  }
  if (action === "eventcsv") {
    exportEvents();
    return;
  }
  if (action === "movecsv") {
    exportMoves();
    return;
  }
  if (action === "costcsv") {
    exportCosts();
    return;
  }
  if (action === "journalcsv") {
    exportJournal();
    return;
  }
  if (action === "ordercsv") {
    exportOrders();
    return;
  }
  if (action === "sale") {
    saleDialog(first.split(","), second);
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
  if (action === "promise") {
    state.editing.d = index;
    elementDialog(-2);
    return;
  }
  if (action === "pick") {
    applyField(first, second);
    return;
  }
  if (action === "weeks") {
    const plan = first === "level" ? levelWeeks : followDemand;
    state.draft.mats[state.material].weeks = plan(state.draft, state.material);
    renderDesk(true);
    return;
  }
  if (action === "missed") {
    const { pickup } = state.draft.site;
    pickup.missed = pickup.missed.includes(index)
      ? pickup.missed.filter((d) => d !== index)
      : [...pickup.missed, index].sort((a, b) => a - b);
    renderDesk(true);
    return;
  }
  if (action === "suggestUse") {
    applyField(`mats.${state.material}.buffer.use`, averageUse(state.draft, state.material));
    return;
  }
  if (action === "nextFuture") {
    applyField("world.seed", (state.draft.world.seed % 9999) + 1);
    return;
  }
  if (action === "gapOf") {
    const { gapOf } = state.draft.world.dial;
    const next = gapOf.includes(index) ? gapOf.filter((m) => m !== index) : [...gapOf, index];
    applyField(
      "world.dial.gapOf",
      next.sort((a, b) => a - b),
    );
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
    openDialog(
      "Select material",
      materialNames()
        .map((_, material) => materialCard(material, true))
        .join(""),
    );
    return;
  }
  if (action === "choose" || action === "recipe" || action === "ledger") {
    dialogEl.close();
    state.material = index;
    state.tab = 0;
    renderDesk();
    if (action === "ledger") {
      const isFromList = state.view === 2;
      state.ledgerTab = 0;
      showView(2);
      if (isFromList) {
        byId("oneMaterial").scrollIntoView();
      }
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
  if (action === "watchPlant") {
    dialogEl.close();
    if (!state.playing) {
      togglePlayback();
    }
    return;
  }
  if (action === "watchMiss") {
    dialogEl.close();
    goToTime(firstMiss() - 1800);
    state.speed = 600;
    if (!state.playing) {
      togglePlayback();
    }
    return;
  }
  if (wikiAction(action, first, handleAction, hasChanges)) {
    return;
  }
  if (action === "sound") {
    toggleSound();
    return;
  }
  if (action === "help") {
    helpDialog();
    return;
  }
  if (action === "metric") {
    const [_icon, title, key, format] = METRICS[index];
    const kpi = state.run.kpi;
    const isPurchases = index === 3 && kpi.siteCost != null;
    openDialog(
      title,
      pane(statRow("28-day run", format(kpi[key])) + statRow("Baseline", format(state.baseRun.kpi[key]))) +
        (isPurchases
          ? pane(
              statRow("Total cost of the run", money(kpi.siteCost)) +
                (kpi.margin === undefined ? "" : statRow("Margin", signedMoney(kpi.margin))),
            )
          : "") +
        "<p>" +
        [
          formatNumber(kpi.ontime) +
            " out of " +
            formatNumber(kpi.total) +
            (state.config.site
              ? " packs reached the customer by their due date. Partial deliveries count by quantity."
              : " packs shipped by their due date. Partial shipments count by quantity."),
          "Total finished packs completed in-house. Excludes opening stock and purchased packs.",
          "Total scheduled line-hours lost because completed output could not leave the machine. Click Events to review each stop.",
          "Committed purchase value, including planned purchases and priced inbound receipts. It excludes manufacturing, holding and transfer costs, and proposals still waiting for you.",
        ][index] +
        "</p>" +
        dialogActions(
          (index === 2 ? button("flow", ICONS.History + " Events", "link") : "") +
            (isPurchases ? button("costs", "See all costs", "link") : "") +
            (state.run === state.baseRun ? "" : button("compare", "Compare runs", "secondary")),
          ...(index === 0 && kpi.late
            ? ["late", "Show " + formatNumber(kpi.late) + " late " + (kpi.late === 1 ? "pack" : "packs")]
            : []),
        ),
    );
    return;
  }
  if (action === "compare") {
    dialogEl.close();
    showView(3);
    return;
  }
  if (["late", "promises", "costs"].includes(action)) {
    dialogEl.close();
    showView(1);
    byId(action === "late" ? "lateOrders" : action)?.scrollIntoView({ block: "start" });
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
  if (processAction(action, first)) {
    return;
  }
  if (action.startsWith("trace")) {
    const trace = state.trace;
    if (action === "traceFigure") {
      Object.assign(trace, { figure: first, steps: 8, open: [], node: null });
    } else if (action === "traceNode") {
      trace.node = first;
    } else if (action === "traceClose") {
      trace.node = null;
    } else if (action === "traceGo") {
      Object.assign(trace, { node: first, steps: 99 }); // from the details, also into what was folded
    } else if (action === "traceOpen") {
      trace.open.push(first);
    } else if (action === "traceAll") {
      trace.steps = 99;
    } else {
      trace.replay = true;
    }
    renderReport();
    return;
  }
  if (action === "doc") {
    documentDialog(first);
    return;
  }
  if (action === "lot") {
    batchDialog(first);
    return;
  }
  if (action === "history") {
    recordDialog(first);
    return;
  }
  if (action === "books") {
    state.books = index;
    renderReport();
    return;
  }
  if (action === "docs") {
    state.docType = first;
    renderReport();
    return;
  }
  if (action === "account") {
    accountDialog(first);
    return;
  }
  if (action === "record") {
    state.master = { kind: first, id: second ?? null };
    refreshMaster();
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
    if (isChallengeSale(state.draft.orders[index])) {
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
    if (action === "applyOrder" && position === -1 && isFull()) {
      return;
    }
    const before = state.draft.orders[position];
    if (order.type !== 0) {
      delete order.c; // only a customer order has a customer
    }
    if (before && order.m !== before.m) {
      delete order.vendor;
      delete order.price;
    }
    if (before && (order.m !== before.m || order.type !== before.type)) {
      delete order.id; // a different document, so a new number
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
    orderDialog(first);
    return;
  }
  if (action === "post") {
    postingAction(first, second);
    return;
  }
  if (action === "manual") {
    if (["issue", "confirm"].includes(first) && !+second) {
      delete state.draft.manual[first]; // left out: then nothing is posted by hand
    } else {
      state.draft.manual[first] = !!+second;
    }
    renderDesk(true);
    return;
  }
  if (action === "place") {
    const { ops } = findOrder(first);
    decide({ type: "place", orders: [first] }, first + (ops ? " released" : " placed"));
    return;
  }
  if (action === "placeDue" || action === "placeAll") {
    const today = Math.floor(state.time / DAY);
    const orders = openProposals()
      .filter((order) => isManual(order) && (action === "placeAll" || (order.release ?? order.d) <= today))
      .map((order) => order.no);
    if (orders.length) {
      decide({ type: "place", orders }, orders.length + " orders placed or released");
    }
    return;
  }
  if (action === "moveOrder") {
    const { no, d, q } = state.editing;
    decide({ type: "move", order: no, d, q }, no + " changed and fixed");
    return;
  }
  if (action === "rejectOrder") {
    decide({ type: "reject", orders: [first] }, first + " rejected");
    return;
  }
  if (action === "replan") {
    replanNow();
    return;
  }
  if (action === "undo") {
    undoDecision();
    return;
  }
  if (action === "pendingNow") {
    const next = state.pending;
    state.pending = null;
    next?.();
    return;
  }
  if (action === "goto") {
    goToTime(state.decisions[index].t);
    return;
  }
  if (action === "savePoint") {
    saveCheckpoint();
    return;
  }
  if (action === "restorePoint") {
    state.pending = () => restoreCheckpoint(index);
    confirmDialog(
      "Restore this checkpoint?",
      "This replaces the current run and any pending edits.",
      "pendingNow",
      "Restore",
    );
    return;
  }
  if (action === "deletePoint") {
    state.checkpoints.splice(index, 1);
    keepSession();
    renderDesk(true);
    return;
  }
  if (action === "firm") {
    const proposal = findOrder(first);
    if (state.draft.orders.some((line) => line.id === first)) {
      dialogEl.close();
      toast(first + " is already in your draft.");
      return;
    }
    if (isFull()) {
      return;
    }
    state.draft.orders.push({
      id: first, // the order keeps its number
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
    toast("Receipt added to draft. Plan production to apply.");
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
    state.base = currentGame();
    state.baseRun = state.run;
    keepSession();
    renderReport();
    renderDesk(true);
    toast("Last run set as baseline");
    return;
  }
  if (action === "restore") {
    confirmDialog(
      "Restore baseline?",
      "This will replace the active settings, your decisions and any pending edits.",
      "restored",
      "Restore",
    );
    return;
  }
  if (action === "restored") {
    dialogEl.close();
    Object.assign(state, clone(state.base));
    recompute();
    refreshAll(false);
    return;
  }
  if (action === "discard") {
    discarded = { draft: state.draft, config: state.config };
    state.draft = clone(state.config);
    renderDesk(true);
    toast("Edits discarded", { bringBack: "Bring back" });
    return;
  }
  if (action === "bringBack") {
    if (discarded?.config === state.config && sameData(state.draft, state.config)) {
      state.draft = discarded.draft;
      renderDesk(true);
    }
    return;
  }
  if (action === "enquete") {
    stopPlayback();
    renderTimeline();
    state.floorView?.show(false);
    openEnquete(() => state.floorView?.show(!state.view));
    return;
  }
  if (action === "scenarios") {
    scenarioDialog();
    return;
  }
  if (action === "sturdy") {
    checkSturdy();
    return;
  }
  if (action === "fairPlay") {
    playFair();
    return;
  }
  if (action === "bets") {
    toggleBets();
    return;
  }
  if (action === "goal") {
    if (isCrooked() && first !== "honest") {
      dealDialog();
    } else {
      goalDialog();
    }
    return;
  }
  if (action === "reset") {
    confirmDialog(
      "Reset " + sceneName() + "?",
      "This restores the starting data and comparison baseline for this scenario.",
      state.opening.hidden ? "driftNow:" + state.opening.hidden.seed : "sceneNow:" + state.scene,
      "Reset",
    );
    return;
  }
  if (action === "scene") {
    if (index === state.scene && !state.opening.hidden) {
      dialogEl.close();
      keepSession();
    } else if (hasChanges()) {
      confirmDialog(
        "Leave " + sceneName() + "?",
        "Your changes will be lost." +
          (sameData(state.draft, state.config) ? "" : " A saved file does not hold edits you have not run."),
        "sceneNow:" + index,
        "Leave",
        button("backup", "Save first", "link"),
      );
    } else {
      handleAction("sceneNow:" + index);
    }
    return;
  }
  if (action === "drift") {
    const seed = 1 + Math.floor(Math.random() * 9999);
    if (hasChanges()) {
      confirmDialog(
        "Leave " + sceneName() + "?",
        "Your changes will be lost.",
        "driftNow:" + seed,
        "Leave",
        button("backup", "Save first", "link"),
      );
    } else {
      handleAction("driftNow:" + seed);
    }
    return;
  }
  if (action === "sceneNow" || action === "driftNow") {
    const opening = action === "driftNow" ? driftMonth(index) : undefined;
    dialogEl.close();
    endStudy();
    startFresh(index, opening);
    state.day = 0;
    state.time = 7.5 * 3600;
    state.material = 1;
    state.tab = 0;
    state.line = 1;
    state.orderFilter = -1;
    state.floorView?.control("home");
    forgetPlaces();
    showView(0);
    forgetPlaces(); // and that of the view just left
    refreshAll(false);
    if (opening) {
      twinDialog(true);
    } else if (index) {
      goalDialog();
    }
    return;
  }
  if (twinAction(action, first)) {
    return;
  }
  if (action === "issues") {
    issuesDialog();
    return;
  }
  if (action === "run") {
    if (!askBet(runMrp)) {
      runMrp();
    }
    return;
  }
  if (action === "csv") {
    exportReport();
    return;
  }
  if (action === "backup") {
    download("Lineworks.json", JSON.stringify(packState()), "application/json");
    return;
  }
  if (batchAction(action, first, command.split(":").slice(2))) {
    return;
  }
  if (boardAction(action, first, command.split(":").slice(2))) {
    return;
  }
  if (
    state.config.world &&
    (policyAction(action, first, command.split(":").slice(2)) || monthAction(action))
  ) {
    return;
  }
  if (state.config.site && siteAction(action, first, command.split(":").slice(2))) {
    return;
  }
  if (action.startsWith("import") && action !== "import") {
    importAction(action, first);
    return;
  }
  if (action === "import") {
    byId("loadfile").click();
    return;
  }
}

/** True in a browser that has never kept a game. */
function isNewPlayer() {
  try {
    return ["lineworks.5", "lineworks.4"].every((key) => localStorage.getItem(key) == null);
  } catch {
    return false;
  }
}

/** Enter in a number field applies the dialog. A key held down does nothing more. */
function enterInDialog(event) {
  const { tagName, type, dataset } = event.target;
  if (event.repeat && tagName !== "TEXTAREA" && !dataset.action?.startsWith("step:")) {
    event.preventDefault();
  } else if (tagName === "INPUT" && type !== "checkbox" && dataset.key) {
    event.preventDefault();
    event.target.blur(); // takes the value over
    (query('dialog [data-action="moveOrder"]') ?? query("dialog .actions .primary"))?.click();
  }
}

/** What a key does on the time slider, in seconds. */
const SEEK_KEYS = {
  ArrowLeft: -300,
  ArrowRight: 300,
  ArrowDown: -300,
  ArrowUp: 300,
  PageDown: -3600,
  PageUp: 3600,
};

export function bindEvents() {
  listenToDrags(document);
  dialogEl.addEventListener("close", dropPlans);
  document.addEventListener("change", async (event) => {
    const field = event.target;
    const path = field.dataset.key;
    if (field.id === "speed") {
      state.speed = Number(field.value);
      state.replay = null;
      renderTimeline();
      return;
    }
    if (monthChange(field)) {
      return;
    }
    importChange(field);
    boardChange(field);
    masterChange(field);
    if (field.hasAttribute("data-doctype")) {
      state.docType = field.value;
      renderReport();
      return;
    }
    if (field.hasAttribute("data-process")) {
      processFollow(field.value);
      return;
    }
    if (field.hasAttribute("data-flow")) {
      state.flowSale = field.value;
      renderReport();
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
          if (path === "edit.q") {
            showCheck();
          }
        } else {
          writeDraft(path, value);
          if (path.startsWith("world.")) {
            renderDesk(true);
          }
          renderPending();
          if (byId("bufferBar")) {
            byId("bufferBar").innerHTML = bufferBar();
          }
          if (byId("weekCheck")) {
            byId("weekCheck").innerHTML = weekCheck();
          }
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
        if (field.files[0].size > 5000000) {
          throw Error();
        }
        const saved = JSON.parse(await field.files[0].text());
        const { game, base, checkpoints, imports, policies = [], months = null } = unpackGames(saved);
        const run = runGame(game);
        const baseRun = runGame(base);
        adoptGame(game, run);
        endStudy();
        Object.assign(state, { base, baseRun, checkpoints, imports, policies, months });
        matchBaseline();
        dialogEl.close();
        forgetPlaces();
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
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
      const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName);
      if (!dialogEl.open && !typing && state.decisions.length) {
        event.preventDefault();
        undoDecision();
      }
      return;
    }
    if (event.key === "Escape" && !dialogEl.open && state.ripple) {
      handleAction("rippleClose");
      return;
    }
    if (event.key === "Escape" && !dialogEl.open && state.setup) {
      handleAction(state.setup.open ? "setupClose" : "setup");
      return;
    }
    if (dialogEl.open) {
      if (event.key === "Enter") {
        enterInDialog(event);
      }
      return;
    }
    if (event.target.id === "seek" && SEEK_KEYS[event.key]) {
      event.preventDefault();
      const seek = event.target;
      seek.value = Math.max(0, Math.min(DAY - 1, Number(seek.value) + SEEK_KEYS[event.key]));
      seek.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    if (event.key === "Enter" && event.target.id?.startsWith("rent")) {
      event.preventDefault(); // else the same key press would also apply what is only to be seen
      handleAction("rent:" + event.target.id.slice(4));
      return;
    }
    if (state.view > 1 || ["INPUT", "SELECT", "SUMMARY", "TEXTAREA"].includes(event.target.tagName)) {
      return;
    }
    if (event.code === "Space" && !state.view && event.target.tagName !== "BUTTON") {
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
  document.addEventListener("pointerdown", ({ target, clientX: x, clientY: y, pointerType }) => {
    scrub = target.closest(".scrub") && { x, y, active: pointerType !== "touch" };
  });
  document.addEventListener("pointermove", (event) => {
    if (!scrub) {
      return;
    }
    if (!scrub.active) {
      // A finger that goes up or down scrolls the page.
      const sideways = Math.abs(event.clientX - scrub.x);
      if (sideways < 8 || sideways <= Math.abs(event.clientY - scrub.y)) {
        return;
      }
      scrub.active = true;
    }
    const box = query(".scrub").getBoundingClientRect();
    const day = Math.max(0, Math.min(27, Math.floor((28 * (event.clientX - box.left)) / box.width)));
    if (day !== state.day) {
      goToDay(day);
    }
  });
  for (const type of ["pointerup", "pointercancel"]) {
    document.addEventListener(type, () => (scrub = null));
  }
  if (isNewPlayer()) {
    welcomeDialog();
    keepSession(); // so that the card comes once
  }
}
