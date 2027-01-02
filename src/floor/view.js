import { LINE_NAMES, MATERIALS, madeOn } from "../engine/catalog.js";
import { formatNumber } from "../engine/util.js";
import { createGpuRenderer } from "./gpu.js";
import { createRenderer } from "./raster.js";
import {
  BAYS,
  BELT_END,
  BELT_START,
  BENCH,
  OUTFEED,
  ROBOT,
  SPOTS,
  benchPack,
  loadSpot,
  motionAt,
  slot,
} from "./motion.js";
import { floorLoads, inTestAt, pickedStore, rejectedAt, storePick } from "./loads.js";
import { BOARD_NAMES, boardsAt } from "./boards.js";
import { nameOf } from "./names.js";
import { LABEL_SPOTS, dockTexts, drawDock, drawLift, drawStanding } from "./dock-view.js";
import { loadSize } from "./dock.js";
import { PLANT_FIT, SITE_FIT } from "./camera.js";
import { BULK, BULK_WAITS, VITAMIN, VITAMIN_WAITS, WASH_BLUE } from "./colors.js";
import { CLUE_SPOTS } from "./clues.js";
import { arcs } from "./route.js";
import { createCalm } from "./calm.js";
import { placeChips, placeLabels, stemOf } from "./labels.js";
import { rackLevels, settingsOf, trayLayers } from "./setup.js";
import { BOARD, buildPlant } from "./plant.js";
import * as P from "./places.js";
import { BOARD_X, BOARD_Z, CUSTOMER_SPOT, STORE_SPOTS } from "./places.js";

/**
 * Starts the best renderer that works: WebGPU, then WebGL, then the processor.
 * A canvas keeps the first kind of drawing it was used for, so each attempt gets a fresh one.
 */
async function startRenderer(canvas, scenery, onLost, from = 0) {
  const allowSoftware = location.hash === "#fps-software";
  for (const forceWebGL of [false, true].slice(from)) {
    const fresh = canvas.cloneNode();
    canvas.replaceWith(fresh);
    canvas = fresh;
    try {
      const lost = () => onLost(renderer, forceWebGL ? 2 : 1);
      const renderer = await createGpuRenderer(canvas, scenery, lost, { forceWebGL, allowSoftware });
      return { canvas, renderer };
    } catch (error) {
      console.info("Graphics: trying the next way to draw.", error.message);
    }
  }
  const fresh = canvas.cloneNode();
  canvas.replaceWith(fresh);
  return { canvas: fresh, renderer: { name: "Processor", ...createRenderer(fresh, scenery) } };
}

/** The camera while setting up: far enough for the roads of the suppliers in front of the plant. */
const SETUP_VIEW = [
  { zoom: 0.92, right: 0, up: -0.06 },
  { zoom: 0.82, right: 0.06, up: -0.07 }, // two medicines: five suppliers
];

/** What a worker does, by share of its time: how high the hop, the angles of both arms, a turn of the body. */
const UP = -2.9;
/** Half a turn away from the machine, towards the player, and back at the end. */
const face = (t) => Math.PI * Math.min(1, 7 * t, 7 * (1 - t));
const GESTURES = {
  wave: {
    lasts: 1500,
    at: (t) => ({ turn: face(t), arms: [null, UP], open: 0.35 + 0.35 * Math.sin(t * 7 * Math.PI) }),
  },
  hello: {
    lasts: 1200,
    at: (t) => ({
      turn: face(t),
      hop: 0.25 * Math.sin(Math.PI * Math.min(1, t * 3)),
      arms: [null, UP],
      open: 0.35 + 0.35 * Math.sin(t * 6 * Math.PI),
    }),
  },
  glad: {
    lasts: 1300,
    at: (t) => ({
      turn: face(t),
      hop: 0.38 * Math.abs(Math.sin(2 * Math.PI * t)),
      arms: [UP, UP],
      open: 0.55,
    }),
  },
  cheer: {
    lasts: 2800,
    at: (t) => ({
      turn: face(t),
      hop: 0.45 * Math.abs(Math.sin(5 * Math.PI * t)),
      arms: [UP, UP],
      open: 0.5 + 0.25 * Math.sin(t * 30),
    }),
  },
  doubt: { lasts: 1200, at: (t) => ({ turn: 0.7 * Math.sin(4 * Math.PI * t) * (1 - t) }) },
};

/**
 * `onPick` is told what was clicked. While the plant is being set up, `onSet` is told which setting was dragged
 * by one step up or down, and `onPlace` that the labels have moved. With `blind` no label tells how much there is:
 * the player has to look, or to count. The order boards are away too, they would stand in the light.
 */
export async function createFloorView(firstCanvas, onPick, { onSet, onPlace, blind = false } = {}) {
  let now;
  let tagsVisible = true;
  let hidden = false;
  let settleTimer;
  let press = null;
  let pickables = [];
  let hovered = null; // what the mouse is over: a pick number or the thing itself
  let movedAt = -Infinity; // when the plant's clock last went on, in real time
  let ready = false;
  let drawnAt = -Infinity; // the last picture, in real time
  let timeline;
  let config = null; // of the run that is shown
  const stage = firstCanvas.parentElement;
  const tagLayer = stage.querySelector(".tags");
  const models = buildPlant();
  let { canvas, renderer } = await startRenderer(firstCanvas, models.main, replaceRenderer);
  const countFrame = createCounter(stage);
  const calmly = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** The graphics card was taken away: carry on with the next way to draw. */
  async function replaceRenderer(lost, from) {
    if (lost !== renderer) {
      return;
    }
    ready = false;
    ({ canvas, renderer } = await startRenderer(canvas, models.main, replaceRenderer, from));
    listen();
    if (config?.site) {
      renderer.setScenery(models.site.scenery(), SITE_FIT);
    }
    redraw();
  }
  const chips = BOARD_NAMES.map((name, board) => {
    const chip = document.createElement("button");
    chip.className = "boardchip";
    chip.innerHTML = "<b></b><span></span>";
    chip.firstChild.textContent = name;
    chip.hidden = blind;
    chip.onclick = () => onPick({ board });
    tagLayer.append(chip);
    return chip;
  });
  // With a dock, three more: the dock, the gate and the yard.
  const dockChips = Object.entries(LABEL_SPOTS).map(([key, spot]) => {
    const chip = document.createElement("button");
    chip.className = "boardchip";
    chip.innerHTML = "<b></b><span></span>";
    chip.hidden = true;
    chip.onclick = () => onPick(20);
    tagLayer.append(chip);
    return { key, spot, chip };
  });
  function updateDock(run, time) {
    const texts = run.config.site && dockTexts(run, time, motionAt(run.des, time, run.config).dock);
    for (const { key, chip } of dockChips) {
      const label = texts?.[key];
      chip.hidden = !label;
      if (label) {
        chip.className = "boardchip " + label.tone;
        [label.title, label.text].forEach((text, k) => {
          if (chip.children[k].textContent !== text) {
            chip.children[k].textContent = text;
          }
        });
      }
    }
  }
  // ---- Setting up: the settings of the draft stand on the floor, in place of the order boards ----
  let plan = null; // the planning data that is shown, or null
  let settings = []; // see settingsOf()
  let marked = null; // the key of the setting that is open
  const settingChips = new Map();
  const hops = new Map(); // per key: since when it hops, because it has changed
  let hopping = 0;
  const HOP = 420;
  let oddities = []; // what people have left on the floor: [{ clue, day }], see clues.js
  let pins = null; // the dominoes that lie: [{ chip, place }]
  let life = null; // what goes on besides the run, only in an investigation: see src/enquete/life.js
  let followed = null; // who the camera follows
  const lifeChips = new Map(); // names over people, beeps over stores, the paper at the gate
  let covers = false; // whether the pins take the place of the other labels
  let route = null; // { dots, tone, since }: a way through the plant, from place to place
  let growing = 0;
  const GROW = 1100;
  /**
   * Shows short texts at places in the plant, each { place, text, tone }; null takes them away. With `beside` the
   * other labels stay. `way` is { places, tone }: arrows go from each of the places to the next.
   */
  function pin(list, { beside = false, way = null } = {}) {
    const began = !pins !== !list;
    covers = !!list && !beside;
    const key = JSON.stringify(way);
    if (route?.key !== key) {
      route = way && { key, tone: way.tone, dots: arcs(way.places.map(pinSpot)), since: performance.now() };
      cancelAnimationFrame(growing);
      growing = 0;
      if (ready && !hidden) {
        drawMoving();
        grow();
      }
    }
    const old = pins ?? [];
    pins =
      list?.map(({ place, text, tone }, k) => {
        const chip = old[k]?.chip ?? document.createElement("div");
        chip.className = "boardchip pin " + tone;
        chip.textContent = text;
        if (!chip.isConnected) {
          tagLayer.append(chip);
        }
        return { chip, place };
      }) ?? null;
    old.slice(list?.length ?? 0).forEach(({ chip }) => chip.remove());
    tagLayer.classList.toggle("pinned", covers);
    if (!ready || hidden) {
      return;
    }
    if (began && !blind) {
      stopLooking();
      glide(goHome);
    }
    placeTags();
  }
  function grow() {
    growing =
      route && !calmly() && performance.now() - route.since < GROW
        ? requestAnimationFrame(() => {
            drawMoving();
            grow();
          })
        : 0;
  }
  function placeRoute(place) {
    if (!route) {
      return;
    }
    const share = calmly() ? 1 : Math.min(1, (performance.now() - route.since) / GROW);
    const { dot, tip } = models.route(route.tone);
    for (const { x, y, z, turn } of route.dots.slice(0, Math.ceil(share * route.dots.length))) {
      place(turn ? tip : dot, x, y, z, 0, 1, turn);
    }
  }
  /** Where a domino lies: on its line, at its store, or with the customers. */
  /** Small labels that move with what they belong to. They are redrawn with it, and evade nothing. */
  function placeLife({ people, scans, gate }) {
    const wanted = [
      ...people.map(({ name, x, z }) => ["who:" + name, "person", name, [x, 1.32, z]]),
      ...scans.map((m) => ["scan:" + m, "scan", "Scan", STORE_SPOTS[m]]),
      ...(gate ? [["gate", "gate", gate.text, gate.spot]] : []),
    ];
    for (const [key, chip] of lifeChips) {
      if (!wanted.some(([one]) => one === key)) {
        chip.remove();
        lifeChips.delete(key);
      }
    }
    for (const [key, kind, text, spot] of wanted) {
      if (!lifeChips.has(key)) {
        const chip = document.createElement("div");
        chip.className = "lifechip " + kind;
        tagLayer.append(chip);
        lifeChips.set(key, chip);
      }
      const chip = lifeChips.get(key);
      if (chip.textContent !== text) {
        chip.textContent = text;
      }
      const [x, y] = renderer.project(...spot);
      const half = kind === "gate" ? chip.offsetWidth / 2 + 4 : 0; // the paper has to be readable
      chip.style.left = Math.max(half, Math.min(stage.clientWidth - half, x)) + "px";
      chip.style.top = Math.max(kind === "gate" ? 60 : 0, y) + "px";
    }
  }
  /** Keeps somebody in the middle of the picture. */
  function keepUp(people) {
    const one = people.find(({ name }) => name === followed);
    if (one) {
      const [x, y] = renderer.project(one.x, 1, one.z);
      const [dx, dy] = [stage.clientWidth * 0.5 - x, stage.clientHeight * 0.5 - y];
      if (Math.hypot(dx, dy) > 3) {
        const share = calmly() || Math.hypot(dx, dy) < 6 ? 1 : 0.18;
        renderer.drag(dx * share, dy * share, true);
        redraw();
      }
    }
  }
  function pinSpot({ line, store, clue, customer }) {
    if (clue) {
      return CLUE_SPOTS[clue];
    }
    if (customer) {
      return CUSTOMER_SPOT;
    }
    if (blind && store != null) {
      return STORE_SPOTS[store];
    }
    const key = line != null ? "" : store != null ? "store:" + (store % 6) : "";
    return (
      anchors[line] ??
      settingsOf(config, models).find((one) => one.key === key)?.chip ?? [BOARD_X[4], 0, BOARD_Z + 0.35]
    );
  }
  function setUp(draft, key) {
    const isOther = draft?.scene !== plan?.scene; // begun, ended, or another plant
    const before = new Map(settings.map((one) => [one.key, one.value]));
    plan = draft;
    marked = key;
    settings = plan ? settingsOf(plan, models) : [];
    const clock = performance.now();
    settings.forEach(({ key, name, value }) => {
      if (!settingChips.has(key)) {
        const chip = document.createElement("button");
        chip.className = "boardchip setting";
        chip.innerHTML = "<span></span>";
        holdChip(chip, key);
        tagLayer.append(chip);
        settingChips.set(key, chip);
        resized.observe(chip);
      }
      const chip = settingChips.get(key);
      chip.firstChild.textContent = value;
      chip.title = name;
      chip.setAttribute("aria-label", name + " · " + value);
      chip.classList.toggle("open", key === marked);
      if (before.has(key) && before.get(key) !== value && !calmly()) {
        hops.set(key, clock);
      }
    });
    for (const [key, chip] of settingChips) {
      chip.hidden = !settings.some((one) => one.key === key);
    }
    tagLayer.classList.toggle("setup", !!plan);
    if (!ready || hidden) {
      return;
    }
    if (isOther) {
      stopLooking();
      glide(goHome);
    }
    placeTags();
    drawMoving();
    hop();
  }
  /** Tells how many steps a setting in the hand has moved: one per 24 pixels. */
  function pull(hold, event) {
    const steps = Math.trunc(((hold.held.far ? 1 : -1) * (event.clientY - hold.y)) / 24);
    hold.moved ||= Math.abs(hold.x - event.clientX) + Math.abs(hold.y - event.clientY) > 5;
    while (hold.steps !== steps) {
      const way = Math.sign(steps - hold.steps);
      hold.steps += way;
      onSet?.(hold.held.key, way);
    }
  }
  /** The label of a setting can be dragged like the thing itself; a click opens its card. */
  function holdChip(chip, key) {
    let hold = null;
    let dragged = false;
    chip.onpointerdown = (event) => {
      dragged = false;
      hold = { held: settings.find((one) => one.key === key), x: event.clientX, y: event.clientY, steps: 0 };
      chip.setPointerCapture(event.pointerId);
    };
    chip.onpointermove = (event) => {
      if (hold) {
        pull(hold, event);
        dragged ||= hold.moved;
      }
    };
    chip.onpointerup = chip.onpointercancel = () => (hold = null);
    chip.onclick = () => dragged || onPick({ setting: key });
  }
  /** The camera at its usual place, which is further away while setting up. */
  function goHome() {
    renderer.home();
    if (pins && !blind) {
      renderer.zoom(0.84);
      renderer.drag(0.13 * stage.clientWidth, 0, true); // the list lies on the left
    } else if (plan) {
      const { zoom, right, up } = SETUP_VIEW[plan.mats.length > 6 ? 1 : 0];
      renderer.zoom(zoom);
      renderer.drag(right * stage.clientWidth, up * stage.clientHeight, true);
    }
  }
  function hop() {
    hopping ||=
      hops.size &&
      requestAnimationFrame(() => {
        hopping = 0;
        drawMoving();
        hop();
      });
  }
  function placeSettings(place) {
    const clock = performance.now();
    for (const { key, name, value, items, chip } of settings) {
      const share = hops.has(key) ? (clock - hops.get(key)) / HOP : 1;
      if (share >= 1) {
        hops.delete(key);
      }
      const up = 0.3 * Math.sin(Math.PI * Math.min(1, share)) + (hovered?.setting === key ? 0.05 : 0);
      const pick = { setting: key, name: name + " · " + value };
      const number = 99 + pickables.push(pick);
      for (const [model, x, y, z, stretch, turn] of items) {
        place(model, x, model === models.setup.road ? y : y + up, z, number, stretch, turn);
      }
      if (key === marked && chip[1] === 0) {
        const [x, , z] = chip;
        place(models.setup.mark, x, 0.03, key.startsWith("van") ? z - 0.75 : z - 0.3, number);
      }
    }
  }
  let boards = [];
  let boardsOf = null; // the run they belong to
  let lastTime = 0;
  const shown = new Map(); // per card: where it is drawn, and since when it hops
  let settling = 0;
  /** Cards slide to their place, and hop when their order changes. This runs on real time. */
  function placeCards(place) {
    const clock = performance.now();
    let moving = false;
    boards.forEach(({ cards }, board) => {
      place(models.board, BOARD_X[board], 0.02, BOARD_Z, { board });
      cards.forEach((card, k) => {
        const target = BOARD_X[board] + (k - 2) * 0.32;
        const spot = shown.get(board + card.key);
        const passed = Math.min(100, clock - spot.drawn);
        spot.x = spot.x == null ? target : target + (spot.x - target) * Math.exp(-passed / 90);
        spot.drawn = clock;
        if (Math.abs(spot.x - target) < 0.004) {
          spot.x = target;
        }
        const share = Math.min(1, (clock - spot.hop) / 700);
        moving ||= share < 1 || spot.x !== target;
        const pick = card.no ? { order: card.no } : { board, card: card.key };
        const under = hovered && (card.no ? hovered.order === card.no : hovered.card === card.key);
        const y = 0.02 + BOARD.y + 0.45 * Math.sin(Math.PI * share) + (under ? 0.05 : 0);
        place(models.cards[card.tone], spot.x, y, BOARD_Z + 0.02, pick, 1, [0, BOARD.tilt, 0]);
      });
    });
    if (moving && !settling) {
      const again = () => {
        settling = 0;
        if (performance.now() - clock > 12) {
          drawMoving();
        } else {
          settling = requestAnimationFrame(again);
        }
      };
      settling = requestAnimationFrame(again);
    }
  }
  function updateBoards(run, manual, time) {
    // A decision or time passing makes cards hop; jumping to another moment does not.
    const live = run !== boardsOf || (time >= lastTime && time - lastTime < 900);
    const started = boardsOf != null;
    boards = blind ? [] : boardsAt(run, manual, time);
    boardsOf = run;
    lastTime = time;
    const before = new Map(shown);
    shown.clear();
    boards.forEach(({ cards, tone, text }, board) => {
      for (const { key, tone } of cards) {
        const id = board + key;
        const old = before.get(id);
        const changed = started && live && old?.tone !== tone;
        const clock = performance.now();
        shown.set(id, {
          x: live ? old?.x : null,
          drawn: old?.drawn ?? clock,
          tone,
          hop: changed ? clock : (old?.hop ?? -Infinity),
        });
      }
      const chip = chips[board];
      chip.className = "boardchip " + tone;
      if (chip.lastChild.textContent !== text) {
        chip.lastChild.textContent = text;
      }
    });
  }
  const anchors = [
    [-7.4, 2.7, -1.15],
    [P.MACHINES.filler, 2.2, P.LINE],
    [P.MACHINES.packer + 0.3, 1.9, P.LINE],
    [BENCH.x, 1.6, BENCH.z],
  ];
  // Over the empty edge of the floor, right of the bench; with a dock, below the bought goods.
  const besideOf = (line) => (line === 3 ? (config?.site ? [13.6, 0, 3.4] : [11.2, 0.4, 2.2]) : null);
  const labels = anchors.map((_, line) => {
    const label = document.createElement("button");
    label.className = "tag";
    tagLayer.append(label);
    label.onclick = () => pickAnything(line + 1);
    return label;
  });
  let selected = null;
  /** A green outline around the label of one line, or around none. */
  function select(line) {
    selected = line;
    labels.forEach((label, k) => {
      if (k === line) {
        if (!label.style.outline) {
          label.style.outline = "2px solid transparent";
          void label.offsetWidth; // so that the colour fades in from here
        }
        label.style.outlineColor = "#1eb48c";
      } else if (label.style.outline) {
        label.style.outlineColor = "transparent";
        setTimeout(() => {
          if (selected !== k) {
            label.style.outline = ""; // free for the outline of the keyboard focus
          }
        }, 220);
      }
    });
  }
  function pickAnything(hit) {
    if (hit >= 1 && hit <= labels.length) {
      act("hello", [hit - 1]);
      select(hit - 1);
    }
    onPick(hit);
  }
  // ---- The people answer what the player does. This runs on real time and changes nothing in the plant. ----
  const acts = new Map(); // per line: { kind, since }
  let acting = 0;
  function act(kind, lines = [0, 1, 2, 3]) {
    if (calmly()) {
      return;
    }
    const clock = performance.now();
    lines.forEach((line, k) => acts.set(line, { kind, since: clock + 90 * k }));
    const step = () => {
      acting = 0;
      if (performance.now() - drawnAt > 12) {
        drawMoving();
      }
      if (acts.size) {
        acting = requestAnimationFrame(step);
      }
    };
    acting ||= requestAnimationFrame(step);
  }
  /** What one worker does right now, or null. */
  function gestureOf(line) {
    const mine = acts.get(line);
    const share = mine && (performance.now() - mine.since) / GESTURES[mine.kind].lasts;
    if (share > 1) {
      acts.delete(line);
    }
    return mine && share >= 0 && share <= 1 ? GESTURES[mine.kind].at(share) : null;
  }
  /** The whole plant hops or sinks a little; its shadow stays on the ground. */
  function moveStage(frames, duration) {
    if (!calmly() && !hidden) {
      [canvas, tagLayer].forEach((layer) => layer.animate(frames, { duration, easing: "ease-out" }));
    }
  }
  const nudged = []; // per line: when its label last moved for a new state
  /** A label shakes when its line stops, and hops when it runs again. */
  function nudge(label, line, isBad) {
    const clock = performance.now();
    if (calmly() || clock - (nudged[line] ?? -Infinity) < 1500) {
      return;
    }
    nudged[line] = clock;
    label.animate(
      isBad
        ? { translate: ["0", "-5px", "5px", "-3px", "2px", "0"] }
        : { scale: [1, 1.09, 0.98, 1], translate: ["0", "0 -5px", "0", "0"] },
      { duration: 380, easing: "ease-out" },
    );
  }
  const WASH_TEXT = "#2a78b0"; // the blue of the lamp, dark enough to read
  const css = (color) => "#" + color.toString(16).padStart(6, "0");
  const toneOf = (state) =>
    state === "Running"
      ? "ok"
      : ["Blocked", "Repair", "No technician"].includes(state)
        ? "bad"
        : state === "Starved" || ["Setup", "Indexing", "No crew", "No cleaner", "No power"].includes(state)
          ? "warn"
          : state === "Cleaning" || state === "Service"
            ? "clean"
            : "off";
  /** The lamp of a line: dark also without power. */
  const lampOf = (state) => (state === "No power" ? "off" : toneOf(state));
  const calm = createCalm();
  let shownStates = []; // per line, for labels and lamps
  let calmTimer;
  function update(run, state, manual) {
    let playing;
    ({ playing, states: shownStates } = calm(run.des, state, performance.now()));
    clearTimeout(calmTimer);
    if (playing) {
      // If time stops without a word, show the exact states soon after.
      calmTimer = setTimeout(() => update(run, state, manual), 900);
    }
    watchReleases(now, state, playing);
    if (now && state.t > now.t) {
      movedAt = performance.now();
    }
    now = state;
    updateBoards(run, manual, state.t);
    updateDock(run, state.t);
    timeline = run.des;
    const other = !!config?.site !== !!run.config.site;
    config = run.config;
    if (other) {
      renderer.setScenery(
        config.site ? models.site.scenery() : models.main,
        config.site ? SITE_FIT : PLANT_FIT,
      );
      goHome();
      stopGlide();
    }
    labels.forEach((label, line) => {
      const station = state.stations[line];
      label.hidden = !station;
      if (!station) {
        return;
      }
      const word = shownStates[line];
      const tone = toneOf(word);
      const mixed = run.config.mats.length > 6;
      const stores = madeOn(line, run.config.mats.length);
      const made = station.job && run.orders[station.job - 1].m;
      const store = stores.includes(made) ? made : stores[0]; // of the medicine now on the line
      if (!label.firstChild) {
        label.innerHTML =
          '<div class="tagtop"><i class="dot"></i>' +
          LINE_NAMES[line] +
          " <strong></strong></div>" +
          (blind
            ? '<small class="counter"></small>'
            : '<small></small><div class="mini"><i></i><i></i></div>') +
          "<span></span>";
        label.style.transition = "border-color .2s, outline-color .2s";
        label.querySelector(".dot").style.transition = "color .2s";
        label.querySelector("strong").style.transition = "color .2s";
      }
      const inTest = state.quarantine?.[store] ?? 0;
      const limit = timeline.limit[store];
      const places = timeline.limitAt(store, state.t); // with the rented ones
      const fill = Math.min(100, (100 * (state.stock[store] + inTest)) / places);
      if (playing && label.classList.contains("jam") !== (tone === "bad")) {
        nudge(label, line, tone === "bad");
      }
      label.classList.toggle("jam", tone === "bad");
      label.querySelector(".dot").className = "dot " + tone;
      label.querySelector("strong").className = tone;
      label.querySelector("strong").textContent = word;
      label.querySelector(".dot").style.color = tone === "clean" ? css(WASH_BLUE) : "";
      label.querySelector("strong").style.color = tone === "clean" ? WASH_TEXT : "";
      if (!blind) {
        label.querySelector("small").textContent =
          (mixed ? MATERIALS[store].medicine + " · " : "") +
          formatNumber(state.stock[store]) +
          " / " +
          formatNumber(limit) +
          (places > limit ? " + " + formatNumber(places - limit) : "") +
          [" g", " vials", " packs", " packs"][line] +
          (inTest ? " + " + formatNumber(inTest) + " not free" : "");
        const [bar, rest] = label.querySelectorAll(".mini i");
        const free = inTest ? (100 * state.stock[store]) / places : fill;
        bar.parentElement.style.display = inTest ? "flex" : "";
        bar.style.width = free + "%";
        rest.style.width = fill - free + "%";
        rest.style.display = inTest ? "" : "none";
        if (inTest) {
          const [usable, waiting] = store === 2 ? [BULK, BULK_WAITS] : [VITAMIN, VITAMIN_WAITS];
          bar.style.background = css(usable);
          rest.style.background = css(waiting);
          bar.style.borderRadius = rest.style.borderRadius = "0";
        } else {
          bar.style.borderRadius = "";
          bar.style.background = fill >= 99.999 ? "#de6a4e" : fill >= 85 ? "#e7a43d" : "#2eaf90";
        }
      }
      label.title =
        LINE_NAMES[line] +
        " · " +
        station.state +
        (station.job && !blind ? " · Order " + run.orderNo(station.job) : "") +
        ". Inspect this line.";
    });
    if (ready && !hidden) {
      if (other) {
        redraw(false); // the scenery is drawn first
        return;
      }
      drawMoving();
      lookSoon();
    }
  }
  const bars = [...stage.querySelectorAll("#camera, #notice, .floorbar")]; // buttons over the lower edge
  const edgesOf = ({ offsetLeft: left, offsetTop: top, offsetWidth, offsetHeight }) => {
    return { left, top, right: left + offsetWidth, bottom: top + offsetHeight };
  };
  const offsets = []; // per line: from its point on the machine to the middle of its label
  let tagFrame = 0;
  let tagClock = 0;
  /** Labels follow the camera at once; a change of side takes about 150 ms. */
  function placeTags() {
    cancelAnimationFrame(tagFrame);
    tagFrame = 0;
    const [width, height] = [stage.clientWidth, stage.clientHeight];
    const clock = performance.now();
    const share = calmly() ? 1 : 1 - Math.exp(-Math.min(100, clock - tagClock) / 50);
    tagClock = clock;
    const lines = labels.flatMap((label, line) => (label.hidden || plan || covers ? [] : [line]));
    const points = lines.map((line) => {
      const [x, y] = renderer.project(...anchors[line]);
      const spot = besideOf(line);
      const beside = spot && renderer.project(...spot);
      return { x, y, width: labels[line].offsetWidth, height: labels[line].offsetHeight, beside };
    });
    const taken = bars.map(edgesOf);
    const boardPoints = (plan || pins || blind ? [] : chips).map((chip, board) => {
      const [x, y] = renderer.project(BOARD_X[board], 0, BOARD_Z + 0.35);
      return { chip, x, y, width: chip.offsetWidth, height: chip.offsetHeight };
    });
    placeLabels(points, { width, height, bar: taken[0]?.top ?? height }).forEach((spot, k) => {
      const line = lines[k];
      const label = labels[line];
      const { x, y } = points[k];
      const goal = [spot.left - x, spot.top - y];
      const isSeen = tagsVisible && x > 0 && x < width && y > 0 && y < height;
      if (isSeen) {
        taken.push({
          left: spot.left - spot.width / 2,
          right: spot.left + spot.width / 2,
          top: spot.top - spot.height / 2,
          bottom: spot.top + spot.height / 2,
        });
      }
      const at = (offsets[line] ??= [...goal]);
      goal.forEach((value, axis) => {
        at[axis] += (value - at[axis]) * share;
        if (Math.abs(value - at[axis]) < 0.5) {
          at[axis] = value;
        } else {
          tagFrame ||= requestAnimationFrame(placeTags);
        }
      });
      spot.left = x + at[0];
      spot.top = Math.round(y + at[1]);
      label.style.left = spot.left + "px";
      label.style.top = spot.top + "px";
      const stem = label.lastElementChild;
      if (stem) {
        const line = stemOf(spot, x, y);
        Object.assign(stem.style, {
          display: line.length ? "" : "none",
          left: spot.width / 2 - 1.75 + line.x + "px",
          top: spot.height / 2 - 1 + line.y + "px",
          height: line.length + "px",
          transformOrigin: "50% 0",
          transform: `rotate(${line.turn}rad)`,
        });
      }
      label.style.visibility = isSeen ? "visible" : "hidden";
    });
    const seenChips = boardPoints.filter(({ chip, x, y, width: size }) => {
      const isSeen = tagsVisible && x > 0 && x < width && y > 0 && y < height;
      chip.style.visibility = isSeen ? "visible" : "hidden";
      return isSeen && size;
    });
    for (const { key, chip } of (pins ? [] : settings).map(({ key }) => ({
      key,
      chip: settingChips.get(key),
    }))) {
      const [x, y] = renderer.project(...settings.find((one) => one.key === key).chip);
      const isSeen = tagsVisible && x > 0 && x < width && y > 0 && y < height;
      chip.style.visibility = isSeen ? "visible" : "hidden";
      if (isSeen) {
        const half = chip.offsetWidth / 2 + 3;
        const inside = Math.max(half, Math.min(width - half, x));
        seenChips.push({ chip, x: inside, y, width: chip.offsetWidth, height: chip.offsetHeight });
      }
    }
    for (const { chip, place } of pins ?? []) {
      const [x, y] = renderer.project(...pinSpot(place));
      const half = chip.offsetWidth / 2 + 3;
      const inside = Math.max(half, Math.min(width - half, x));
      seenChips.push({ chip, x: inside, y: y - 17, width: chip.offsetWidth, height: chip.offsetHeight });
    }
    for (const { chip, spot } of dockChips) {
      const [x, y] = renderer.project(...spot);
      const isSeen =
        !plan && !pins && !chip.hidden && tagsVisible && x > 0 && x < width && y > 0 && y < height;
      chip.style.visibility = isSeen ? "visible" : "hidden";
      if (isSeen && chip.offsetWidth) {
        const half = chip.offsetWidth / 2 + 3;
        const inside = Math.max(half, Math.min(width - half, x));
        const [wide, high] = [chip.offsetWidth, chip.offsetHeight];
        seenChips.push({ chip, x: inside, y: y - 17, width: wide, height: high, onlyNear: true });
      }
    }
    const under = seenChips.map((spot) => ({ ...spot, y: spot.y + 17 }));
    placeChips(under, taken, height).forEach((top, k) => {
      const { chip, x } = under[k];
      chip.style.left = Math.round(x) + "px";
      chip.style.top = Math.round(top) + "px";
      // Far from the dock its labels would only be in the way. The state text says it too.
      if (under[k].onlyNear && Math.abs(top - under[k].y) > 60) {
        chip.style.visibility = "hidden";
      }
    });
    onPlace?.();
  }
  // A longer word or number makes a label wider: it must still fit beside its neighbours and the edge.
  const resized = new ResizeObserver(() => {
    if (ready && !hidden && canvas.clientWidth) {
      placeTags();
    }
  });
  [...labels, ...chips, ...dockChips.map(({ chip }) => chip)].forEach((label) => resized.observe(label));
  function draw(quick = false) {
    if (hidden || !canvas.clientWidth) {
      return;
    }
    renderer.render(quick);
    ready = true;
    placeTags();
    drawMoving();
  }
  /** Bulk that has just been released keeps its paler colour for a moment and fades out of it. */
  const released = new Map(); // per material: { qty, since }
  const FADE = 500;
  function watchReleases(before, state, playing) {
    if (!playing) {
      released.clear(); // a pause or a jump shows what is
      return;
    }
    state.quarantine?.forEach((qty, m) => {
      const freed = Math.min(before.quarantine[m] - qty, state.stock[m] - before.stock[m]);
      if (freed > 1e-6) {
        const clock = performance.now();
        released.set(m, { qty: freed + fading(m, clock), since: clock });
      }
    });
  }
  function fading(m, clock) {
    const { qty, since } = released.get(m) ?? { qty: 0, since: 0 };
    return qty * Math.max(0, 1 - (clock - since) / FADE);
  }
  /** What a tank shows as not free. */
  const waitsNow = (m) => (now.quarantine?.[m] ?? 0) + Math.min(now.stock[m], fading(m, performance.now()));
  const isVitamin = (unit) => MATERIALS[unit.j.m].medicine === "Vitamin";
  /** A filled vial at a place on the line. Too much in it shows, if you look closely. */
  const filledVial = (unit, x) => {
    const dose = config.hidden?.doses?.find(({ m }) => m === 2);
    const isFull = dose && now.t >= dose.from && dose.line === 1;
    const looks = isVitamin(unit) ? models.vitaminVial : isFull ? models.fullVial() : models.vial;
    return looks[x < P.MACHINES.capper ? 0 : 1];
  };
  /** What nobody may use: goods in their test in the yellow bays, and rejected vials in the red cage. */
  function placeHeld(place, { t, stock }, mixed) {
    const plate = (status, x, y, pick) => place(models.statusCards[status], x, y, P.RACK_Z + 0.78, pick);
    const inTest = stock.map((_, m) => inTestAt(timeline, config, m, t));
    let level = 0;
    for (const m of [3, 4, 5, 9, 10].filter((one) => inTest[one])) {
      const { loads, size } = floorLoads(m, mixed);
      const [first, up] = [P.goodsSpot(m, 0), level * P.LEVEL];
      const count = Math.min(loads, P.GOODS[m].wide * P.GOODS[m].deep, Math.ceil(inTest[m] / size - 1e-8));
      if (m === 4) {
        place(models.palletObj, P.RACK.arrived, P.RACK_FLOOR + up, P.RACK_Z, storePick(m));
      }
      for (let k = 0; k < count; k++) {
        const { x, y, z } = P.goodsSpot(m, k);
        place(
          models.site.load(m),
          P.RACK.arrived + x - P.GOODS[m].x,
          y - first.y + P.GOODS[m].y + up,
          z,
          storePick(m),
          1,
          [P.GOODS[m].turn, 0, 0],
        );
      }
      plate("test", P.RACK.arrived + 0.45, 0.55 + up, storePick(m));
      level += 1;
    }
    /** Trays or cartons on a pallet, eight on each level. */
    const pile = (model, x, from, count, y, pick) => {
      for (let k = from; k < Math.min(16, from + count); k++) {
        place(
          model,
          x + (k % 2 ? 0.337 : -0.337) * (x === P.RACK.rejected ? 0.72 : 1),
          y + P.LEVEL * Math.floor(k / 8) + 0.535 * Math.floor((k % 8) / 4),
          P.RACK_Z + (k % 4 > 1 ? 0.3 : -0.3),
          pick,
        );
      }
    };
    let packs = 0;
    for (const [m, model] of [
      [0, models.cases],
      [6, models.vitaminCases],
      [1, models.vialTray],
      [7, models.vitaminTray],
    ]) {
      const count = inTest[m] ? Math.ceil((24 * inTest[m]) / timeline.limit[m]) : 0;
      pile(model, P.RACK.waiting, packs, count, P.ON_PALLET, storePick(m));
      if (count) {
        plate(
          "test",
          P.RACK.waiting + 0.45,
          0.55 + P.LEVEL * Math.min(1, Math.floor(packs / 8)),
          storePick(m),
        );
      }
      packs += count;
    }
    let trays = 0;
    for (const [m, model] of [
      [1, models.vialTray],
      [7, models.vitaminTray],
    ]) {
      // A tray stands for 20 rejected vials, as many as one case of the buffer.
      const count = m < stock.length ? Math.ceil(rejectedAt(timeline, m, t) / 20) : 0;
      pile(model, P.RACK.rejected, trays, Math.min(8 - trays, count), 0.23, storePick(m));
      trays = Math.min(8, trays + count);
    }
    if (trays) {
      plate("rejected", P.RACK.rejected - 0.2, 0.75, 11);
    }
  }
  const packOf = (m) => (m === 0 ? models.pack : models.vitaminPack);
  function drawMoving() {
    if (!now || hidden) {
      return;
    }
    drawnAt = performance.now();
    pickables = [];
    const plant = now;
    const items = [];
    const stations = plant.stations;
    const motion = motionAt(timeline, plant.t, config);
    // What can be clicked and stands still comes first, so that it keeps its number.
    const picks = new Map();
    for (const { no, sales } of motion.dock?.pallets ?? []) {
      picks.set(no, 99 + pickables.push({ board: 4, pallet: no, sales }));
    }
    for (const { no } of motion.dock?.trucks ?? []) {
      picks.set(no, 99 + pickables.push({ board: 4, truck: no }));
    }
    const dockScene = { motion, states: shownStates, config, picks, time: plant.t };
    /** Shares of a store that are free and that are filled at all; the rest is in test or on hold. */
    const levels = (m) => {
      const waits = waitsNow(m);
      const all = plant.stock[m] + (plant.quarantine?.[m] ?? 0);
      return [all - waits, all].map((qty) => Math.max(0, qty / timeline.limit[m]));
    };
    /** Something that fills from the bottom: the free part, and on top of it the paler rest. */
    const placeFill = (free, waiting, [from, to], x, y, z, pick, height) => {
      if (from > 0) {
        place(free, x, y, z, pick, height * from);
      }
      if (to > from) {
        place(waiting, x, y + height * from, z, pick, height * (to - from));
      }
    };
    const place = (model, x, y, z, pick, stretch = 1, turn = null) =>
      items.push([model, x, y, z, typeof pick == "number" ? pick : 99 + pickables.push(pick), stretch, turn]);
    for (const { p: unit, pos } of plant.conveyors[1]) {
      const x = P.VIALS_FROM + (P.VIALS_TO - P.VIALS_FROM) * pos;
      place(filledVial(unit, x), x, P.VIAL_Y, P.LINE, unit);
    }
    for (const { p: unit, pos } of plant.conveyors[0]) {
      const { x, y, z } =
        unit.line === 3
          ? benchPack(unit, pos, plant.t)
          : { ...BELT_END, x: BELT_START + (BELT_END.x - BELT_START) * pos };
      place(isVitamin(unit) ? models.vitaminPack : models.pack, x, y, z, unit);
    }
    if (stations[1].part && MATERIALS[stations[1].part.j.m].level === 1) {
      const unit = stations[1].part;
      const progress = stations[1].state === "Running" ? stations[1].progress : 1;
      const x = P.FILL_FROM + (P.FILL_TO - P.FILL_FROM) * progress;
      place(progress < 0.4 ? models.empty : filledVial(unit, x), x, P.VIAL_Y, P.LINE, unit);
    }
    if (stations[2].part && MATERIALS[stations[2].part.j.m].finished) {
      const unit = stations[2].part;
      place(isVitamin(unit) ? models.vitaminPack : models.pack, P.MACHINES.packer + 0.12, 0.8, P.LINE, unit);
    }
    if (stations[3]) {
      place(models.bench, BENCH.x, 0.02, BENCH.z, 4);
      const unit = stations[3].part;
      if (unit) {
        // The carton is folded up first; meanwhile the last pack goes over to the belt.
        const built = stations[3].state === "Running" ? Math.min(1, 0.06 + 3 * stations[3].progress) : 1;
        place(packOf(unit.j.m), BENCH.x + 0.05, BENCH.y, BENCH.z, unit, built);
      }
    }
    const { robot, lift } = motion;
    place(models.upperArm, ROBOT.x, ROBOT.y, ROBOT.z, 3, 1, [robot.turn, 0, robot.upper]);
    place(models.foreArm, robot.elbow.x, robot.elbow.y, robot.elbow.z, 3, 1, [robot.turn, 0, robot.fore]);
    place(models.grip, robot.wrist.x, robot.wrist.y, robot.wrist.z, 3);
    if (robot.holding) {
      const { x, y, z, m } = robot.holding;
      place(packOf(m), x, y, z, storePick(m));
    }
    for (const { m, slot: at } of motion.outfeed) {
      const { x, y, z } = slot(at);
      place(packOf(m), OUTFEED.x + x, OUTFEED.y + y, OUTFEED.z + z, storePick(m));
    }
    if (motion.dock) {
      motion.dock.lifts.forEach((one) => drawLift(place, models, one, config, packOf));
    } else {
      place(models.lift, lift.x, 0.027, lift.z, 20, 1, [lift.turn, 0, 0]);
      place(models.forks, lift.x, 0.027 + lift.h, lift.z, 20, 1, [lift.turn, 0, 0]);
      if (lift.load) {
        const at = loadSpot(lift);
        if (lift.load.kind === "pack") {
          place(models.palletObj, at.x, at.y, at.z, 20, 1, [lift.turn, 0, 0]);
          const cos = Math.cos(lift.turn);
          const sin = Math.sin(lift.turn);
          for (let k = 0; k < Math.min(16, lift.load.q); k++) {
            const { x, y, z } = slot(k);
            place(
              packOf(lift.load.packs[k]),
              at.x + x * cos + z * sin,
              at.y + 0.19 + y,
              at.z - x * sin + z * cos,
              20,
              1,
              [lift.turn, 0, 0],
            );
          }
        } else {
          place(models.site.load(4), at.x, at.y, at.z, 20, 1, [lift.turn, 0, 0]);
        }
      }
    }
    for (const { clue, day } of oddities) {
      const days = plant.t / 86400 - day;
      if (days >= 0) {
        for (const [model, x, y, z, stretch, turn] of models.clues()[clue](days)) {
          place(model, x, y, z, { clue }, stretch, turn);
        }
      }
    }
    placeRoute(place);
    if (plan) {
      placeSettings(place);
    } else {
      placeCards(place);
    }
    const around = life?.(plant.t);
    around?.people.forEach(({ person, x, z, turn, step, hasBox }) => {
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      place(models.bodies[person], x, 0.02, z, { person }, 1, [turn, 0, 0]);
      for (const side of [-1, 1]) {
        const limb = (model, offset, y, angle) =>
          place(model, x + side * offset * cos, y, z - side * offset * sin, { person }, 1, [turn, angle, 0]);
        limb(models.legs[person], 0.09, 0.39, 0.55 * step * side);
        limb(models.arms[person], 0.23, 0.7, hasBox ? -1.35 : -0.55 * step * side);
      }
      if (hasBox) {
        place(models.box, x + 0.42 * sin, 0.52, z + 0.42 * cos, { person }, 1, [turn, 0, 0]);
      }
    });
    motion.workers.forEach(({ x, z, turn: facing, step, spot, here }, line) => {
      const gesture = gestureOf(line);
      if (!here) {
        return;
      }
      const turn = facing + (gesture?.turn ?? 0);
      const hop = gesture?.hop ?? 0;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      place(models.bodies[line], x, 0.02 + hop, z, line + 1, 1, [turn, 0, 0]);
      for (const side of [-1, 1]) {
        const swing = 0.55 * step * side;
        // One hand on the panel while the line runs, one hand up when it is stuck.
        const raised = side === 1 ? { panel: -1.2, setup: -1.4, blocked: -2.8, starved: -2.8 }[spot] : 0;
        // At the bench the hands pack: two reaches per cycle.
        const reach =
          line === 3 && spot === "panel" ? 0.4 * Math.sin(4 * Math.PI * stations[line].progress) : 0;
        const scrub =
          side === 1 && spot === "setup" && stations[line].state === "Cleaning"
            ? 0.35 * Math.sin(plant.t / 30)
            : 0;
        const working = spot !== "panel" || stations[line].state === "Running";
        const limb = (model, offset, y, angle, open = 0) =>
          place(model, x + side * offset * cos, y + hop, z - side * offset * sin, line + 1, 1, [
            turn,
            angle,
            open,
          ]);
        limb(models.legs[line], 0.09, 0.39, swing);
        const arm = gesture?.arms?.[side === 1 ? 1 : 0];
        limb(
          models.arms[line],
          0.23,
          0.7,
          arm ?? ((working && raised + reach + scrub) || -swing),
          arm ? side * gesture.open : 0,
        );
      }
    });
    shownStates.forEach((state, line) => {
      // Who or what the line waits for is marked where it is missing.
      const { panel, cart } = SPOTS[line];
      if (state === "Cleaning") {
        place(models.washCart, cart.x, 0.03, cart.z, line + 1);
      } else if (state === "No crew") {
        place(models.ring, panel.x, 0.045, panel.z, line + 1);
      } else if (state === "No cleaner") {
        place(models.ring, cart.x, 0.045, cart.z, line + 1);
      }
    });
    /** The window of a vessel and what its plate says; the agitator turns while a batch is made. */
    const showVessel = (spot, [free, waiting], fill, pick, isMade) => {
      const glass = P.windowOf(spot);
      placeFill(free, waiting, fill, spot.x, glass.y, glass.z, pick, glass.high);
      if (fill[1] > 0) {
        const plate = models.statusCards[fill[1] > fill[0] ? "test" : "free"];
        place(plate, spot.x + 0.52, glass.y + 0.7 * glass.high, glass.z - 0.09, pick, 1, [0.4, 0, 0]);
      }
      const spin = stations[0].state === "Running" && isMade ? stations[0].progress : 0;
      place(models.motor, spot.x, spot.high + 1.1, spot.z, 1, 1, [spin * 6.283 * 3, 0, 0]);
    };
    const making = stations[0].part;
    P.TANKS.forEach((spot, tank) => {
      const fill = levels(2).map((level) => Math.max(0, Math.min(1, 2 * level - tank)));
      showVessel(spot, [models.gauge, models.gaugeWait], fill, 12, making && !isVitamin(making));
    });
    const batch = stations[0].part;
    if (batch && ["Running", "Blocked", "Starved"].includes(stations[0].state)) {
      // The medicine moves down the first column during the first half of its batch, then down the second.
      const made = batch.index + (stations[0].state === "Running" ? stations[0].progress : 1) * batch.q;
      const way = Math.min(1.999, (2 * made) / batch.j.q);
      const { x, z } = P.COLUMNS[Math.floor(way)];
      const y = P.COLUMN_TOP - 0.12 - (P.COLUMN_TOP - P.COLUMN_FOOT - 0.24) * (way % 1);
      place(isVitamin(batch) ? models.vitaminBand : models.bulkBand, x, y, z, 1);
    }
    const mixed = plant.stock.length > 6;
    if (mixed) {
      const spot = P.SMALL_TANK;
      const fill = levels(8).map((level) => Math.min(1, level));
      place(models.vitaminBadge, spot.x, 0, spot.z, storePick(8));
      showVessel(
        spot,
        [models.vitaminGauge, models.vitaminGaugeWait],
        fill,
        storePick(8),
        making && isVitamin(making),
      );
    }
    if (motion.dock) {
      drawDock(place, models, dockScene, timeline);
    }
    const movingCount = items.length;
    /** Shares of a store that are taken, as numbered places from `from` on. */
    const built = plan && plan.mats.length === config.mats.length ? plan : config; // the stores as they are set
    const places = (m, qty, room) => {
      const limit = built === config ? timeline.limit[m] : built.limits[m];
      return Array.from({ length: Math.min(room, Math.ceil((room * qty) / limit - 1e-8)) }, (_, k) => k);
    };
    const levelsOf = rackLevels(built);
    const cases = [...levelsOf].flatMap(([m, own]) =>
      places(m, motion.rack[m], 24 * own.length).map((k) => [24 * own[Math.floor(k / 24)] + (k % 24), m]),
    );
    for (const level of [...levelsOf.values()].flat().filter((one) => one > 1)) {
      place(models.rackLevel, 0, P.RACK_FLOOR + P.LEVEL * level, 0, 10);
    }
    /** Trays of a product: [pallet, place on it from below, product]. */
    const traysOf = (m, first, pallets) => {
      const each = 4 * trayLayers(built, m);
      return places(m, plant.stock[m], pallets * each).map((k) => [
        first + Math.floor(k / each),
        k % each,
        m,
      ]);
    };
    const trays = mixed ? [...traysOf(1, 0, 2), ...traysOf(7, 2, 1)] : traysOf(1, 0, 3);
    for (const [k, m] of cases) {
      const level = Math.floor(k / 24);
      const bay = Math.floor((k % 24) / 8);
      const layer = Math.floor((k % 8) / 4);
      place(
        m === 0 ? models.cases : models.vitaminCases,
        BAYS[bay] + (k % 2 ? 0.337 : -0.337),
        P.ON_PALLET + level * P.LEVEL + layer * 0.535,
        P.RACK_Z + (k % 4 > 1 ? 0.3 : -0.3),
        storePick(m),
      );
    }
    for (const [rack, k, m] of trays) {
      const layer = Math.floor(k / 4);
      place(
        m === 1 ? models.vialTray : models.vitaminTray,
        P.VIALS[rack] + (k % 2 ? 0.337 : -0.337),
        P.TRAY.y + layer * P.TRAY.high,
        P.FRONT_Z + (k % 4 > 1 ? 0.3 : -0.3),
        storePick(m),
      );
    }
    if (motion.dock) {
      drawStanding(place, models, dockScene);
    }
    for (const m of [3, 4, 5, 9, 10].filter((one) => one < plant.stock.length)) {
      const { loads, size } = floorLoads(m, mixed);
      const each = config.site ? loadSize(m, config) : size;
      const count = Math.ceil(plant.stock[m] / each - 1e-8) + (m === 4 ? motion.landed : 0);
      for (let k = 0; k < Math.min(loads, count); k++) {
        const { x, y, z } = P.goodsSpot(m, k);
        place(models.site.load(m), x, y, z, storePick(m), 1, [P.GOODS[m].turn, 0, 0]);
      }
    }
    placeHeld(place, plant, mixed);
    const stored = items.splice(movingCount);
    const beaconSpots = [
      [-7.35, 1.5, 0.75],
      [P.MACHINES.filler + 0.82, 2.14, P.LINE - 0.27],
      [P.MACHINES.packer + 0.46, 1.62, P.LINE - 0.35],
      [BENCH.x + 0.52, 1.24, BENCH.z - 0.29],
    ];
    stations.forEach((_, line) =>
      place(
        models.beacons[["ok", "bad", "warn", "off", "clean"].indexOf(lampOf(shownStates[line]))],
        ...beaconSpots[line],
        line + 1,
      ),
    );
    const truck = plant.truck;
    if (truck && !motion.dock) {
      const away = Math.max(0, Math.max(truck.t - 600 - plant.t, plant.t - truck.t - 300) / 300);
      // It brakes softly and pulls away slowly.
      const { x, z } =
        truck.kind === "Inbound" ? { x: P.DOOR_IN, z: P.WALL - 2.55 } : { x: P.DOOR_OUT, z: P.WALL - 2.55 };
      place(models.site.truck(truck.kind), x, 0, z - 14 * away * away, 20, 1, [Math.PI / 2, 0, 0]);
      if (!away) {
        place(models.site.opening, x, 0.04, z, 20, 1, [Math.PI / 2, 0, 0]);
      }
    }
    renderer.animate(items, stored);
    countFrame(renderer.name);
    tagLayer.classList.toggle("following", !!around?.people.some(({ name }) => name === followed));
    if (around) {
      placeLife(around);
      keepUp(around.people);
      around.counters.forEach((count, line) => {
        const counter = labels[line].querySelector(".counter");
        if (counter) {
          counter.textContent = "Counter " + formatNumber(count);
        }
      });
    }
  }
  let request = 0;
  let quickRequest = true;
  /** Draws once in the next frame, however many pointer events arrive before it. */
  function redraw(quick = true) {
    quickRequest = request ? quickRequest && quick : quick;
    request ||= requestAnimationFrame(() => {
      request = 0;
      draw(quickRequest);
    });
    clearTimeout(settleTimer);
    if (quick) {
      settleTimer = setTimeout(() => redraw(false), 140);
    }
  }
  let gliding = 0;
  let aim = null; // where a glide under way will end
  let wheel = null; // { left, x, y, clock }: zoom still to come (as a logarithm) and around what
  let wheelFrame = 0;
  function stopGlide() {
    cancelAnimationFrame(gliding);
    cancelAnimationFrame(wheelFrame);
    aim = wheel = null;
    wheelFrame = 0;
  }
  /** The wheel comes in hard steps: each frame does a share of what is left, 95% within 120 ms. */
  function wheelStep() {
    const clock = performance.now();
    const rest = calmly() ? 0 : wheel.left * Math.exp(-(clock - wheel.clock) / 40);
    const left = Math.abs(rest) < 0.002 ? 0 : rest;
    renderer.zoom(Math.exp(wheel.left - left), wheel.x, wheel.y);
    Object.assign(wheel, { left, clock });
    redraw();
    wheelFrame = left ? requestAnimationFrame(wheelStep) : 0;
  }
  /** Moves the camera smoothly to where `change` puts it. */
  function glide(change) {
    cancelAnimationFrame(gliding);
    cancelAnimationFrame(wheelFrame);
    wheelFrame = 0;
    renderer.render(true); // so that the current view can be measured
    const from = renderer.camera();
    if (aim) {
      renderer.camera(aim); // a second click adds to the first
    }
    change();
    const to = (aim = renderer.camera());
    if (calmly()) {
      aim = null;
      redraw();
      return;
    }
    from.yaw -= Math.round((from.yaw - to.yaw) / (2 * Math.PI)) * 2 * Math.PI; // the short way round
    renderer.camera(from);
    const began = performance.now();
    const step = () => {
      const share = Math.min(1, (performance.now() - began) / 700);
      const eased = share * share * (3 - 2 * share);
      renderer.camera(
        Object.fromEntries(Object.keys(to).map((key) => [key, from[key] + (to[key] - from[key]) * eased])),
      );
      redraw();
      if (share < 1) {
        gliding = requestAnimationFrame(step);
      } else {
        aim = null;
      }
    };
    step();
  }
  // ---- What the mouse is over: a hand and a short name ----
  const hint = document.createElement("div");
  Object.assign(hint.style, {
    position: "absolute",
    zIndex: 2,
    padding: "4px 9px",
    borderRadius: "7px",
    background: "white",
    border: "1px solid #cdded9",
    boxShadow: "0 2px 8px #233c4226",
    color: "#173b38",
    fontSize: ".75rem",
    fontWeight: 600,
    whiteSpace: "nowrap",
    pointerEvents: "none",
  });
  hint.hidden = true;
  tagLayer.append(hint);
  let greetedAt = -Infinity;
  let mouse = null; // where the mouse is on the canvas
  let lookRequest = 0;
  let lookedAt = -Infinity;
  let lookCost = 0; // milliseconds the last look took
  const nameOfSetting = (key) => {
    const { name, value } = settings.find((one) => one.key === key);
    return name + " · " + value;
  };
  function setHover(hit) {
    const before = hovered;
    hovered = hit;
    canvas.style.cursor = hit ? "pointer" : "";
    // Whoever stands at a line greets the mouse, once in a while and only when the plant rests.
    const clock = performance.now();
    if (hit !== before && hit >= 1 && hit <= 4 && clock - movedAt > 1000 && clock - greetedAt > 6000) {
      greetedAt = clock;
      act("wave", [hit - 1]);
    }
    hint.hidden = !hit;
    if (hit) {
      hint.textContent = nameOf(hit, blind || config?.hidden ? null : now.stock);
      const { offsetWidth: width, offsetHeight: height } = hint;
      const right = mouse.x + 14 + width < stage.clientWidth - 4;
      const above = mouse.y - height - 10 > 4;
      hint.style.left = Math.max(4, right ? mouse.x + 14 : mouse.x - width - 10) + "px";
      hint.style.top = (above ? mouse.y - height - 10 : mouse.y + 20) + "px";
    }
    if ((hit?.order ?? hit?.card ?? hit?.setting) !== (before?.order ?? before?.card ?? before?.setting)) {
      drawMoving(); // its card rises a little
    }
  }
  function look() {
    lookRequest = 0;
    if (!mouse || !now || press) {
      return;
    }
    const clock = performance.now();
    if (clock - lookedAt < 60) {
      lookSoon();
      return;
    }
    if (clock - movedAt < 300 && lookCost > 8) {
      setHover(null); // finding it would make the running plant stutter
      return;
    }
    lookedAt = clock;
    const hit = renderer.pick(mouse.x, mouse.y);
    lookCost = performance.now() - clock;
    const thing = hit >= 100 ? pickables[hit - 100] : hit;
    const key = plan && settingAt(hit);
    setHover(
      key
        ? thing.setting
          ? thing
          : { setting: key, name: nameOfSetting(key) }
        : hit > 0 && !plan
          ? thing
          : null,
    );
  }
  function lookSoon() {
    if (mouse && !lookRequest) {
      lookRequest = requestAnimationFrame(look);
    }
  }
  function stopLooking() {
    mouse = null;
    if (hovered) {
      setHover(null);
    }
  }
  /** While setting up, a machine or a store stands for its setting too. */
  function settingAt(hit) {
    const thing = hit >= 100 ? pickables[hit - 100] : hit;
    const store = pickedStore(thing);
    const key =
      thing?.setting ??
      (thing >= 1 && thing <= 4
        ? "crew:" + (thing - 1)
        : store == null
          ? null
          : store % 6 < 3
            ? "store:" + (store % 6)
            : "van:" + store);
    return settings.some((one) => one.key === key) ? key : null;
  }
  const pointers = new Map();
  let spread = 0;
  function listen() {
    canvas.onpointerdown = (event) => {
      canvas.setPointerCapture(event.pointerId);
      stopGlide();
      stopLooking();
      pointers.set(event.pointerId, [event.clientX, event.clientY]);
      press = { x: event.clientX, y: event.clientY, moved: false };
      if (plan && event.button === 0 && !event.shiftKey) {
        const key = settingAt(renderer.pick(event.offsetX, event.offsetY));
        press.held = settings.find((one) => one.key === key);
        press.steps = 0;
      }
      spread = 0;
    };
    canvas.onpointermove = (event) => {
      const last = pointers.get(event.pointerId);
      if (!press && event.pointerType === "mouse") {
        mouse = { x: event.offsetX, y: event.offsetY };
        lookSoon();
      }
      if (last && press) {
        pointers.set(event.pointerId, [event.clientX, event.clientY]);
        if (press.held) {
          // A setting in the hand: the camera stays.
          pull(press, event);
          return;
        }
        if (pointers.size > 1) {
          const [a, b] = Array.from(pointers.values());
          const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (spread > 0) {
            const { left, top } = canvas.getBoundingClientRect();
            renderer.zoom(distance / spread, (a[0] + b[0]) / 2 - left, (a[1] + b[1]) / 2 - top);
          }
          spread = distance;
        } else {
          renderer.drag(
            event.clientX - last[0],
            event.clientY - last[1],
            event.shiftKey || event.buttons === 2,
          );
        }
        if (Math.abs(press.x - event.clientX) + Math.abs(press.y - event.clientY) > 3) {
          press.moved = true;
          followed = null;
        }
        if (press.moved) {
          redraw();
        }
      }
    };
    canvas.onpointerup = (event) => {
      pointers.delete(event.pointerId);
      if (press && !press.moved && event.button === 0) {
        const hit = renderer.pick(event.offsetX, event.offsetY);
        if (hit > 0) {
          const key = plan && settingAt(hit);
          if (key) {
            onPick({ setting: key });
          } else if (!plan) {
            pickAnything(hit >= 100 ? pickables[hit - 100] : hit);
          }
        }
      }
      if (!pointers.size) {
        press = null;
      }
    };
    canvas.onpointercancel = () => {
      pointers.clear();
      press = null;
    };
    canvas.onpointerleave = stopLooking;
    canvas.oncontextmenu = (event) => event.preventDefault();
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const left = wheelFrame ? wheel.left : 0;
        stopGlide();
        stopLooking();
        wheel = {
          left: left - Math.max(-100, Math.min(100, event.deltaY)) * 0.0018,
          x: event.offsetX,
          y: event.offsetY,
          clock: performance.now() - 16, // the first step is taken at once
        };
        wheelStep();
      },
      { passive: false },
    );
  }
  listen();
  new ResizeObserver(() => {
    if (!hidden) {
      renderer.resize();
      redraw();
    }
  }).observe(stage);
  return {
    update,
    select,
    /** Shows these planning data as things that can be set, with one of them open; null ends it. */
    setUp,
    pin,
    /** Odd things on the floor, from a certain day on: [{ clue, day }]. */
    litter(list) {
      oddities = list;
      drawMoving();
    },
    /** `source(time)` tells what goes on besides the run: { people, scans, counters, gate }. */
    live(source) {
      life = source;
      followed = null;
      drawMoving();
    },
    /** The camera stays with this person from now on; null ends it. */
    follow(name) {
      followed = name;
      if (name) {
        stopGlide();
        renderer.home();
        renderer.zoom(1.9);
        redraw();
      }
    },
    /** Where the label of a setting is on the stage: { left, top, bottom }, or null. */
    spotOf(key) {
      const chip = settingChips.get(key);
      if (!chip || chip.hidden) {
        return null;
      }
      const { offsetLeft: left, offsetTop: top, offsetHeight } = chip;
      return { left, top, bottom: top + offsetHeight };
    },
    /** What the plant does about a result: "better", "worse", "same" or "goal". */
    react(mood) {
      if (mood === "worse") {
        act("doubt");
        moveStage({ transform: ["none", "translateY(6px) scale(.992)", "none"] }, 480);
        return;
      }
      if (mood !== "same") {
        act(mood === "goal" ? "cheer" : "glad");
      }
      const high = { same: 4, better: 11, goal: 16 }[mood];
      moveStage(
        { transform: ["none", `translateY(${-high}px) scale(1.012)`, `translateY(${high / 5}px)`, "none"] },
        460,
      );
    },
    /** A few words that rise from the customers' board and fade. */
    shout(text, isLate) {
      const chip = chips[4];
      if (hidden || chip.style.visibility === "hidden") {
        return;
      }
      const words = document.createElement("div");
      words.className = "shout" + (isLate ? " late" : "");
      words.textContent = text;
      words.style.left = chip.style.left;
      words.style.top = chip.style.top;
      tagLayer.append(words);
      setTimeout(() => words.remove(), 1500);
    },
    focus(line) {
      const spot = [
        [-7, 1.3, -0.3],
        [0.9, 1.2, P.LINE],
        [6.2, 1.2, P.LINE],
        [BENCH.x, 1.1, BENCH.z],
      ][line];
      if (!spot) {
        return;
      }
      glide(() => {
        renderer.home();
        renderer.zoom(1.82);
        renderer.render(true);
        const [x, y] = renderer.project(...spot);
        renderer.drag(stage.clientWidth * 0.5 - x, stage.clientHeight * 0.49 - y, true);
      });
    },
    show(visible) {
      hidden = !visible;
      if (visible) {
        renderer.resize();
        redraw();
      }
    },
    control(command) {
      followed = null;
      if (command === "tags") {
        tagsVisible = !tagsVisible;
        redraw(false);
      } else if (command === "home") {
        glide(goHome);
      } else {
        const middle = [stage.clientWidth * 0.5, stage.clientHeight * 0.5];
        glide(() => renderer.zoom(command === "in" ? 1.21 : 1 / 1.21, ...middle));
      }
    },
  };
}

/** Frames per second in the corner, for pages opened with #fps. Counts only while things move. */
function createCounter(stage) {
  if (!location.hash.startsWith("#fps")) {
    return () => {};
  }
  const label = document.createElement("div");
  label.className = "fps";
  label.textContent = "Waiting for movement";
  stage.append(label);
  let times = [];
  return (name) => {
    const now = performance.now();
    if (times.length && now - times.at(-1) > 400) {
      times = []; // a pause, not a slow frame
    }
    times.push(now);
    times = times.filter((time) => now - time < 1000);
    const span = now - times[0];
    if (span > 500) {
      const slowest = Math.max(...times.slice(1).map((time, k) => time - times[k]));
      label.textContent = `${name} · ${Math.round((1000 * (times.length - 1)) / span)} fps · slowest ${Math.round(slowest)} ms`;
    }
  };
}
