import { batchPane } from "./batches.js";
import { postingPane } from "./postings.js";
import { batchLink, batchOf } from "./batchrecord.js";
import { costPane } from "./costs.js";
import { checkText } from "./promise.js";
import { saleDialog, saleLink } from "./sale.js";
import { componentsOf, orderStatus, quantityAt, rulesAt } from "../engine/prepare.js";
import {
  CUSTOMER_NAMES,
  ELEMENT_NAMES,
  LINE_NAMES,
  MATERIALS,
  MATERIAL_NAMES,
  SCENARIO_NAMES,
  UNITS,
  versionText,
} from "../engine/catalog.js";
import { dayCode, formatNumber, gapSince, round6, sum } from "../engine/util.js";
import { ICONS } from "./icons.js";
import { button, byId, chip, dialogEl, iconButton } from "./dom.js";
import {
  DAY,
  DAY_LABELS,
  clock,
  duration,
  money,
  oneDecimal,
  percent,
  quantity,
  shortTime,
  signedMoney,
  stateWords,
  timestamp,
} from "./format.js";
import {
  customerTruckAt,
  loadText,
  missedTrucks,
  packsAway,
  placeName,
  rentedAt,
  saleAt,
  stockMoves,
  storeLabel,
  vehiclesAt,
  waitText,
} from "./dock.js";
import { isManual, manualNow, materialNames, state } from "./state.js";
import { awaitsIssue } from "../engine/postings.js";
import { floorLoads, pickedStore } from "../floor/loads.js";
import { openSetting } from "./setup.js";
import {
  DIVIDER,
  HINTS,
  checkboxField,
  coversAt,
  note,
  numberField,
  orderLink,
  pair,
  pane,
  section,
  segments,
  selectField,
  statRow,
  table,
  tableRow,
} from "./parts.js";
import { celebrate, goalsWon } from "./feel.js";
import { bentList, bestOf, starCount, starList, starRow, standingNow } from "./stars.js";
import { dealStatus, isCrooked } from "./tycoon.js";
import { METRICS, SERVICE_GOALS, changeOf } from "./metrics.js";
import { elementName, lateText, madeSoFar } from "./progress.js";
import { missingIfReleased, missingNow } from "./missing.js";
import { renderDesk } from "./desk.js";
import { renderTimeline, stopPlayback } from "./playback.js";

let toastTimer;

/** Takes the message away: any, or only one that offers the action `offer`. */
export function hideToast(offer) {
  const box = byId("toast");
  if (!offer || box.querySelector(`[data-action="${offer}"]`)) {
    box.className = "toast";
  }
}

/** A short message. `actions` offers buttons in it: { action: label }. */
export function toast(message, actions = {}) {
  const box = byId("toast");
  clearTimeout(toastTimer);
  const text = document.createElement("span");
  text.textContent = message; // it can hold imported names
  const buttons = Object.entries(actions).map(([action, label]) => {
    const link = document.createElement("button");
    link.dataset.action = action;
    link.textContent = label;
    link.onclick = () => hideToast();
    return link;
  });
  box.replaceChildren(text, ...buttons);
  box.className = "toast show";
  toastTimer = setTimeout(hideToast, buttons.length ? 8000 : 5000);
}

export function openDialog(title, content, className = "") {
  if (state.playing) {
    stopPlayback();
    renderTimeline();
  }
  const field =
    dialogEl.open && dialogEl.contains(document.activeElement) && document.activeElement.dataset.key;
  dialogEl.innerHTML = `<div class="heading"><h2>${title}</h2>${iconButton("close", "X", "Close")}</div>${content}`;
  dialogEl.className = className;
  if (!dialogEl.open) {
    dialogEl.showModal();
  }
  focusFirst(field);
  dialogEl.scrollTop = 0;
}

/** Where typing or Enter goes: the field in use before a redraw, a new quantity, or the main button. */
function focusFirst(field) {
  const held = field && dialogEl.querySelector(`[data-key="${field}"]`);
  const quantity = dialogEl.querySelector('[data-key="edit.q"]');
  const main = dialogEl.querySelector(".actions .primary");
  if (held) {
    held.focus({ preventScroll: true });
  } else if (quantity && main?.dataset.action === "applyOrder" && !matchMedia("(pointer: coarse)").matches) {
    quantity.focus({ preventScroll: true });
    quantity.select();
  } else {
    main?.focus({ preventScroll: true });
  }
}

export const dialogActions = (extra, action = "close", label = "Done") =>
  `<div class="actions">${extra}${button(action, label, "primary")}</div>`;

/** A question before work is lost, so Enter does the safe thing. */
export function confirmDialog(title, message, action, label, extra = "") {
  openDialog(
    title,
    "<p>" + message + "</p>" + dialogActions(extra + button("close", "Cancel", "secondary"), action, label),
  );
  dialogEl.querySelector('.actions [data-action="close"]').focus();
}

/** "7.1 points to go": how far the run is from its target, "" once it is there. */
export function gapText() {
  const now = standingNow();
  if (!now || now.isOnTime || now.service == null) {
    return "";
  }
  const gap = oneDecimal(Math.max(0.1, now.goal - now.service));
  return `${gap} ${gap === "1" ? "point" : "points"} to go`;
}

export function goalStatus() {
  if (isCrooked()) {
    return dealStatus();
  }
  const now = standingNow();
  if (now.bent.length || !now.keepsSales) {
    return "Does not count for the stars";
  }
  return now.isWon
    ? starRow(bestOf(state.scene).stars) + " Goal reached · " + percent(now.service)
    : `${gapText() || percent(now.service)} · target ${now.goal}%`;
}

/** Closed early by the player, seen from the clock position. */
const isClosed = ({ no }) =>
  state.decisions.some((entry) => entry.type === "close" && entry.order === no && entry.t <= state.time);

/** Counts a figure up on the screen, or shows it at once where motion is not wanted. */
function countUp(element, from, to) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const began = performance.now();
  const step = () => {
    const share = Math.min(1, (performance.now() - began) / 600);
    element.textContent = percent(from + (to - from) * (1 - (1 - share) ** 3));
    if (share < 1 && element.isConnected) {
      requestAnimationFrame(step);
    }
  };
  step();
}

function goalReachedDialog(saved) {
  const [before, now] = [state.baseRun.kpi, state.run.kpi];
  const rows = METRICS.map((metric) => {
    const [, title, key, format, unit] = metric;
    const better = changeOf(metric, before, now)?.better;
    const show = (kpi) => format(kpi[key]) + (unit ? " " + unit : "");
    const tone = better == null ? "" : better ? "good" : "bad";
    return tableRow([title, show(before), `<b class="${tone}">${show(now)}</b>`]);
  });
  if (now.siteCost != null && before.siteCost != null) {
    const tone = now.siteCost < before.siteCost ? "good" : "bad";
    rows.push(
      tableRow(["Total cost", money(before.siteCost), `<b class="${tone}">${money(now.siteCost)}</b>`]),
    );
  }
  if (now.margin != null && before.margin != null) {
    const tone = now.margin > before.margin ? "good" : "bad";
    rows.push(
      tableRow(["Margin", signedMoney(before.margin), `<b class="${tone}">${signedMoney(now.margin)}</b>`]),
    );
  }
  const next = state.scene + 1 < SCENARIO_NAMES.length;
  openDialog(
    "Goal reached",
    `<p class="success">${ICONS.Trophy}<span><b id="goalCount">${percent(now.service)}</b> on time. The target was ${SERVICE_GOALS[state.scene]}%.</span></p>` +
      (saved ? `<p class="good"><b>${money(saved)} ${standingNow().marginGoal == null ? "cheaper" : "more margin"} than your best plan here.</b></p>` : "") +
      starList() +
      table(["", "Before", "Now"], rows) +
      (next
        ? dialogActions(
            button("close", "Keep improving", "secondary"),
            "scene:" + (state.scene + 1), // asks before the winning plan is lost
            "Next scenario",
          )
        : dialogActions(button("close", "Keep improving", "secondary"), "compare", "Play more futures")),
    "goal",
  );
  countUp(byId("goalCount"), before.service, now.service);
  celebrate(state.scene);
}

/** The brief of the scenario, or what was gained once a run reaches its goal. */
export function goalDialog(reached = false, saved = 0) {
  if (reached) {
    goalReachedDialog(saved);
    return;
  }
  const briefs = [
    "Explore all planning rules with four weeks of customer demand.",
    "An extra 425 packs are due on day 9, and packing is too slow for them. Look at its production version and its hours. One of them alone is not enough.",
    "The regular vial supplier is five days late. Find a new source or change your buffer.",
    "Packing has five hours per day. Filling is down on days 9–11. Explore longer hours, weekends or the high-speed version. Which one is cheapest?",
    "Vitamin packs use the same empty vials and the same three lines as the antibiotic packs. Decide who waits when packing hours run short. Compare shows each product on its own.",
    "Five people cannot run every line at once, and each change of medicine needs the only cleaning unit. Hand packing is slower but needs fewer people. Use the board in Schedule to decide what goes first.",
    "Every batch of bulk waits in its tank for a test, and one in five fails. One vial in forty is rejected. Keep the filler supplied: change the batch size, the sequence or the tank capacity.",
    "On D10 and D11 the customer truck does not come. Find out what stops next, and what helps more: a second truck or more storage?",
    "Customers order a few days ahead, and the supplier of empty vials stops for days without a word. Check the month plan, then find a rule that works in more than one future. Is it really better, or was it lucky?",
    "The month of the last scenario, now with three customers. The hospital group fines every late pack, the clinics pay the best price and wait, the wholesaler is in between. When packs run short, who gets them first? Being on time is not enough here: the plan has to earn its margin. Check whether the order of customers matters more than having enough vials.",
  ];
  const now = standingNow();
  const best = bestOf(state.scene);
  openDialog(
    (now?.isWon ? "Goal reached · " : "") +
      SCENARIO_NAMES[state.scene],
    "<p>" +
      briefs[state.scene] +
      "</p>" +
      pane(
        statRow("Service goal", SERVICE_GOALS[state.scene] + "%") +
          statRow("Current service", percent(state.run.kpi.service)) +
          (!now
            ? ""
            : now.marginGoal == null
              ? statRow("Cost of this plan", `${money(now.cost)} of ${money(now.budget)}`)
              : statRow("Margin of this plan", `${signedMoney(now.margin)} of ${money(now.marginGoal)}`)) +
          (now?.rooms ? statRow("Of it, larger stores", money(now.rooms)) : "") +
          (now?.fast ? statRow("Of it, high-speed lots", money(now.fast)) : "") +
          (best.margin != null
            ? statRow("Your best plan", `${percent(best.service)} with ${signedMoney(best.margin)}`)
            : best.cost == null
              ? ""
              : statRow("Your best plan", `${percent(best.service)} for ${money(best.cost)}`)) +
          statRow("Sales volume", formatNumber(state.run.kpi.total) + " packs"),
      ) +
      (now ? bentList() + starList() : "") +
      note(
        (state.config.world
          ? "The goal counts in the future this scenario starts with. "
          : "") +
          "Rules, lots, suppliers, versions, hours and people are yours to decide. Sales, opening stock, recipes, suppliers' terms and the trouble of the scenario are given. " +
          (state.config.site
            ? "The cost is the whole bill of the 28 days."
            : "The cost is what you buy, €28 for each paid hour of a person, and what larger stores and high-speed lots cost."),
      ) +
      dialogActions(
        !state.config.world && state.config.site?.pickup.missed.length
          ? button("watchMiss", "Watch the missed trucks", "secondary") +
              button("waysMiss", "Compare the choices", "secondary")
          : state.run.kpi.service < SERVICE_GOALS[state.scene] && state.run.kpi.late
            ? button("late", "See late orders", "secondary")
            : "",
      ),
  );
}

/** The clock has played to the end of the plan. */
export function endDialog() {
  const { service, late } = state.run.kpi;
  const { hidden } = state.opening;
  const target = state.scene && !hidden ? ", target " + SERVICE_GOALS[state.scene] + "%" : "";
  const packs = formatNumber(late) + (late === 1 ? " pack was" : " packs were") + " late.";
  openDialog(
    "Day 28 is done",
    `<p><b>${percent(service)} on time</b>${target}. ${late ? packs : "No pack was late."}</p>` +
      dialogActions(late ? button("late", "See late orders", "secondary") : "", ...(hidden ? ["twin", "What really happened"] : ["watchPlant", "Watch again"])),
  );
}

/** The stars of a scenario, and in the hidden mode its best deal. */
function wonChip(scene) {
  const { stars, cost, margin, pocket } = bestOf(scene);
  if (isCrooked() && pocket != null) {
    return `<span class="wonchip">${chip("Best deal " + signedMoney(pocket), "gold")}</span>`;
  }
  return `<span class="wonchip">${chip(stars ? starRow(stars) : "Goal reached", "gold")}${margin != null ? `<small>best margin ${signedMoney(margin)}</small>` : cost == null ? "" : `<small>best ${money(cost)}</small>`}</span>`;
}

/** One trophy per scenario with a goal, filled for the ones reached. */
function trophies(won) {
  const all = SCENARIO_NAMES.length - 1;
  const stars = sum(SCENARIO_NAMES, (_, scene) => (scene ? starCount(bestOf(scene).stars) : 0));
  return `<div class="trophies"><b>${won.length} of ${all}</b> goals reached · ${stars} of ${3 * all} stars<span>${SCENARIO_NAMES.slice(1)
    .map((name, k) => `<i class="${won.includes(k + 1) ? "won" : ""}" title="${name}">${ICONS.Trophy}</i>`)
    .join("")}</span></div>`;
}

export function scenarioDialog() {
  const isHere = (scene) => scene === state.scene && !state.opening.hidden;
  const won = goalsWon().filter((scene) => scene > 0 && scene < SCENARIO_NAMES.length);
  openDialog(
    "Choose a scenario",
    note("Each scenario starts with its own baseline. You are asked before changes are lost.") +
      trophies(won) +
      (isCrooked() ? note("Best deals are shown as well. Stars are for honest people.") : "") +
      button(
        "enquete",
        `<div>Investigation<small>Another way to play: something is wrong on the floor, and no record shows it</small></div>${ICONS.Search}`,
        "listitem",
      ) +
      button(
        "drift",
        `<div>System and floor<small>Stock leaves a store and nobody books it. Find out which record to trust</small></div>${state.opening.hidden ? ICONS.Check : ICONS.Layers3}`,
        "listitem",
      ) +
      SCENARIO_NAMES.map((name, scene) =>
        button(
          "scene:" + scene,
          `<div>${name}<small>${["Free play · 28 days", "425 extra packs due on day 9", "Empty vials arrive five days late", "Shorter shifts and a filler shutdown", "An antibiotic and a vitamin share vials and lines", "Five people, one cleaning unit, four lines", "Bulk waits for its test, and one batch in five fails", "Two trucks do not come, and the queue reaches the lines", "Customers call late, and the vial supplier misses whole weeks", "Three customers with their own prices, late fees and turn"][scene]}</small></div>${won.includes(scene) || (isCrooked() && bestOf(scene).pocket != null) ? wonChip(scene) + (isHere(scene) ? ICONS.Check : "") : isHere(scene) ? ICONS.Check : scene ? chip(SERVICE_GOALS[scene] + "% goal", "ok") : ICONS.Box}`,
          "listitem",
        ),
      ).join("") +
      dialogActions(
        button("backup", ICONS.Download + " Save scenario", "link") +
          button("import", ICONS.Upload + " Load", "secondary"),
      ) +
      '<input id="loadfile" type="file" accept=".json" hidden>',
  );
}

export function welcomeDialog() {
  openDialog(
    "Welcome to Lineworks",
    "<p>You plan a medicine plant for 28 days. It purifies the broth of a fermentation, fills the medicine into vials and packs them for hospitals. Ship orders on time, without buying or storing too much.</p>" +
      "<p>Start with a plant in trouble: its empty vials come five days late, and only 42% of the packs are on time. One good decision repairs most of it.</p>" +
      `<div class="actions first">${button("help", "How it works", "link")}${button("watchPlant", ICONS.Play + " Just watch", "secondary")}${button("scene:2", "Save the plant", "primary")}</div>` +
      `<p class="small">Or be the detective: ${button("enquete", "investigate a plant whose records are wrong", "link")}</p>`,
    "welcome",
  );
}

const SITE_HELP = `
 <h3>Run the dock</h3><p>Packs go from the rack to the dock, onto a truck, over the road and to the customer. An order is on time when it arrives, not when it leaves. If a truck stays away, the dock fills, then the rack, then packing and filling stop. Dock and trucks in Schedule shows where the packs are. There you book a second truck, rent places or plan a service. Second truck or more storage plays the choices side by side from the clock position; decide soon after the first truck is missing. Select a red stop on the board to see why the line stands still, and what a missed truck changed. What the 28 days cost shows where the money goes.</p>`;

const WORLD_HELP = `
 <h3>Compare plans over many futures</h3><p>In Plan the month, customers order late, suppliers stop, a line breaks down and a truck stays away. All of it is drawn from the number of the future: the same number gives the same future to every plan. One future can be luck, so Compare plays your plans in 10, 20 or 30 of them and says whether the difference is clear. Answers belong to this world: with shorter or rarer stops the buffer on vials is often no longer clearly better. The month plan on the Orders tab checks six months against lines, people and power without a run. In the figures of the 28 days you look back from the end; the plant and the lists only show what is known at the clock.</p>`;

const SITE_RULES =
  "Forklifts move one pallet at a time, and only while the dock is open. Trucks come and leave at fixed hours and take the orders due first. A delivery stays on its truck in the yard until its store has room. Some lines stop for repair after a number of running hours; a planned service starts the count again. A line without enough power waits. Trucks, dock, power and prices are set on the Lines tab.";

export function helpDialog() {
  openDialog(
    "Playing Lineworks",
    `<p>You run a medicine plant for 28 days. Keep orders on time while limiting backlog, excess stock and purchasing spend.</p>
 <h3>What the plant makes</h3><p>Microbes make the medicine in a fermentation elsewhere. The broth arrives here, and purification takes the medicine out of it: 4 g from each litre. This bulk is tested, filled into vials of half a gram and packed.</p>
 <h3>Find an SAP function</h3><p>The list shows what each function does and takes you to its place on the screen.</p>${button("wiki", ICONS.BookOpen + " SAP functions", "secondary")}
 <h3>Try a first experiment</h3><p>${state.scene ? "In the Sandbox, on Antibiotic vial, select Try a 1,440-vial lot." : "Fill vials in lots of 1,440."} Watch the output belt fill behind the vial rack. The replay pauses at the first filler blockage. Increase Vial buffer capacity, plan production again and compare the same instant.</p>${state.scene ? "" : button("demo", ICONS.CirclePlay + " Try a first experiment", "secondary")}
 <h3>Read the floor</h3><p>Play advances plant time. Click a day or scrub the 24-hour strip. Its rows show purification, filling and packing, and hand packing where there is one. Green means running, red blocked, gold waiting for stock, grey blue setup, blue cleaning, and purple no crew or no cleaning unit. The step buttons jump to individual stock movements. Drag to orbit, scroll to zoom or Shift-drag to pan.</p>
 <h3>Read the boards</h3><p>The five boards in front of the plant follow the flow from purchases to customers. Each card is one order: white is planned, yellow waits for you, green is placed or released, blue is in progress, and red ones arrive late. Click a card to open its order.</p>
 <h3>Trace a delay</h3><p>Schedule shows planned and actual work. The Stock ledger lists dependent demand, receipts and issues. Open any proposal to inspect it or make it fixed.</p>
 <h3>Take over the releases</h3><p>On the Release tab, set purchases or process orders to By hand and plan production. Nothing you took over moves until you place or release it. Open an order to see which demand it is for, or to move or reject it.</p>
 <h3>Replan during the shift</h3><p>Stop the clock where you want to decide, change demand or rules, then choose Replan. Everything before that moment stays as it happened. Save a checkpoint first if you want to compare two choices.</p>
 <h3>Schedule the lines</h3><p>The board in Schedule shows what each line does. Move a job or change the rule: you see which customer orders get better or worse, and why, before you apply it. Compare plans plays several rules and a short search.</p>
 <h3>Follow a batch</h3><p>In Batch and quality, Schedule lists the bulk batches. Hold one and the filler waits once the released bulk runs out. Where it went shows the vials, packs and customer orders that hold its bulk. A running job can be closed early from its order.</p>${state.config.site ? SITE_HELP : ""}${state.config.world ? WORLD_HELP : ""}
 <h3>Set up the plant</h3><p>Below the plant, select Set up the plant. People are shifts, a parasol is a free weekend, a stack is a lot, and the length of a road is the delivery time. Drag a thing or its label up or down, or click it for its card. Then plan production.</p><h3>See the domino effect</h3><p>After a plan, Domino effect shows what your changes set in motion against the baseline, step by step and in the order in which it began. With several edits it also takes each one back, to show what that one did.</p><h3>Change the inputs</h3><p>Select the material at the top of the desk. Change stock, recipes, version or suppliers. Orders edits demand and fixed receipts. Lines controls shifts and outages. Plan production applies edits to the full 28 days. Saved runs stay in this browser when local storage is available.</p>` +
      section(
        "rules",
        "Simulation rules",
        "BookOpen",
        `<p>This teaching model uses synthetic data. It simplifies SAP planning. PD nets by day. Sales consume the forecast of their own day, then earlier and later days within the consumption window of the product, in calendar days. Reservations claim available stock from day one. VB checks free stock plus open receipts each morning, before issues. M0 makes the weekly quantities of the master schedule, spread over the working days; a week that has begun is frozen.</p><p>Basic lead times count Monday to Friday. Scheduling by recipe works backward from the end of the due shift. The planning pass converts hours into shift fractions. In execution, wait time uses elapsed hours. Purchased items travel in calendar days. Sources are checked on the required date. Quotas split each proposal, rounding whole items.</p><p>Releases before day one move to opening. In automatic mode, purchases are placed and jobs released on their release day. The first operation issues components per cycle. A running job keeps its machine until complete. With both medicines there is one exception: a line that has waited 30 minutes for a component puts its job aside if it can work on the other medicine, and pays the setup again when it comes back. Cleaning times, a limited crew and hand packing exist from the scenario Scarce lines on. In Batch and quality, bulk stays in quarantine until its test is over, and rejected vials are made again. Each operation has one setup per job. Additional operations wait for the full preceding lot. Post-operation holds use separate staging. Standard shifts start at 06:00. Shifts longer than 18 hours start earlier. ${state.config.site ? SITE_RULES : "Trucks deliver before production. Orders ship oldest first at 17:00 or shift close if later. Excess receipts stage at the dock."} Forecasts do not ship.</p><p>Fixed receipts retain their requested dates and quantities. A fixed production job still needs components and time. Unlocked inputs are cleared and recalculated. Replanning keeps placed purchases, released jobs, fixed orders, stock and work in progress. It uses the hours, rates and rules you set, from that moment; line hours change from the next day. Opening stock and store capacities only change with a run from day 1. Demand links are the intention of the plan: the earliest supply covers the earliest need, after safety stock. Invalid proposals remain visible in planned balances but never enter actual stock.</p><p>By default the three lines purify, fill and pack. The recipe says which line performs an operation. The day bars show hours worked in green and time blocked in red. The two product belts hold 12 vials and 4 packs, with 7 and 18 seconds per pitch. They drain even off shift. Bulk moves in transfers of up to 10 g. A full destination blocks a machine once its belt fills. Machine motion follows cycle progress. Tanks and storage graphics show stock levels in grouped loads. Click an individual moving vial or pack for its order and inputs. Items without a BOM use inputs that are not tracked.</p>`,
      ) +
      dialogActions(""),
  );
}

const PRODUCTION_ORDER = ELEMENT_NAMES.indexOf("Production order");

export function elementDialog(index = -1) {
  if (index !== -2) {
    state.editing =
      index < 0
        ? {
            type: state.orderTab ? 3 : 0,
            m: state.orderTab
              ? state.orderFilter < 0
                ? 4
                : state.orderFilter
              : MATERIALS[state.orderFilter]?.finished
                ? state.orderFilter
                : 0,
            d: state.day,
            q: 100,
            locked: true,
            index,
          }
        : { ...state.draft.orders[index], index };
  }
  const type = state.editing.type;
  // Medicine is made with process orders. Only an old file or an import still brings a production order.
  const kinds = [...ELEMENT_NAMES.keys()].filter((k) => k !== PRODUCTION_ORDER || k === type);
  let html = selectField(
    "Element",
    "edit.type",
    kinds.map((k) => ELEMENT_NAMES[k]),
    "",
    kinds.map(String),
  );
  if (type === 0) {
    html += note("Confirmed customer demand is measured in finished packs.");
  }
  // Customers only buy finished products.
  const choices = materialNames()
    .map((_, material) => material)
    .filter((material) => type !== 0 || MATERIALS[material].finished);
  if (choices.length > 1) {
    html += selectField(
      type === 0 ? "Product" : "Material",
      "edit.m",
      choices.map((material) => MATERIAL_NAMES[material]),
      "",
      choices.map(String),
    );
  }
  if (type === 0 && state.draft.customers) {
    state.editing.c ??= 0;
    html += selectField("Customer", "edit.c", CUSTOMER_NAMES);
  }
  html +=
    selectField(type === 2 ? "Issue date" : "Due date", "edit.d", DAY_LABELS) +
    numberField("Quantity", "edit.q", UNITS[state.editing.m], 1, 1, 99999, "", 10);
  if (type >= 3) {
    html +=
      checkboxField("Fixed receipt", "edit.locked") +
      note(
        state.editing.locked
          ? type >= 7
            ? "This order will consume materials and line time. Its requested date and quantity stay fixed."
            : "This inbound receipt is available on its due date. It replaces any duplicate supply you remove. Prices use supplier A for manual receipts."
          : "The next run discards this input and generates supply for any net shortage.",
      );
  } else {
    html += note(
      type === 2 ? "The plant protects this stock as soon as it becomes available." : HINTS.forecast[1],
    );
  }
  if (type === 0) {
    html += '<div id="atp">' + checkText(state) + "</div>";
  }
  openDialog(
    state.editing.index < 0 ? "New element" : "Edit element",
    html +
      dialogActions(
        state.editing.index >= 0 ? button("delete", ICONS.Trash2 + " Delete", "link bad") : "",
        "applyOrder",
        state.editing.index < 0 ? "Add to draft" : "Apply changes",
      ),
  );
}

/** The order with this number at the clock position, else the one that stayed in the plan. */
export function findOrder(no) {
  const matches = state.run.orders.filter((order) => order.no === no);
  return (
    matches.find((order) => orderStatus(order, state.time)) ??
    matches.find((order) => order.dropped == null) ??
    matches.at(-1)
  );
}

function demandPane(order) {
  const { run, time } = state;
  const rows = coversAt(order, run, time).map((piece) =>
    statRow(
      piece.kind +
        (piece.id ? " " + saleLink(piece.id) : "") +
        (piece.id && piece.d != null ? " · " + dayCode(piece.d) : ""),
      quantity(order.m, piece.q),
    ),
  );
  const isThere = ({ id }) => run.orders.some((job) => job.no === id && orderStatus(job, time));
  const parents = (order.feeds || [])
    .filter((piece) => !run.config.world || isThere(piece))
    .slice(0, 8)
    .map((piece) => button("order:" + piece.id, piece.id, "link"))
    .join(" ");
  return (
    DIVIDER +
    "<h3>For which demand</h3>" +
    pane(rows.join("") || "No open demand.") +
    (parents ? '<div class="small parents">Goes into ' + parents + "</div>" : "")
  );
}

/** What the availability check says of the components of an order: released, or one that you may release now. */
function partsText(order, isMine) {
  if (isMine) {
    const missing = missingIfReleased([order]).get(order.id);
    return missing
      ? `<p class="blocked-text">If you release it now, this is missing: ${missing}.</p>`
      : note("If you release it now, all components are confirmed.");
  }
  const missing = missingNow(order);
  return missing
    ? `<p class="blocked-text">Missing: ${missing}.</p>`
    : missing == null
      ? ""
      : note("All components are confirmed: in stock, or on order for the start day.");
}

/** The status of an order in the words of the floor, with what holds it up. */
function statusText(order, status) {
  if (!status) {
    return order.dropped != null ? order.reason : "Not planned yet";
  }
  if (status === "Received" && order.ops) {
    return "Finished";
  }
  if (status === "Unloading" && state.config.site) {
    return "On its truck in the yard";
  }
  if (status !== "Running") {
    return status;
  }
  const station = state.now.stations.find(({ job }) => job === order.id);
  if (!station || ["Running", "Indexing"].includes(station.state)) {
    return "In progress";
  }
  const isWaiting = station.state === "Starved" && awaitsIssue(state.run, station.m, state.time, station.q);
  const what = isWaiting ? "waits for a goods issue" : stateWords(station.state);
  return "In progress · " + LINE_NAMES[station.l] + " " + what;
}

export function orderDialog(no) {
  const order = findOrder(no);
  if (!order) {
    return;
  }
  const status = orderStatus(order, state.time);
  const isOpen = status === "Proposal" || status === "Fixed proposal";
  const verb = order.ops ? "Release" : "Place";
  const unit = " " + UNITS[order.m];
  const { time } = state;
  const minute = shortTime;
  const { world } = state.config; // then nothing that happens after the clock is told
  const late = lateText(order, time, !!state.config.world);
  const done = order.finishAt != null && order.finishAt <= time;
  const placed = order.placed != null && order.placed <= time;
  const planned = quantityAt(order, time);
  const batch = batchOf(order.m, order.id);
  let html = "<p>" + MATERIAL_NAMES[order.m] + " · " + quantity(order.m, planned) + "</p>";
  html += late ? '<p class="blocked-text">' + late + "</p>" : "";
  const gap = order.ops || done ? null : gapSince(state.run, order.m, order.vendor ?? 0, time);
  if (gap != null) {
    html += `<p class="blocked-text">Supplier ${order.vendor ? "B" : "A"} delivers nothing since ${dayCode(gap)}.</p>`;
  }
  html += pane(
    "<h3>Now · " +
      minute(time) +
      "</h3>" +
      statRow("Status", statusText(order, status)) +
      (placed
        ? statRow(
            !order.ops ? "Arrived so far" : manualNow().confirm ? "Confirmed so far" : "Made so far",
            formatNumber(madeSoFar(order, state.run, time)) + " of " + formatNumber(planned) + unit,
          ) +
          statRow(order.ops ? "Released" : "Placed", minute(order.placed) + (order.byHand ? " · by you" : ""))
        : "") +
      (batch ? statRow("Batch", batchLink(batch)) : "") +
      (order.sale ? statRow("Made to order for", saleLink(order.sale)) : ""),
  );
  const started = order.startAt != null && order.startAt <= time;
  const end = order.ops
    ? [done ? "Finished" : "Expected finish", order.planning ? "Never: it only plans parts" : "Not by day 28"]
    : [done ? "Arrived" : "Expected arrival", order.arrival == null ? "—" : dayCode(order.arrival)];
  html += pane(
    "<h3>Plan</h3>" +
      statRow("Due", dayCode(order.d)) +
      (placed ? "" : statRow("Release", order.release == null ? "Fixed" : dayCode(order.release))) +
      (order.ops && order.startAt != null && (started || !world)
        ? statRow(started ? "Started" : "Starts", minute(order.startAt))
        : "") +
      (world && !done
        ? order.ops
          ? ""
          : statRow("Expected arrival", end[1])
        : statRow(end[0], order.finishAt == null ? end[1] : minute(order.finishAt))) +
      (order.fixed ? statRow("Date and quantity", "Fixed") : "") +
      (order.ops && !order.invalid ? statRow("Production version", versionText(order.version)) : "") +
      (order.why ? statRow("Trigger", order.why) : ""),
  );
  html += postingPane(order) + costPane(order) + demandPane(order) + batchPane(order);
  if (order.vendor != null) {
    html += pane(
      statRow("Supplier", order.vendor ? "B" : "A") + statRow("Unit price", "€" + formatNumber(order.price)),
    );
  }
  if (order.ops) {
    html +=
      DIVIDER +
      "<h3>Bill of materials</h3>" +
      componentsOf(order, time, rulesAt(state.run, time))
        .map((item) =>
          button(
            "ledger:" + item.m,
            "<span>" + MATERIAL_NAMES[item.m] + "</span><span>" + quantity(item.m, item.q) + "</span>",
            "listitem",
          ),
        )
        .join("") +
      (order.invalid || order.planning ? "" : partsText(order, isOpen && isManual(order))) +
      note(
        "Component issue · " +
          (order.start == null || (world && !started) ? "Pending" : dayCode(order.start)),
      ) +
      pane(order.ops.map((op) => statRow(LINE_NAMES[op.line], formatNumber(op.hrs) + " h")).join(""));
  }
  if (order.shortage && (!world || order.shortage.d < state.day)) {
    html += note(
      "First starved on " +
        dayCode(order.shortage.d) +
        " by a shortage of " +
        quantity(order.shortage.m, order.shortage.q) +
        " of " +
        MATERIAL_NAMES[order.shortage.m] +
        ".",
    );
  }
  if (order.block != null && !world) {
    html += note("Still waiting for " + MATERIAL_NAMES[order.block] + ".");
  }
  if (order.invalid) {
    html += note("Review the selected production version or supplier validity.");
  }
  if (order.closedAt <= time) {
    html += note("Closed early. It was planned for " + quantity(order.m, order.closedFrom) + ".");
  }
  if (["Running", "Put aside"].includes(status) && order.ops.length === 1 && !isClosed(order)) {
    html +=
      button("closeOrder:" + no, "Close at what it has made", "secondary wide") +
      note("The unit on the machine is still finished. What is missing is planned again from now.");
  }
  const mine = isOpen && isManual(order);
  if (mine) {
    state.editing = { no, d: order.d, q: order.q };
    html +=
      DIVIDER +
      "<h3>Change this proposal</h3>" +
      pair(
        selectField("Due date", "edit.d", DAY_LABELS),
        numberField("Quantity", "edit.q", UNITS[order.m], 1, 1, 99999, "", 10),
      ) +
      '<div class="duo stacked">' +
      button("moveOrder", ICONS.CalendarDays + " Apply and fix", "secondary") +
      button("rejectOrder:" + no, ICONS.X + " Reject", "secondary") +
      "</div>" +
      note("A fixed proposal is left alone by replanning. A rejected one returns only when you replan.");
  }
  if (order.planning) {
    html += note(
      "A planned order of the planning segment (strategy 50). MRP orders its parts, and a customer order " +
        "takes its place. It can never become a process order.",
    );
  } else if (!mine && !order.fixed && !order.invalid) {
    html += note(
      order.ops
        ? "Firming keeps this quantity and target date. The job still competes for line capacity."
        : "Firming fixes this inbound quantity on its modeled arrival day. It becomes a manual purchase receipt.",
    );
  }
  openDialog(
    no + " · " + elementName(order, state.time),
    html +
      (mine
        ? dialogActions(button("close", "Close", "link"), "place:" + no, verb + " now")
        : dialogActions(
            // An order that the plan drops after the clock can still be fixed now, and says nothing about later.
            !order.fixed &&
              !order.invalid &&
              !order.planning &&
              (order.dropped ?? Infinity) > state.time &&
              !(order.arrival >= 28)
              ? button("firm:" + no, ICONS.LockKeyhole + " Fix receipt", "secondary")
              : "",
          )),
  );
}

export function selectLine(line) {
  if (state.playing) {
    stopPlayback();
    renderTimeline();
  }
  state.line = line;
  state.tab = 2;
  renderDesk();
  if (innerWidth <= 800) {
    byId("inspector").scrollIntoView({ behavior: "smooth" });
  }
}

export function componentList(inputs) {
  return inputs?.length
    ? inputs
        .map((input) =>
          button(
            "from:" + input.m + ":" + input.lot + ":" + input.index,
            `<div>${MATERIAL_NAMES[input.m]}<small>${input.lot ? "Order " + state.run.orderNo(input.lot) : "Opening stock"} · ${MATERIALS[input.m].belt ? "unit " + formatNumber(input.index + 1) : "offset " + formatNumber(input.index)}</small></div><b>${quantity(input.m, input.q)}</b>`,
            "listitem",
          ),
        )
        .join("")
    : note("No tracked components on this operation.");
}

export function unitDialog(unit) {
  if (!unit) {
    return;
  }
  const job = unit.j;
  const position =
    state.time < unit.begin
      ? "Planned"
      : unit.rejected && state.time >= unit.done
        ? "Rejected at inspection"
        : unit.done == null || state.time < unit.done
          ? LINE_NAMES[unit.line] + " · In process"
          : unit.out != null && state.time >= unit.out
            ? "Received into stock"
            : unit.enter != null && state.time >= unit.enter
              ? "Conveyor"
              : "Awaiting transfer";
  let html = pane(
    statRow("Position at " + clock(state.time), position) +
      statRow("Lot", orderLink(job.no)) +
      statRow("Quantity", quantity(job.m, unit.q)) +
      statRow("Cycle started", timestamp(unit.begin)) +
      (unit.done != null ? statRow("Machine finish", timestamp(unit.done)) : "") +
      (unit.enter != null ? statRow("Belt entry", timestamp(unit.enter)) : "") +
      (unit.out != null ? statRow("Stock receipt", timestamp(unit.out)) : ""),
  );
  html += DIVIDER + "<h3>Components issued</h3>" + componentList(unit.inputs);
  html += dialogActions(
    button("ledger:" + job.m, "Stock ledger", "link") +
      (unit.enter != null ? button("at:" + unit.enter, "Belt entry", "secondary") : ""),
  );
  openDialog(
    MATERIAL_NAMES[job.m] +
      " · " +
      (MATERIALS[job.m].belt ? "#" + formatNumber(unit.index + 1) : "Transfer " + formatNumber(unit.index)),
    html,
  );
}

export const movementLabel = (movement) =>
  movement.why === "Component issue"
    ? "Issued to " + movement.ref.replace("Order", "order")
    : movement.quarantined || movement.rejected
      ? `${movement.why} · ${quantity(movement.m, Math.abs(movement.quarantined ?? movement.rejected))} · ${movement.ref}`
      : movement.why + (movement.ref ? " · " + movement.ref : "");

export function movementList(movements) {
  return (
    movements
      .map((movement) =>
        button(
          "at:" + movement.t,
          "<div>" +
            MATERIAL_NAMES[movement.m] +
            " · " +
            (movement.q > 0 ? "+" : "") +
            quantity(movement.m, movement.q) +
            "<small>" +
            movementLabel(movement) +
            "</small></div><small>" +
            timestamp(movement.t) +
            "</small>",
          "listitem",
        ),
      )
      .join("") || note("No earlier stock movements.")
  );
}

/** [lot, quantity] of what is on hand in a store at the clock position. */
export function lotsLeft(store) {
  const movements = state.run.des.series[store];
  const count = state.run.des.upper(movements, state.time, "t");
  const lots = new Map();
  for (let k = 0; k < count; k++) {
    const movement = movements[k];
    if (movement.q > 0) {
      lots.set(movement.lot, (lots.get(movement.lot) || 0) + movement.q);
    }
    for (const input of movement.inputs || []) {
      lots.set(input.lot, (lots.get(input.lot) || 0) - input.q);
    }
  }
  return [...lots].filter(([_lot, left]) => left > 1e-5);
}

/** With a dock: what is on the site, or on the road, but not in this store. */
function siteStock(store) {
  const yard = sum(vehiclesAt(state.run, state.time), ({ rest }) =>
    sum(rest, ({ m, q }) => (m === store ? q : 0)),
  );
  const rows = yard ? statRow("On trucks in the yard", quantity(store, yard)) : "";
  if (!MATERIALS[store].finished) {
    return rows && pane(rows);
  }
  const { dock, road } = packsAway(state.run, store, state.time);
  return pane(
    statRow("On the dock", quantity(store, dock)) + statRow("On the road", quantity(store, road)) + rows,
  );
}

export function storeDialog(store) {
  const movements = stockMoves(state.run.des.series[store]);
  const count = state.run.des.upper(movements, state.time, "t");
  const qty = state.now.stock[store];
  const limit = state.run.des.limitAt(store, state.time);
  const { site } = state.config;
  const rented = site ? rentedAt(state.run, store, state.time) : 0;
  const inTest = state.now.quarantine?.[store] ?? 0;
  const { level, medicine } = MATERIALS[store];
  const belt = MATERIALS[store].belt?.id;
  const mixed = state.config.mats.length > 6;
  const remaining = lotsLeft(store);
  let html = pane(
    statRow("Available at " + clock(state.time), quantity(store, qty)) +
      (limit
        ? statRow("Capacity", quantity(store, limit)) +
          (rented ? statRow("Of these rented", formatNumber(rented) + " places") : "") +
          statRow("Free space", quantity(store, limit - qty - inTest)) +
          (inTest ? statRow("Filling, in test or on hold", quantity(store, inTest)) : "")
        : "") +
      (belt != null
        ? statRow("On the conveyor", state.now.conveyors[belt].length + " of " + state.run.des.slots[belt])
        : ""),
  );
  if (site) {
    html += siteStock(store);
  } else if (limit != null) {
    let staged = Math.max(0, state.config.mats[store].stock - limit);
    for (const order of state.run.orders) {
      if (order.m === store && order.docked != null && order.docked <= state.time) {
        staged += order.q;
      }
    }
    for (let k = 1; k < count; k++) {
      if (
        movements[k].q > 0 &&
        (!movements[k].lot || state.run.orders[movements[k].lot - 1]?.docked != null)
      ) {
        staged -= movements[k].q;
      }
    }
    if (staged > 1e-4) {
      html += pane(statRow("In staging", quantity(store, staged)));
    }
  }
  if (limit != null && state.config.mats[store].stock > limit) {
    html += note("Excess opening inventory waits in staging and feeds this store as space opens.");
  }
  if (level === 2) {
    html += note(
      medicine === "Vitamin"
        ? "The small vessel with the yellow band holds the vitamin. Each transfer holds up to 10 g."
        : "Two equal vessels share the buffer. Stock occupies the left one first. The card on a vessel is green when its bulk may be used, and yellow while some of it is in its test. Each transfer holds up to 10 g.",
    );
  }
  if (level < 2 && mixed) {
    html += note(
      level === 0
        ? "Antibiotic packs are on the lower level of the rack, vitamin packs on the upper one. Each level shows 24 equal shares of its capacity."
        : "Antibiotic vials use two shelves, vitamin vials the third. Both medicines share the conveyor.",
    );
  } else if (level < 2) {
    html += note(
      level === 0
        ? "The six warehouse pallets hold finished packs. The visible cases encode 48 equal shares of storage capacity."
        : "The rack shows 24 equal shares of vial storage. Each moving vial on the conveyor is an individual unit.",
    );
  }
  if (level !== 2) {
    html += note(
      level === 1
        ? "Green shelves hold vials that packing may use. What inspection rejects goes into the red cage in the store."
        : "Green bays hold stock that may be used. Stock that is still in quality inspection stands in the yellow bay.",
    );
  }
  if (level === 3) {
    const { loads, size } = floorLoads(store, mixed);
    html += note(
      "The floor shows up to " +
        loads +
        " loads of " +
        size +
        " " +
        UNITS[store] +
        " each. Exact quantities are listed here.",
    );
  }
  if (remaining.length) {
    html +=
      DIVIDER +
      "<h3>Batches, the next one to be used first</h3>" +
      remaining
        .slice(0, 20)
        .map(([lot, left]) => {
          const { no } = batchOf(store, lot);
          const origin = lot ? "Order " + state.run.orderNo(lot) : "Opening stock";
          return button(
            "lot:" + no,
            `<span>${no}<small>${origin}</small></span><b>${quantity(store, left)}</b>`,
            "listitem",
          );
        })
        .join("");
  }
  if (belt != null && state.now.conveyors[belt].length) {
    html +=
      DIVIDER +
      "<h3>On the belt</h3>" +
      state.now.conveyors[belt]
        .map(({ p: unit, pos }) =>
          button(
            "unit:" + unit.id,
            "<span>Order " +
              unit.j.no +
              " · #" +
              formatNumber(unit.index + 1) +
              "</span><b>" +
              Math.round(pos * 100) +
              "%</b>",
            "listitem",
          ),
        )
        .join("");
  }
  html +=
    DIVIDER +
    "<h3>Last movements</h3>" +
    movementList(movements.slice(Math.max(1, count - 5), count).reverse());
  openDialog(
    storeLabel(store, state.config.site) || MATERIAL_NAMES[store],
    html +
      dialogActions(
        button("choose:" + store, "Edit settings", "secondary") +
          button("ledger:" + store, "Stock ledger", "secondary"),
      ),
  );
}

export function onFloorPick(hit) {
  if (hit.setting) {
    return openSetting(hit.setting);
  }
  if (hit.order) {
    return orderDialog(hit.order);
  }
  if (hit.board != null) {
    // A pallet of the dock names its customer orders, a card on the customer board its due day.
    const ids =
      hit.sales ??
      (state.config.site ? state.run.sales : []).flatMap((sale) =>
        hit.card === "due" + sale.d && saleAt(state.run, sale, state.time).arrived < sale.q ? [sale.id] : [],
      );
    if (ids.length) {
      return saleDialog(ids);
    }
    if (hit.board === 4) {
      return eventsDialog(2);
    }
    if (state.playing) {
      stopPlayback();
      renderTimeline();
    }
    state.tab = 3;
    return renderDesk();
  }
  if (typeof hit == "object") {
    return unitDialog(hit);
  }
  if (hit >= 1 && hit <= state.now.stations.length) {
    return selectLine(hit - 1);
  }
  const store = pickedStore(hit);
  if (store != null) {
    return storeDialog(store);
  }
  if (hit === 20) {
    return eventsDialog(2);
  }
}

/** With a dock: who stands at the door now. */
function doorText() {
  const here = customerTruckAt(state.run, state.time);
  return here
    ? `${here.no} · ${here.loaded} of ${here.room} pallets`
    : (state.run.des.siteAt(state.time).door ?? "No truck");
}

/** With a dock: a truck, and when its packs reach the customers or its goods are all in the stores. */
function truckVisit({ kind, no, in: come, t, out, arrive, state: how }) {
  const from = no + " · " + shortTime(come);
  if (how === "Missed") {
    return from + '<small class="bad">Did not come</small>';
  }
  return kind === "Outbound"
    ? `${from}<small>${state.config.world && t > state.time ? "Leaves" : "Left"} ${shortTime(t)}, at the customers ${shortTime(arrive)}</small>`
    : `${from}<small>${kind === "Returns" ? "Returned packs" : "Delivery"}, ${state.config.world && out > state.time ? "being unloaded" : out === Infinity ? "not empty by the end of D28" : "empty " + shortTime(out)}</small>`;
}

/** One entry per material: a truck to customers has one per order. */
const byMaterial = (items) =>
  [...new Set(items.map(({ m }) => m))].map((m) => ({
    m,
    q: sum(items, (item) => (item.m === m ? item.q : 0)),
  }));

/** With a dock: one move of a forklift. */
function moveRow(move) {
  const { a, b, m, q, from, to } = move;
  const minute = (t) => clock(t).slice(0, -3);
  return button(
    "at:" + a,
    `<div>${quantity(m, q)} ${MATERIAL_NAMES[m]}` +
      `<small>From ${placeName(from, m)} to ${placeName(to, m)} · ${loadText(move, state.run.orderNo)}</small></div>` +
      `<div class="right">${dayCode(Math.floor(a / DAY))}<small>${minute(a)} to ${minute(b)}</small></div>`,
    "listitem move",
  );
}

function waitRow(wait) {
  const { title, detail } = waitText(wait);
  return button("at:" + wait.a, `<div>${title}<small>${detail}</small></div>`, "listitem");
}

const MOVES = 4;
const WAITS = 5; // stands under Moves

export function eventsDialog(tab = 0, page = 0) {
  const timeline = state.run.des;
  const { site } = state.config;
  let html = segments(
    "flow",
    ["Blocks", "Shortages", "Trucks", "Stock", ...(site ? ["Moves"] : [])],
    Math.min(tab, MOVES),
  );
  const list = {
    0: () => timeline.blocks,
    1: () => timeline.breaks,
    2: () =>
      site
        ? [
            ...timeline.trucks,
            ...missedTrucks(state.run).map((truck) => ({ ...truck, in: truck.come })),
          ].sort((a, b) => a.in - b.in)
        : timeline.trucks,
    3: () => stockMoves(state.run.events),
    [MOVES]: () => timeline.moves,
    [WAITS]: () => [...timeline.waits].sort((a, b) => a.a - b.a),
  }[tab]();
  const timeKey = tab < 2 || tab >= MOVES ? "a" : "t";
  // In a world the list ends at the clock.
  const begin = tab === 2 ? "in" : timeKey;
  const all = state.config.world ? list.filter((entry) => entry[begin] <= state.time) : list;
  let shown = tab < 2 ? all.filter((stop) => stop.b - stop.a >= 10) : all;
  if (!shown.length) {
    shown = all;
  }
  const total = shown.length;
  const recent = [3, MOVES].includes(tab) ? Math.max(0, timeline.upper(shown, state.time, timeKey) - 12) : 0;
  const start = page < 0 ? Math.max(0, recent) : Math.min(Math.max(0, total - 1), page * 30);
  const rows = shown.slice(start, start + 30);
  html += note(
    tab < 2
      ? "Select a stop to inspect it. " +
          (shown.length !== all.length
            ? "Showing stops of at least 10 seconds. Totals include shorter stops."
            : "")
      : tab === 2
        ? `Select a truck to jump to its ${state.config.site ? "arrival" : "loading time"}.`
        : tab === MOVES
          ? "A forklift moves one pallet at a time. Select a move to jump to its start."
          : tab === WAITS
            ? "What had to wait at the dock, for how long, and why."
            : "Each transfer changes available stock. Select a row to jump to its exact time.",
  );
  if (tab >= MOVES) {
    html +=
      '<div class="segments">' +
      button(
        "flow:" + MOVES,
        `Moves · ${formatNumber(timeline.moves.length)}`,
        tab === MOVES ? "selected" : "",
      ) +
      button(
        "flow:" + WAITS,
        `Waits · ${formatNumber(timeline.waits.length)}`,
        tab === WAITS ? "selected" : "",
      ) +
      "</div>" +
      rows.map(tab === MOVES ? moveRow : waitRow).join("");
  } else if (tab === 3) {
    html += movementList(rows);
  } else if (tab === 2) {
    if (state.config.site) {
      html += pane(statRow("At the door", doorText()));
    } else if (state.now.truck) {
      html += pane(
        statRow("At the dock", state.now.truck.kind) + statRow("Transfer", timestamp(state.now.truck.t)),
      );
    }
    html += rows
      .map((truck) =>
        button(
          "at:" + (state.config.site ? truck.in : truck.t),
          "<div>" +
            (state.config.site ? truckVisit(truck) : truck.kind + " · " + timestamp(truck.t)) +
            "<small>" +
            (state.config.site ? byMaterial(truck.items ?? []) : truck.items)
              .map(
                (item) =>
                  quantity(item.m, item.q) +
                  " " +
                  MATERIAL_NAMES[item.m] +
                  (item.id ? " (" + state.run.orderNo(item.id) + ")" : ""),
              )
              .join(", ") +
            "</small></div>",
          "listitem",
        ),
      )
      .join("");
  } else {
    html += rows
      .map(
        (stop) =>
          '<div class="incident">' +
          button(
            "stopAt:" + stop.a + ":" + stop.l,
            "<div>" +
              LINE_NAMES[stop.l] +
              " · " +
              timestamp(stop.a) +
              "<small>" +
              (tab === 0
                ? storeLabel(stop.m, state.config.site) + " full"
                : "Needs " + MATERIAL_NAMES[stop.m]) +
              " · " +
              duration(stop.b - stop.a) +
              "</small></div>",
            "listitem",
          ) +
          (tab === 0
            ? button("replay:" + stop.a + ":" + stop.l, ICONS.CirclePlay, "icon", "Replay this blockage")
            : "") +
          "</div>",
      )
      .join("");
  }
  if (total) {
    html +=
      '<div class="row pagers">' +
      (start > 0
        ? button("page:" + tab + ":" + Math.max(0, Math.floor(start / 30) - 1), "Previous", "link")
        : "<span></span>") +
      "<small>" +
      formatNumber(start + 1) +
      "–" +
      formatNumber(start + rows.length) +
      " of " +
      formatNumber(total) +
      "</small>" +
      (start + 30 < total
        ? button("page:" + tab + ":" + (Math.floor(start / 30) + 1), "Next", "link")
        : "<span></span>") +
      "</div>";
  } else {
    html += pane(state.config.world ? "None so far." : "None recorded in this run.");
  }
  html += dialogActions(
    tab >= MOVES
      ? button("movecsv", ICONS.FileDown + " Export moves and waits", "link")
      : button("eventcsv", ICONS.FileDown + " Export events", "link"),
  );
  openDialog("Simulation events", html);
}

export function issuesDialog() {
  openDialog(
    "Planning exceptions",
    note("These proposals have no valid production path or source. They cannot supply actual stock.") +
      state.run.issues
        .slice(0, 40)
        .map((issue) =>
          button(
            "choose:" + issue.m,
            "<div>" +
              MATERIAL_NAMES[issue.m] +
              " · " +
              dayCode(issue.d) +
              "<small>" +
              issue.msg +
              "</small></div>",
            "listitem",
          ),
        )
        .join("") +
      dialogActions(""),
  );
}
