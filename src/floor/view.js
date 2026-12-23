import { LINE_NAMES } from "../engine/catalog.js";
import { formatNumber } from "../engine/util.js";
import { createGpuRenderer } from "./gpu.js";
import { createRenderer } from "./raster.js";
import { buildPlant } from "./plant.js";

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

export async function createFloorView(firstCanvas, onPick) {
  let now;
  let tagsVisible = true;
  let hidden = false;
  let settleTimer;
  let press = null;
  let pickables = [];
  let ready = false;
  let timeline;
  const stage = firstCanvas.parentElement;
  const tagLayer = stage.querySelector(".tags");
  const models = buildPlant();
  let { canvas, renderer } = await startRenderer(firstCanvas, models.main, replaceRenderer);
  const countFrame = createCounter(stage);
  /** The graphics card was taken away: carry on with the next way to draw. */
  async function replaceRenderer(lost, from) {
    if (lost !== renderer) {
      return;
    }
    ready = false;
    ({ canvas, renderer } = await startRenderer(canvas, models.main, replaceRenderer, from));
    listen();
    redraw();
  }
  const anchors = [
    [-6.38, 3.54, -0.95],
    [-1.42, 0.78, 2.04],
    [4.83, 2.58, 1.05],
  ];
  const labels = anchors.map((_, line) => {
    const label = document.createElement("button");
    label.className = "tag " + (line === 1 ? "below" : "");
    tagLayer.append(label);
    label.onclick = () => onPick(line + 1);
    return label;
  });
  const toneOf = (state) =>
    state === "Running"
      ? "ok"
      : state === "Blocked"
        ? "bad"
        : state === "Starved" || state === "Setup" || state === "Indexing"
          ? "warn"
          : "off";
  function update(run, state) {
    now = state;
    timeline = run.des;
    labels.forEach((label, line) => {
      const station = state.stations[line];
      const tone = toneOf(station.state);
      const store = 2 - line;
      if (!label.querySelector("small")) {
        label.innerHTML =
          '<div class="tagtop"><i class="dot"></i>' +
          LINE_NAMES[line] +
          ' <strong></strong></div><small></small><div class="mini"><i></i></div><span></span>';
      }
      const fill = Math.min(100, (100 * state.stock[store]) / timeline.limit[store]);
      label.classList.toggle("jam", tone === "bad");
      label.querySelector(".dot").className = "dot " + tone;
      label.querySelector("strong").className = tone;
      label.querySelector("strong").textContent = station.state;
      label.querySelector("small").textContent =
        formatNumber(state.stock[store]) +
        " / " +
        formatNumber(timeline.limit[store]) +
        [" packs", " bottles", " L"][store];
      label.querySelector(".mini i").style.width = fill + "%";
      label.querySelector(".mini i").style.background =
        fill >= 99.999 ? "#de6a4e" : fill >= 85 ? "#e7a43d" : "#2eaf90";
      label.title =
        LINE_NAMES[line] +
        " · " +
        station.state +
        (station.job ? " · Order " + run.orderNo(station.job) : "") +
        ". Inspect this line.";
    });
    if (ready && !hidden) {
      drawMoving();
    }
  }
  function draw(quick = false) {
    if (hidden || !canvas.clientWidth) {
      return;
    }
    renderer.render(quick);
    ready = true;
    const placed = [];
    labels.forEach((label, line) => {
      const [x, y] = renderer.project(...anchors[line]);
      const half = label.offsetWidth * 0.5 + 3;
      const left = Math.min(Math.max(x, half), stage.clientWidth - half);
      const below = line === 1;
      let top = Math.round(y + (below ? 86 : -82));
      if (stage.clientWidth < 660) {
        top = Math.round(y + (below ? 56 : -58));
      }
      if (top < 36) {
        top = 36;
      }
      if (top > stage.clientHeight - 42) {
        top = stage.clientHeight - 42;
      }
      for (const [otherLeft, otherTop, otherHalf] of placed) {
        if (Math.abs(left - otherLeft) < otherHalf + half + 3 && Math.abs(top - otherTop) < 69) {
          top = otherTop + 71;
        }
      }
      placed.push([left, top, half]);
      label.style.left = left + "px";
      label.style.top = top + "px";
      const stem = label.lastElementChild;
      if (stem) {
        stem.style.height = Math.max(0, Math.abs(y - top) - label.offsetHeight / 2) + "px";
        stem.style.top = top < y ? "100%" : "auto";
        stem.style.bottom = top < y ? "auto" : "100%";
        stem.style.left = half - 4 + Math.max(14 - half, Math.min(half - 14, x - left)) + "px";
        stem.style.transform = top < y ? "" : "rotate(180deg)";
      }
      label.style.visibility =
        tagsVisible && x > 0 && x < stage.clientWidth && y > 0 && y < stage.clientHeight
          ? "visible"
          : "hidden";
    });
    drawMoving();
  }
  function drawMoving() {
    if (!now || hidden) {
      return;
    }
    pickables = [];
    const plant = now;
    const items = [];
    const stations = plant.stations;
    const place = (model, x, y, z, pick, stretch = 1) =>
      items.push([model, x, y, z, typeof pick == "number" ? pick : 99 + pickables.push(pick), stretch]);
    for (const { p: unit, pos } of plant.conveyors[1]) {
      place(models.bottle, 0.2 + 3.19 * pos, 0.881, 1.31, unit);
    }
    for (const { p: unit, pos } of plant.conveyors[0]) {
      place(models.pack, 4.38 + 2.99 * pos, 0.882, 1.304, unit);
    }
    if (stations[1].part && stations[1].part.j.m === 1) {
      const unit = stations[1].part;
      place(
        stations[1].progress < 0.4 && stations[1].state === "Running" ? models.empty : models.bottle,
        -1.62 + 1.55 * (stations[1].state === "Running" ? stations[1].progress : 1),
        0.881,
        1.31,
        unit,
      );
    }
    if (stations[2].part && stations[2].part.j.m === 0) {
      place(models.pack, 3.964, 0.88, 1.304, stations[2].part);
    }
    const leading = plant.conveyors[0].at(0);
    const lowered = leading ? Math.max(0, Math.min(1, (leading.pos - 0.89) / 0.11)) : 0;
    place(models.grip, 0, -0.348 * lowered, 0, 3);
    for (const tank of [0, 1]) {
      const x = [-6.38, -4.12][tank];
      const fill = Math.max(0, Math.min(1, (2 * plant.stock[2]) / timeline.limit[2] - tank));
      if (fill > 0) {
        place(models.juice, x, 1.11, -0.95, 12, 1.767 * fill);
        place(models.gauge, x, 1.518, 0.053, 12, 1.12 * fill);
      }
      const spin = stations[0].state === "Running" ? stations[0].progress : 0;
      place(models.motor, x + Math.sin(spin * 6.283 * 3) * 0.125, 3.612, -0.945, 1);
    }
    const movingCount = items.length;
    const cases = Math.ceil((48 * plant.stock[0]) / timeline.limit[0] - 1e-8);
    const crates = Math.ceil((24 * plant.stock[1]) / timeline.limit[1] - 1e-8);
    for (let k = 0; k < cases; k++) {
      const level = Math.floor(k / 24);
      const bay = Math.floor((k % 24) / 8);
      const layer = Math.floor((k % 8) / 4);
      place(
        models.cases,
        -1.68 + 1.74 * bay + (k % 2 ? 0.337 : -0.337),
        0.342 + level * 1.22 + layer * 0.535,
        -3.61 + (k % 4 > 1 ? 0.3 : -0.3),
        10,
      );
    }
    for (let k = 0; k < crates; k++) {
      const rack = Math.floor(k / 8);
      const layer = Math.floor((k % 8) / 4);
      place(
        models.crate,
        1.32 + 1.45 * rack + (k % 2 ? 0.337 : -0.337),
        0.23 + layer * 0.513,
        -0.73 + (k % 4 > 1 ? 0.3 : -0.3),
        11,
      );
    }
    for (let k = 0; k < Math.min(5, Math.ceil(plant.stock[3] / 100)); k++) {
      place(models.drumObj, -7.13 + k * 0.83, 0, -3.67, 13);
    }
    for (let k = 0; k < Math.min(6, Math.ceil(plant.stock[5] / 100)); k++) {
      place(models.cartons, -7.089, 0.236 + k * 0.173, 2.392, 15);
    }
    for (let k = 0; k < Math.min(4, Math.ceil(plant.stock[4] / 800)); k++) {
      place(models.empties, -1.6, 0.23 + k * 0.51, -1.304, 14);
    }
    const stored = items.splice(movingCount);
    const beaconSpots = [
      [-5.416, 3.78, -1.34],
      [0.41, 2.525, 1.78],
      [4.822, 2.173, 0.732],
    ];
    stations.forEach((station, line) =>
      place(
        models.beacons[["ok", "bad", "warn", "off"].indexOf(toneOf(station.state))],
        ...beaconSpots[line],
        line + 1,
      ),
    );
    const truck = plant.truck;
    let liftX = 0;
    if (truck) {
      const away = Math.max(0, Math.max(truck.t - 600 - plant.t, plant.t - truck.t - 300) / 300);
      place(models.truck, away * 5.5, 0, 0, 20);
      liftX = -4.5 * Math.sin((Math.PI * (plant.t - truck.in)) / (truck.out - truck.in));
    }
    place(models.lift, liftX, 0, 0, 20);
    renderer.animate(items, stored);
    countFrame(renderer.name);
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
  const pointers = new Map();
  let spread = 0;
  function listen() {
    canvas.onpointerdown = (event) => {
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, [event.clientX, event.clientY]);
      press = { x: event.clientX, y: event.clientY, moved: false };
      spread = 0;
    };
    canvas.onpointermove = (event) => {
      const last = pointers.get(event.pointerId);
      if (last && press) {
        pointers.set(event.pointerId, [event.clientX, event.clientY]);
        if (pointers.size > 1) {
          const [a, b] = Array.from(pointers.values());
          const distance = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (spread > 0) {
            renderer.zoom(distance / spread);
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
          onPick(hit >= 100 ? pickables[hit - 100] : hit);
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
    canvas.oncontextmenu = (event) => event.preventDefault();
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        renderer.zoom(Math.exp(-Math.max(-100, Math.min(100, event.deltaY)) * 0.0018));
        redraw();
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
    focus(line) {
      renderer.home();
      renderer.zoom(1.82);
      renderer.render(true);
      const [x, y] = renderer.project(
        ...[
          [-5.3, 1.67, -0.3],
          [1.15, 1.25, 1.1],
          [5.3, 1.35, 1.04],
        ][line],
      );
      renderer.drag(stage.clientWidth * 0.5 - x, stage.clientHeight * 0.49 - y, true);
      redraw();
    },
    show(visible) {
      hidden = !visible;
      if (visible) {
        renderer.resize();
        redraw();
      }
    },
    control(command) {
      if (command === "tags") {
        tagsVisible = !tagsVisible;
      } else if (command === "home") {
        renderer.home();
      } else {
        renderer.zoom(command === "in" ? 1.21 : 1 / 1.21);
      }
      redraw(command !== "tags");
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
