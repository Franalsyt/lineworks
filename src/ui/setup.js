// "Set up the plant": the main settings as things in the 3D plant. A click opens a small card with pictures,
// a drag up or down changes the thing in the hand. Both write into the same draft as the planning desk.
import { LINE_NAMES, MATERIALS, MATERIAL_NAMES, ONE, UNITS, madeOn, versionText } from "../engine/catalog.js";
import { byLevel, formatNumber } from "../engine/util.js";
import { lotLadder, usualLimits, usualSize } from "../floor/setup.js";
import { button, byId, iconButton, keepFocus } from "./dom.js";
import { renderDesk } from "./desk.js";
import { sound } from "./feel.js";
import { checkboxField, note, numberField, roomNote, speedNote } from "./parts.js";
import { renderTimeline, stopPlayback } from "./playback.js";
import { state } from "./state.js";

const [INK, GREEN, ORANGE, BLUE, RED, GREY] = ["#355261", "#25af97", "#ff8a30", "#3f8fd0", "#f36f52", "#c3d3d6"];
const art = (content) => `<svg viewBox="0 0 64 40" aria-hidden="true">${content}</svg>`;
const rect = (x, y, w, h, color, r = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>`;
const circle = (x, y, r, color) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;

const person = (x, color) => circle(x, 11, 5, color) + `<path d="M${x - 8} 35v-9q0-8 8-8t8 8v9Z" fill="${color}"/>`;
/** How many of three shifts work: sun, dusk and night. */
const shiftArt = (count) => art([12, 32, 52].map((x, k) => person(x, k < count ? GREEN : "#dfe9e7")).join(""));
const stackArt = (count, color = ORANGE) =>
  art(
    Array.from({ length: count }, (_, k) => rect(18, 31 - 6 * k, 28, 5, color, 1.5)).join("") +
      rect(14, 37, 36, 2, INK, 1),
  );
const vanArt = (colors) =>
  art(
    colors
      .map((color, k) => {
        const x = colors.length > 1 ? 2 + 31 * k : 12;
        const s = colors.length > 1 ? 0.72 : 1;
        return `<g transform="translate(${x} ${colors.length > 1 ? 10 : 2}) scale(${s})">${rect(0, 6, 26, 20, color)}${rect(27, 13, 13, 13, INK)}${circle(9, 29, 4, INK)}${circle(31, 29, 4, INK)}</g>`;
      })
      .join(""),
  );
const ARTS = {
  parasol: art(
    `<path d="M10 18Q32-6 54 18Z" fill="${ORANGE}"/>` + rect(31, 16, 2.5, 21, INK, 1) + rect(38, 31, 20, 3, BLUE, 1),
  ),
  floodlight: art(
    `<path d="M20 17 6 38h52L44 17Z" fill="#fff0b8"/>` + rect(18, 5, 28, 12, INK) + rect(21, 8, 10, 6, "#ffc448", 1) + rect(33, 8, 10, 6, "#ffc448", 1),
  ),
  standard: art(circle(32, 21, 13, GREY) + `<path d="M32 21 27 13" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`),
  fast: art(
    circle(32, 21, 13, ORANGE) +
      `<path d="M32 21 41 16M4 14h10M2 21h10M4 28h10" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`,
  ),
};

/** A choice as pictures. `choices`: [value, title, small text, picture]. */
const pictures = (path, value, choices) =>
  `<div class="pictures${choices.length === 4 ? " four" : ""}">` +
  choices
    .map(([own, title, small, picture]) =>
      button(
        `set:${path}:${JSON.stringify(own).replaceAll('"', "&quot;")}`,
        picture + `<b>${title}</b><small>${small}</small>`,
        own === value ? "selected" : "",
      ),
    )
    .join("") +
  "</div>";

/** The products of a line; with two, each has its own part of the card. */
const madeBy = (line) => madeOn(line, state.draft.mats.length);
const forEachProduct = (list, draw) =>
  list.map((m) => (list.length > 1 ? `<h4>${MATERIAL_NAMES[m]}</h4>` : "") + draw(m)).join("");
/** A material and the one of the other medicine that stands in the same place. */
const together = (m) => madeBy(2 - MATERIALS[m].level);

/** Per kind of setting: its title, what its card holds, and what one step of a drag does. */
const KINDS = {
  crew: {
    title: (line) => LINE_NAMES[line] + " shifts",
    text: "More hours make more, and hide other problems. A line that waits for material gains nothing from them.",
    card(line) {
      const path = `shifts.${line}.hours`;
      return (
        pictures(path, state.draft.shifts[line].hours, [
          [8, "1 shift", "8 h", shiftArt(1)],
          [16, "2 shifts", "16 h", shiftArt(2)],
          [24, "3 shifts", "24 h", shiftArt(3)],
        ]) + numberField("Hours a day", path, "hours", 0.5, 1, 24, "", 1)
      );
    },
    step(line, way, apply) {
      const { hours } = state.draft.shifts[line];
      const next = way > 0 ? 4 * Math.floor(hours / 4 + 1) : 4 * Math.ceil(hours / 4 - 1);
      apply(`shifts.${line}.hours`, Math.max(4, Math.min(24, next)));
    },
  },
  weekend: {
    title: (line) => LINE_NAMES[line] + " on weekends",
    text: "Two more days a week for this line. It helps only if the lines before and after it can keep up.",
    card: (line) =>
      pictures(`shifts.${line}.weekend`, state.draft.shifts[line].weekend, [
        [false, "Closed", "Monday to Friday", ARTS.parasol],
        [true, "Works", "All seven days", ARTS.floodlight],
      ]),
    step: (line, way, apply) => apply(`shifts.${line}.weekend`, way > 0),
  },
  speed: {
    title: (line) => LINE_NAMES[line] + " speed",
    text: "High speed runs faster but takes longer to set up, so it pays off with large lots.",
    card: (line) =>
      forEachProduct(madeBy(line), (m) => {
        const { versions, version, anyVersion } = state.draft.mats[m];
        const facts = (k) => {
          const [op] = versions[k].ops;
          return `${formatNumber(op.rate)} ${UNITS[m]} / h, setup ${formatNumber(op.setup)} h`;
        };
        return (
          pictures(
            `mats.${m}.version`,
            version,
            [ARTS.standard, ARTS.fast].map((picture, k) => [k, versionText(k), facts(k), picture]),
          ) +
          speedNote(state.draft) +
          (anyVersion ? note("The plan chooses the version of this material itself.") : "")
        );
      }),
    step: (line, way, apply) => madeBy(line).forEach((m) => apply(`mats.${m}.version`, way > 0 ? 1 : 0)),
  },
  lot: {
    title: () => "Lot size",
    text: "Small lots follow demand and need many setups. Large lots save setups and fill the stores.",
    card: (first) =>
      forEachProduct(together(first), (m) => {
        const mat = state.draft.mats[m];
        const color = [GREEN, ORANGE, BLUE][2 - MATERIALS[m].level];
        const demand = mat.mrp === "PD";
        return (
          pictures(`mats.${m}.lot`, mat.lot, [
            ["EX", "As needed", "Only what is asked for", stackArt(1, color)],
            ["FX", "Fixed", `${formatNumber(mat.size)} ${UNITS[m]} each time`, stackArt(3, color)],
            ...(demand
              ? [
                  ["WB", "Weekly", "One lot a week", stackArt(4, color)],
                  ["MB", "Monthly", "One lot a month", stackArt(5, color)],
                ]
              : []),
          ]) +
          (mat.lot === "FX"
            ? numberField("Fixed lot size", `mats.${m}.size`, UNITS[m], 1, 1, 99999, "", Math.round(usualSize(state.draft, m) / 4))
            : "")
        );
      }),
    step(m, way, apply) {
      const { lot, size } = state.draft.mats[m];
      const ladder = lotLadder(state.draft, m);
      const now = lot === "FX" ? size : 0;
      const next = way > 0 ? ladder.find((q) => q > now) : ladder.findLast((q) => q < now);
      if (next === undefined) {
        return;
      }
      if (next) {
        apply(`mats.${m}.size`, next);
      }
      apply(`mats.${m}.lot`, next ? "FX" : "EX");
    },
  },
  store: {
    title: (m) => (together(m).length > 1 ? ["Pack stores", "Vial stores", "Bulk tanks"][m] : MATERIALS[m].store),
    text: "A full store stops the line before it. The red part is the safety stock: the plan never counts on it.",
    card: (first) =>
      forEachProduct(together(first), (m) => {
        const limit = state.draft.limits[m];
        const { ss, buffer, mrp } = state.draft.mats[m];
        const share = Math.min(100, (100 * ss) / limit);
        const jump = usualLimits(state.draft.scene)[m] / 4;
        return (
          `<div class="roombar" role="img" aria-label="${formatNumber(ss)} of ${formatNumber(limit)} ${UNITS[m]} are safety stock"><i style="width:${share}%"></i></div>` +
          numberField("Room", `limits.${m}`, UNITS[m], 1, 1, 99999, "", jump) +
          roomNote(m, state.draft) +
          (buffer && mrp === "DD" ? "" : byLevel(state.draft.mats[m]) ? "" : numberField("Safety stock", `mats.${m}.ss`, UNITS[m], 1, 0, 99999, "", 10))
        );
      }),
    step(first, way, apply) {
      for (const m of together(first)) {
        const jump = usualLimits(state.draft.scene)[m] / 4;
        const next = way > 0 ? Math.floor(state.draft.limits[m] / jump + 1) : Math.ceil(state.draft.limits[m] / jump - 1);
        apply(`limits.${m}`, Math.max(1, next) * jump);
      }
    },
  },
  van: {
    title: (m) => MATERIAL_NAMES[m] + " supplier",
    text: "The longer the road, the earlier the plan must order. A fast supplier usually costs more.",
    card(m) {
      const mat = state.draft.mats[m];
      const facts = ({ price, lead }) => `€${formatNumber(price)} a ${ONE[UNITS[m]]}, ${lead} days`;
      return (
        pictures(`mats.${m}.allocation`, mat.allocation, [
          ["A", "Supplier A", facts(mat.vendors[0]), vanArt([GREEN])],
          ["B", "Supplier B", facts(mat.vendors[1]), vanArt([BLUE])],
          ["Split", "Both", `${mat.quota}% from A`, vanArt([GREEN, BLUE])],
        ]) +
        checkboxField("Plan with each supplier's own days", `mats.${m}.usePIR`) +
        (mat.usePIR ? "" : numberField("Days the plan allows", `mats.${m}.lead`, "days", 1, 0, 60)) +
        numberField("Safety stock", `mats.${m}.ss`, UNITS[m], 1, 0, 99999, "", 10)
      );
    },
    step(m, way, apply) {
      const mat = state.draft.mats[m];
      const vendors = { A: [0], B: [1], Split: [0, 1] }[mat.allocation];
      const paths = mat.usePIR ? vendors.map((k) => `mats.${m}.vendors.${k}.lead`) : [`mats.${m}.lead`];
      const now = mat.usePIR ? mat.vendors[vendors[0]].lead : mat.lead;
      paths.forEach((path) => apply(path, Math.max(0, Math.min(60, now + way))));
    },
  },
};

const partsOf = (key) => {
  const [kind, index] = key.split(":");
  return [KINDS[kind], Number(index), kind];
};

/** Which part of the desk belongs to a setting: it follows what is touched in the plant. */
function followDesk(key) {
  const [, index, kind] = partsOf(key);
  if (["crew", "weekend"].includes(kind)) {
    Object.assign(state, { tab: 2, line: index });
  } else {
    Object.assign(state, { tab: 0, material: kind === "speed" ? madeBy(index)[0] : index });
  }
}

const boxEl = () => byId("setting");

function drawCard() {
  const box = boxEl();
  const key = state.setup?.open;
  box.hidden = !key;
  if (!key) {
    box.innerHTML = "";
    return;
  }
  const [{ title, text, card }, index] = partsOf(key);
  const name = title(index);
  box.setAttribute("aria-label", name);
  const { scrollTop } = box;
  keepFocus(box, () => {
    box.innerHTML = `<div class="row"><h3>${name}</h3>${iconButton("setupClose", "X", "Close")}</div>${card(index)}${note(text)}`;
  });
  box.scrollTop = scrollTop;
}

/** Puts the card on the other side of the stage, so that it never covers what it changes. */
export function placeSetup() {
  const box = boxEl();
  const spot = state.setup?.open && state.floorView?.spotOf(state.setup.open);
  if (!spot || box.hidden) {
    return;
  }
  const { clientWidth: width, clientHeight: height } = box.parentElement;
  const [wide, high] = [box.offsetWidth, box.offsetHeight];
  box.style.left = Math.max(10, spot.left < width / 2 ? width - wide - 14 : 14) + "px";
  box.style.top = Math.max(10, Math.min(height - high - 10, spot.top - high / 2)) + "px";
}

/** Brings the plant and the card in line with the draft. Called whenever the desk is drawn. */
export function showSetup() {
  const [kind, index] = state.setup?.open?.split(":") ?? [];
  const { shifts, mats } = state.draft;
  if (kind && index >= (["crew", "weekend", "speed"].includes(kind) ? shifts : mats).length) {
    state.setup.open = null; // the scenario before this one had more lines or materials
  }
  drawCard();
  state.floorView?.setUp?.(state.setup ? state.draft : null, state.setup?.open ?? null);
  placeSetup();
}

export function openSetting(key) {
  if (!state.setup) {
    return;
  }
  const isNew = state.setup.open !== key;
  state.setup.open = isNew ? key : null;
  if (isNew) {
    followDesk(key);
    boxEl().scrollTop = 0;
  }
  renderDesk();
}

/** One step of a drag. Two products that share a place move together. */
export function dragSetting(key, way, apply) {
  const before = JSON.stringify(state.draft);
  const [{ step }, index] = partsOf(key);
  followDesk(key);
  if (state.setup.open !== key) {
    state.setup.open = null;
  }
  const { material } = state;
  step(index, way, (path, value) => {
    state.material = path.startsWith("mats.") ? Number(path.split(".")[1]) : material; // whose rules apply
    apply(path, value);
  });
  state.material = material;
  if (JSON.stringify(state.draft) !== before) {
    sound(way > 0 ? "up" : "down");
  }
}

/** True if the action belongs to the set-up. */
export function setupAction(action, command, apply) {
  if (action === "setup") {
    state.setup = state.setup ? null : { open: null };
    stopPlayback();
    renderTimeline();
    showSetup();
    return true;
  }
  if (action === "setupClose") {
    state.setup.open = null;
    showSetup();
    return true;
  }
  if (action === "set") {
    const [, path, value] = command.split(":");
    if (path.startsWith("mats.")) {
      state.material = Number(path.split(".")[1]);
    }
    sound("pick");
    apply(path, JSON.parse(value));
    return true;
  }
  return false;
}

/** Numbers typed or stepped in the card belong to its material, also with two products. */
export function initSetup() {
  const follow = ({ target }) => {
    const path = target.closest?.("[data-key]")?.dataset.key ?? target.closest?.("[data-action]")?.dataset.action;
    const m = path?.match(/(?:mats|limits)\.(\d+)/)?.[1];
    if (m !== undefined) {
      state.material = Number(m);
    }
  };
  boxEl().addEventListener("change", follow);
  boxEl().addEventListener("click", follow);
}
