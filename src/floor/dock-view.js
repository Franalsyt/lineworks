// What a plant with a dock shows more: forklifts with their loads, pallets, trucks, signs and labels.
import { MATERIALS } from "../engine/catalog.js";
import { dayCode, formatNumber } from "../engine/util.js";
import { DOOR_SILL, GOODS, LANE, ROWS, dockPlace, goodsSpot, loadSize } from "./dock.js";
import { SPOTS, loadSpot, slot } from "./motion.js";
import { storePick } from "./loads.js";
import { AWAY, SLOTS, missedAt } from "./yard.js";

const DAY = 86400;
const CARTONS = 8; // on a full pallet of packs

/** The model of what a forklift moves or what stands on the dock. */
function loadModel(models, { m, q }, { site }) {
  if (MATERIALS[m].finished) {
    return models.site.stack(m, Math.max(1, Math.min(CARTONS, Math.ceil((CARTONS * q) / site.pallet[m]))));
  }
  return models.site.load(m);
}

/** One forklift and what it carries: packs from the robot, or the goods of a move. */
export function drawLift(place, models, lift, config, packOf) {
  const turned = [lift.turn, 0, 0];
  place(models.lift, lift.x, 0.027, lift.z, 20, 1, turned);
  place(models.forks, lift.x, 0.027 + lift.h, lift.z, 20, 1, turned);
  const { load } = lift;
  if (!load) {
    return;
  }
  const { x, y, z } = loadSpot(lift);
  if (load.kind === "goods") {
    place(loadModel(models, load, config), x, y, z, 20, 1, turned);
    return;
  }
  place(models.palletObj, x, y, z, 20, 1, turned);
  const [cos, sin] = [Math.cos(lift.turn), Math.sin(lift.turn)];
  load.packs.slice(0, 16).forEach((m, k) => {
    const at = slot(k);
    const [px, pz] = [x + at.x * cos + at.z * sin, z - at.x * sin + at.z * cos];
    place(packOf(m), px, y + 0.19 + at.y, pz, 20, 1, turned);
  });
}

/** What drives, walks or changes: drawn again for every picture. */
export function drawDock(place, models, { motion, states, config, picks, time }, { pickups }) {
  const { site } = models;
  for (const truck of motion.dock.trucks) {
    if (truck.moves && truck.x < AWAY) {
      place(site.truck(truck.kind), truck.x, 0, truck.z, picks.get(truck.no), 1, [truck.turn, 0, 0]);
    }
  }
  motion.technicians.forEach(({ x, z, turn, step, spot, here }) => {
    if (!here) {
      return;
    }
    const line = spot.startsWith("line") ? Number(spot.slice(4)) : null;
    const pick = line == null ? 20 : line + 1;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    place(site.technician, x, 0.02, z, pick, 1, [turn, 0, 0]);
    for (const side of [-1, 1]) {
      const limb = (model, offset, y, angle) =>
        place(model, x + side * offset * cos, y, z - side * offset * sin, pick, 1, [turn, angle, 0]);
      limb(models.leg, 0.09, 0.39, 0.55 * step * side);
      limb(
        site.sleeve,
        0.23,
        0.7,
        line == null ? -0.55 * step * side : -1.3 + 0.3 * Math.sin(time / 20 + side),
      );
    }
    if (line != null) {
      const { cart } = SPOTS[line];
      place(site.toolbox, cart.x, 0.03, cart.z, pick);
    }
  });
  states.forEach((state, line) => {
    if (state === "No power") {
      const { panel } = SPOTS[line];
      place(site.noPower, panel.x + 0.42, line === 3 ? 1.2 : 1.35, panel.z - 0.36, line + 1);
    }
  });
  if (missedAt({ pickups }, time, config.site.hours[1] * 3600)) {
    place(site.noTruck, LANE, 2.2, DOOR_SILL + 0.24, 20);
  }
}

/** What stands still for a while. */
export function drawStanding(place, models, { motion, config, picks, stock }) {
  const { site } = models;
  const { lanes } = config.site;
  if (motion.dock.lifts.length > 1) {
    place(site.parking, 0, 0, 0, 20);
  }
  for (let k = 0; k < lanes; k++) {
    const { x, y, z } = dockPlace(k);
    if (k < 8) {
      place(site.place, x, 0, z, 20);
    }
    if (k + 8 < lanes) {
      place(site.shelf, x, y - 0.04, z, 20);
    }
  }
  for (const pallet of motion.dock.pallets) {
    const { x, y, z, face } = pallet.place;
    place(loadModel(models, pallet, config), x, y, z, picks.get(pallet.no), 1, [face, 0, 0]);
  }
  for (const { no, kind, moves, x, z, turn, place: at } of motion.dock.trucks) {
    if (!moves) {
      place(site.truck(kind), x, 0, z, picks.get(no), 1, [turn, 0, 0]);
      if (at === "door") {
        place(site.opening, x, 0.04, z, picks.get(no), 1, [turn, 0, 0]);
      }
    }
  }
  for (const m of Object.keys(GOODS).map(Number)) {
    const loads = Math.min(GOODS[m].most, Math.ceil(stock[m] / loadSize(m, config) - 1e-8));
    const turn = m === 4 ? null : [Math.PI / 2, 0, 0];
    for (let k = 0; k < loads; k++) {
      const { x, y, z } = goodsSpot(m, k);
      place(site.load(m), x, y, z, storePick(m), 1, turn);
    }
  }
}

/** Where the labels of the dock point to. */
export const LABEL_SPOTS = {
  dock: [LANE + 3.9, 0, ROWS[0]],
  gate: [LANE + 2.4, 1.4, DOOR_SILL - 0.6],
  yard: [SLOTS[0].x, 2.5, SLOTS[0].z],
};
/** Three small labels at a moment: { dock, gate, yard }, each { title, text, tone } or null. */
export function dockTexts(run, time, { pallets, trucks }) {
  const { des, config } = run;
  const { lanes, pickup, hours } = config.site;
  const { dock, door, yard, lifts } = des.siteAt(time);
  const coming = lifts.filter((move) => move?.to === "Dock").length;
  const full = pallets.length >= lanes;
  const reason = (no) =>
    des.waits.findLast(({ what, a, b }) => what === no && a <= time && time < (b ?? Infinity))?.why;
  const clock = (t) =>
    String(Math.floor((t % DAY) / 3600)).padStart(2, "0") +
    ":" +
    String(Math.floor((t % 3600) / 60)).padStart(2, "0");
  function gate() {
    const missed = missedAt(des, time, hours[1] * 3600);
    if (door?.startsWith("OUT")) {
      const loaded = des.moves.filter(({ to, b }) => to === door && b <= time).length;
      return { title: "Truck " + door, text: loaded + " of " + pickup.room + " pallets", tone: "busy" };
    }
    if (missed) {
      const day = Math.floor(time / DAY);
      const other = des.pickups.some(({ d, state }) => d === day && state !== "Missed");
      const title = other ? "Regular truck missed" : "No truck today";
      return { title, text: missed.no + " did not come", tone: "late" };
    }
    if (door) {
      const isBusy = lifts.some((move) => move?.from === door); // also with goods that fit nowhere
      const why = isBusy ? null : reason(door);
      const kind = door.startsWith("RET") ? "Returns " : "Delivery ";
      return { title: kind + door, text: why ?? "Unloading", tone: why ? "yours" : "busy" };
    }
    const next = des.pickups.find(({ come }) => come > time);
    const day = next && Math.floor(next.come / DAY);
    return next
      ? {
          title: "Next truck",
          text: (day === Math.floor(time / DAY) ? "" : dayCode(day) + " ") + clock(next.come),
          tone: "planned",
        }
      : null;
  }
  const whys = [...new Set(yard.map(reason).filter(Boolean))];
  const unseen = yard.length - trucks.filter(({ no }) => yard.includes(no)).length;
  return {
    dock: {
      title: "Dock",
      text:
        formatNumber(pallets.length) +
        " of " +
        lanes +
        " places" +
        (full ? " · full" : coming ? ` · ${coming} coming` : ""),
      tone: full ? "late" : "planned",
    },
    gate: gate(),
    yard: yard.length
      ? {
          title: yard.length === 1 ? "1 truck waits" : yard.length + " trucks wait",
          text: (whys[0] ?? "For the gate") + (unseen > 0 ? " · " + unseen + " on the road" : ""),
          tone: whys.includes("No free place in the store") ? "yours" : "planned",
        }
      : null,
  };
}
