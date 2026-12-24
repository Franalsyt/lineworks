// Where the robot, the forklift and the workers are at a moment. Everything follows from what the
// engine reports: the same run and time always give the same picture, forwards or backwards.
import { MATERIALS } from "../engine/catalog.js";

export const ROBOT = { x: 5.65, y: 1, z: -0.148, upper: 1.28, fore: 2.06 };
export const BELT_END = { x: 7.37, y: 0.882, z: 1.304 };
export const BELT_START = 4.38;
export const BENCH = { x: 5.75, y: 0.86, z: 2.6 }; // hand packing
export const OUTFEED = { x: 6.7, y: 0.23, z: -1.75 }; // the pallet the robot fills
const HAND = 1.04; // from the bottom of a held pack up to the wrist
const TRAVEL = 1.75; // height of a pack while the robot swings
const BATCH = 8; // packs on a full pallet
const FORKS = 1.42; // from the middle of the forklift to the middle of its load
const AISLE = -1.8;
const HOME = { x: 4.4, z: AISLE, turn: 0, h: 0 };
export const BAYS = [1.8, 0.06, -1.68]; // the rack fills from the dock side

/** The finished products of a run: [0], or [0, 6] with two flavours. */
const productsOf = (des) =>
  MATERIALS.flatMap((material, m) => (material.finished && m < des.units.length ? [m] : []));

const mix = (a, b, share) => a + (b - a) * share;
const clamp = (value) => Math.max(0, Math.min(1, value));
const ease = (share) => share * share * (3 - 2 * share);

/** How many entries of a list sorted by time have happened. */
function count(list, time, key) {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (list[mid][key] <= time) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

export function slot(index) {
  const place = Math.min(index, 2 * BATCH - 1);
  return {
    x: place % 2 ? 0.35 : -0.35,
    y: Math.floor(place / 4) * 0.54,
    z: place % 4 > 1 ? 0.33 : -0.33,
  };
}

// ---- Robot: it takes every pack the moment the engine says it leaves the belt ----
const LIFTED = 6;
const SWUNG = 30;
const PLACED = 36;
const RAISED = 42;
const BACK = 62;

function planRobot(des) {
  const picks = productsOf(des)
    .flatMap((m) => des.units[m])
    .filter((unit) => unit.out != null)
    .map((unit) => ({ out: unit.out, m: unit.j.m }))
    .sort((a, b) => a.out - b.out);
  picks.forEach((pick, k) => {
    // Fewer seconds per move if the next pack is close behind.
    pick.pace = Math.max(0.02, Math.min(1, ((picks[k + 1]?.out ?? Infinity) - pick.out - 8) / BACK));
    pick.placed = pick.out + PLACED * pick.pace;
  });
  return picks;
}

function robotAt({ picks }, time) {
  const reachFor = ({ x, y, z }) => ({
    angle: Math.atan2(z - ROBOT.z, x - ROBOT.x),
    radius: Math.hypot(x - ROBOT.x, z - ROBOT.z),
    y,
  });
  const belt = reachFor(BELT_END);
  const done = count(picks, time, "out");
  const pick = picks[done - 1];
  const next = picks[done];
  let at = { ...belt, y: TRAVEL };
  let holding = false;
  const since = pick ? (time - pick.out) / pick.pace : Infinity;
  if (since < BACK) {
    const { x, y, z } = slot(pick.slot);
    const drop = reachFor({ x: OUTFEED.x + x, y: OUTFEED.y + y, z: OUTFEED.z + z });
    const high = Math.max(TRAVEL, drop.y + 0.2);
    holding = since < PLACED;
    const phase = (from, to) => ease(clamp((since - from) / (to - from)));
    const swing = since < PLACED ? phase(LIFTED, SWUNG) : 1 - phase(RAISED, BACK);
    at = {
      angle: mix(belt.angle, drop.angle, swing),
      radius: mix(belt.radius, drop.radius, swing),
      y:
        since < SWUNG
          ? mix(belt.y, high, phase(0, LIFTED))
          : since < PLACED
            ? mix(high, drop.y, phase(SWUNG, PLACED))
            : since < RAISED
              ? mix(drop.y, high, phase(PLACED, RAISED))
              : mix(high, TRAVEL, phase(RAISED, BACK)),
    };
  } else if (next && next.out - time < 8) {
    at.y = mix(belt.y, TRAVEL, ease((next.out - time) / 8));
  }
  // Two arm segments that reach the wrist.
  const { upper, fore } = ROBOT;
  const wristY = at.y + HAND;
  const rise = wristY - ROBOT.y;
  const reach = Math.min(upper + fore - 0.01, Math.hypot(at.radius, rise));
  const first =
    Math.atan2(rise, at.radius) + Math.acos((upper ** 2 + reach ** 2 - fore ** 2) / (2 * upper * reach));
  const elbow = [upper * Math.cos(first), upper * Math.sin(first)];
  const along = (radius) => [ROBOT.x + Math.cos(at.angle) * radius, ROBOT.z + Math.sin(at.angle) * radius];
  const [elbowX, elbowZ] = along(elbow[0]);
  const [wristX, wristZ] = along(at.radius);
  return {
    turn: -at.angle,
    upper: first,
    fore: Math.atan2(rise - elbow[1], at.radius - elbow[0]),
    elbow: { x: elbowX, y: ROBOT.y + elbow[1], z: elbowZ },
    wrist: { x: wristX, y: wristY, z: wristZ },
    holding: holding ? { x: wristX, y: at.y, z: wristZ, m: pick.m } : null,
  };
}

// ---- Forklift: full pallets to the rack, deliveries onto and off the trucks ----
const PACE = 0.11; // metres a second; like the belts, it is made to be watched at 60×
/** Runs a list of steps from a start time and returns the keyframes. */
function drive(start, steps) {
  const keys = [{ t: start, ...HOME, load: null }];
  for (const step of steps) {
    const last = keys.at(-1);
    const next = { ...last, ...step };
    const seconds =
      Math.hypot(next.x - last.x, next.z - last.z) / PACE +
      (Math.abs(next.turn - last.turn) / (Math.PI / 2)) * 8 +
      Math.abs(next.h - last.h) * 9;
    next.t = last.t + Math.max(0.01, seconds);
    keys.push(next);
  }
  return keys;
}
const NORTH = Math.PI / 2;
const WEST = Math.PI;
/**
 * The free place in the rack for a given number of packs. One product has the whole rack; with
 * two, orange has the lower level and lemon the upper one.
 */
function rackPlace(des, m, packs) {
  const products = productsOf(des);
  const room = 48 / products.length;
  const share = Math.ceil((room * packs) / des.limit[m] - 1e-8);
  const box = products.indexOf(m) * room + Math.min(room - 1, Math.max(0, share));
  return { x: Math.max(BAYS[1], BAYS[Math.floor((box % 24) / 8)]), h: box < 24 ? 0.06 : 1.28 };
}
const atRack = ({ x, h }) => [{ x }, { turn: NORTH, h: h + 0.12 }, { z: -2.09 }];
const fromRack = [{ z: AISLE }, { turn: 0, h: 0.12 }];
const TRUCK_X = 5.42;

function putAway(start, packs, place) {
  return drive(start, [
    { x: OUTFEED.x - FORKS },
    { load: { kind: "pack", q: packs.length, packs } },
    { h: 0.12 },
    ...atRack(place),
    { h: place.h },
    { load: null },
    ...fromRack,
    HOME,
  ]);
}
function loadTruck(start, place, m, q) {
  return drive(start, [
    ...atRack(place),
    { load: { kind: "pack", q, packs: Array(q).fill(m), sold: true } },
    { h: place.h + 0.15 },
    ...fromRack,
    { x: TRUCK_X },
    { turn: NORTH, h: 0.6 },
    { load: null },
    { turn: 0, h: 0 },
    HOME,
  ]);
}
function unloadBottles(start, level) {
  const h = 0.05 + level * 0.51;
  return drive(start, [
    { x: TRUCK_X },
    { turn: NORTH, h: 0.6 },
    { load: { kind: "empties", q: 1 } },
    { turn: 0, h: 0.12 },
    { x: -0.18 },
    { turn: WEST, h: h + 0.12 },
    { z: -1.304 },
    { h },
    { load: null },
    { z: AISLE },
    { turn: 0, h: 0 },
    HOME,
  ]);
}

const STACK = 800; // empty bottles in one load
const STACKS = 4;
const LOADING = 240; // seconds: what no forklift fetches is on the truck by then

function planLift(des, picks) {
  const trips = [];
  const shipments = []; // { t, goods: Map of material to { q, fetched: [times] } }
  const deliveries = []; // { t, room, landed: [times] }: loads of bottles set down before t
  let free = -Infinity;
  const add = (keys) => {
    trips.push({ from: keys[0].t, to: keys.at(-1).t, keys });
    free = keys.at(-1).t;
  };
  for (const truck of des.trucks) {
    // Goods are booked at truck.t: bottles come off the truck before that, packs go on after it.
    const inbound = truck.kind === "Inbound";
    const sizes = new Map(); // quantity per material on this truck, for what the forklift moves
    for (const item of truck.items) {
      if (inbound ? item.m === 4 : MATERIALS[item.m].finished) {
        sizes.set(item.m, (sizes.get(item.m) ?? 0) + item.q);
      }
    }
    const material = [...sizes].sort(([, a], [, b]) => b - a)[0]?.[0] ?? 0;
    const qty = sizes.get(material) ?? 0;
    let pallets = Math.min(3, Math.ceil(qty / (inbound ? STACK : (BATCH * des.limit[material]) / 48)));
    const stacked = Math.ceil(des.stockAt(4, truck.t - 1) / STACK);
    const room = Math.min(STACKS, Math.ceil(des.stockAt(4, truck.t) / STACK)) - stacked;
    if (inbound) {
      pallets = Math.min(pallets, Math.max(1, room));
    }
    const moments = []; // when the forklift takes packs from the rack, or sets bottles down
    const until = inbound ? truck.t : truck.t + 300;
    let start = Math.max(free, inbound ? truck.t - 600 : truck.t);
    for (let k = 0; k < pallets; k++) {
      const level = Math.max(0, Math.min(STACKS - 1, stacked + Math.min(k, room - 1)));
      const left = des.stockAt(material, truck.t);
      const keys = inbound
        ? unloadBottles(start, level)
        : loadTruck(
            start,
            rackPlace(des, material, left),
            material,
            Math.min(BATCH, Math.ceil(qty / pallets)),
          );
      const emptied = keys.findLast((key, at) => at && !key.load && keys[at - 1].load);
      if (emptied.t > until) {
        break;
      }
      add(keys);
      moments.push(inbound ? emptied.t : keys.find((key) => key.load).t);
      start = free;
    }
    if (inbound) {
      deliveries.push({ t: truck.t, room, landed: moments });
    } else {
      const goods = new Map([...sizes].map(([m, q]) => [m, { q, fetched: m === material ? moments : [] }]));
      shipments.push({ t: truck.t, goods });
    }
  }
  // Between trucks, full pallets go from the robot to the rack.
  const busy = [...trips];
  const taken = []; // { t, total }: packs that have left the robot's pallet
  let total = 0;
  free = -Infinity;
  while (total + BATCH <= picks.length) {
    let start = Math.max(free, picks[total + BATCH - 1].placed);
    const probe = putAway(start, [], { x: BAYS[2], h: 1.28 });
    const length = probe.at(-1).t - start;
    for (const trip of busy) {
      if (start < trip.to && start + length > trip.from) {
        start = trip.to;
      }
    }
    const grab = start + (probe[2].t - probe[0].t);
    const packs = picks.slice(total, count(picks, grab, "placed")).map((pick) => pick.m);
    const { m } = picks[total]; // a mixed pallet goes to the place of its first pack
    const same = packs.filter((other) => other === m).length;
    add(putAway(start, packs, rackPlace(des, m, des.stockAt(m, start) - same)));
    total += packs.length;
    taken.push({ t: grab, total });
  }
  trips.sort((a, b) => a.from - b.from);
  return { trips, taken, shipments, deliveries };
}

/** Packs that are booked out with the last truck but still stand in the plant. */
function waitingToGo({ shipments }, m, time) {
  const truck = shipments[count(shipments, time, "t") - 1];
  const sold = truck?.goods.get(m);
  if (!sold) {
    return 0;
  }
  const { q, fetched } = sold;
  const gone = fetched.length
    ? fetched.filter((t) => t <= time).length / fetched.length
    : clamp((time - truck.t) / LOADING);
  return Math.round(q * (1 - gone));
}

/** Loads of empty bottles that stand on the floor although their truck is not booked yet. */
function landedAt({ deliveries }, time) {
  const next = deliveries[count(deliveries, time, "t")];
  return next ? Math.max(0, Math.min(next.room, next.landed.filter((t) => t <= time).length)) : 0;
}

function liftAt({ trips }, time) {
  const trip = trips[count(trips, time, "from") - 1];
  if (!trip || time >= trip.to) {
    return { ...HOME, load: null };
  }
  const at = count(trip.keys, time, "t");
  const from = trip.keys[at - 1];
  const to = trip.keys[at];
  const share = ease(clamp((time - from.t) / (to.t - from.t)));
  const [x, z, turn, h] = ["x", "z", "turn", "h"].map((key) => mix(from[key], to[key], share));
  return { x, z, turn, h, load: from.load };
}

/** Where the forklift's load is. */
export const loadSpot = ({ x, z, turn, h }) => ({
  x: x + Math.cos(turn) * FORKS,
  y: h + 0.21,
  z: z - Math.sin(turn) * FORKS,
});

/** A pack made at the bench: it is lifted over to its place on the belt, `pos` of the way along. */
const HANDOVER = 24;
export function benchPack(unit, pos, time) {
  const share = ease(clamp((time - unit.enter) / HANDOVER));
  return {
    x: mix(BENCH.x + 0.05, BELT_START + (BELT_END.x - BELT_START) * pos, share),
    y: mix(BENCH.y, BELT_END.y, share) + 0.5 * Math.sin(Math.PI * share),
    z: mix(BENCH.z, BELT_END.z, share),
  };
}

// ---- Workers: one on each line, where the state of the line needs them ----
const WALK = 0.045;
const CORRIDOR = 2.75;
const BACKWARDS = Math.PI; // facing the machines
/** Per line; the cleaning cart stands at `cart`, next to who cleans. */
export const SPOTS = [
  {
    panel: { x: -5.02, z: 2.35, turn: BACKWARDS },
    setup: { x: -3.7, z: 2.5, turn: BACKWARDS },
    cart: { x: -4.4, z: 2.55 },
    blocked: { x: -2.75, z: 2.6, turn: 0.4 },
    starved: { x: -6.1, z: 2.6, turn: -Math.PI / 2 },
    gone: { x: -5.1, z: 4.6, turn: 0 },
  },
  {
    panel: { x: 0.64, z: 2.5, turn: BACKWARDS },
    setup: { x: -0.5, z: 2.5, turn: BACKWARDS },
    cart: { x: -1.2, z: 2.5 },
    blocked: { x: 2.2, z: 2.5, turn: 0.4 },
    starved: { x: -1.8, z: 2.5, turn: BACKWARDS },
    gone: { x: -5.1, z: 4.6, turn: 0 },
  },
  {
    panel: { x: 3.76, z: 2.5, turn: BACKWARDS },
    setup: { x: 4.4, z: 2.5, turn: BACKWARDS },
    cart: { x: 3.7, z: 2.55 },
    blocked: { x: 4.95, z: 2.75, turn: 0.4 },
    starved: { x: 3.05, z: 2.5, turn: -Math.PI / 2 },
    gone: { x: 5.8, z: 4.6, turn: 0 },
  },
  {
    // hand packing, at its own bench
    panel: { x: BENCH.x, z: BENCH.z + 0.62, turn: BACKWARDS },
    setup: { x: BENCH.x + 0.5, z: BENCH.z + 0.62, turn: BACKWARDS },
    cart: { x: BENCH.x - 0.03, z: BENCH.z + 0.82 },
    blocked: { x: BENCH.x - 0.95, z: BENCH.z + 0.4, turn: 0.4 },
    starved: { x: BENCH.x - 0.95, z: BENCH.z + 0.1, turn: -Math.PI / 2 },
    gone: { x: 5.8, z: 4.6, turn: 0 },
  },
];
const SPOT_OF = {
  Setup: "setup",
  Cleaning: "setup",
  "No crew": "gone",
  "No cleaner": "gone",
  Blocked: "blocked",
  Starved: "starved",
  "Off shift": "gone",
};
const SHORTEST = 240; // nobody walks for a state that is over sooner
const MOMENT = 60;

function planWorker(periods, line) {
  const stays = [];
  for (const period of periods) {
    const spot = SPOT_OF[period.state] ?? "panel";
    if (stays.at(-1)?.spot === spot) {
      stays.at(-1).b = period.b;
    } else {
      stays.push({ spot, t: period.a, b: period.b });
    }
  }
  // One unit through and stuck again is still stuck.
  const calm = [];
  stays.forEach((stay, k) => {
    const last = calm.at(-1);
    const brief = stay.b - stay.t < MOMENT && last?.spot === "blocked" && stays[k + 1]?.spot === "blocked";
    if (brief || last?.spot === stay.spot) {
      last.b = stay.b;
    } else {
      calm.push({ ...stay });
    }
  });
  const moves = [];
  for (const stay of calm) {
    if (stay.spot !== moves.at(-1)?.spot && (!moves.length || stay.b - stay.t >= SHORTEST)) {
      const to = SPOTS[line][stay.spot];
      const from = moves.length ? SPOTS[line][moves.at(-1).spot] : to;
      const path = moves.length ? [from, { x: from.x, z: CORRIDOR }, { x: to.x, z: CORRIDOR }, to] : [to]; // already there when the 28 days begin
      const lengths = path.slice(1).map((point, k) => Math.hypot(point.x - path[k].x, point.z - path[k].z));
      moves.push({ ...stay, path, lengths, length: lengths.reduce((a, b) => a + b, 0) });
    }
  }
  // Someone who is called away on the walk hurries, so that no walk starts in the middle of another.
  moves.forEach((move, k) => {
    move.speed = Math.max(WALK, move.length / ((moves[k + 1]?.t ?? Infinity) - move.t));
  });
  return moves;
}

function workerAt(moves, line, time) {
  const move = moves[Math.max(0, count(moves, time, "t") - 1)];
  const { x, z, turn } = SPOTS[line][move.spot];
  let left = Math.max(0, time - move.t) * move.speed;
  if (left >= move.length - 1e-9) {
    return { x, z, turn, step: 0, spot: move.spot, here: move.spot !== "gone" };
  }
  const walked = left;
  let leg = 0;
  while (left >= move.lengths[leg]) {
    left -= move.lengths[leg++];
  }
  const [a, b] = [move.path[leg], move.path[leg + 1]];
  const share = left / move.lengths[leg];
  return {
    x: mix(a.x, b.x, share),
    z: mix(a.z, b.z, share),
    turn: Math.atan2(b.x - a.x, b.z - a.z),
    step: Math.sin(walked * 11),
    spot: "walking",
    here: true,
  };
}

// ---- Everything together ----
const plans = new WeakMap();
function planOf(des) {
  if (!plans.has(des)) {
    const picks = planRobot(des);
    const lift = planLift(des, picks);
    picks.forEach((pick, k) => {
      const gone = lift.taken[count(lift.taken, pick.placed, "t") - 1]?.total ?? 0;
      pick.slot = k - gone;
    });
    const workers = des.periods.map(planWorker);
    plans.set(des, { picks, ...lift, workers });
  }
  return plans.get(des);
}

/** The moving things of the plant at a moment of a run. */
export function motionAt(des, time) {
  const plan = planOf(des);
  const robot = robotAt(plan, time);
  const lift = liftAt(plan, time);
  const taken = plan.taken[count(plan.taken, time, "t") - 1]?.total ?? 0;
  // Packs in the robot's hand, on its pallet and on the forklift are in stock, but not in the rack.
  // Those on their way to a truck are booked out already.
  const placed = plan.picks.slice(taken, count(plan.picks, time, "placed"));
  const carried = lift.load?.sold ? [] : (lift.load?.packs ?? []);
  const outfeed = [];
  const rack = {};
  for (const m of productsOf(des)) {
    const mine = placed.filter((pick) => pick.m === m).length;
    const booked = des.stockAt(m, time);
    const stock = Math.max(booked, Math.min(des.limit[m], booked + waitingToGo(plan, m, time)));
    const out = Math.min(stock, mine);
    const away = out + (robot.holding?.m === m ? 1 : 0) + carried.filter((other) => other === m).length;
    rack[m] = Math.max(0, stock - away);
    let left = out;
    placed.forEach((pick, k) => {
      if (pick.m === m && left-- > 0) {
        outfeed.push({ m, slot: k });
      }
    });
  }
  return {
    robot,
    lift,
    outfeed, // the packs on the robot's pallet: { m, slot }
    rack, // packs in the rack, per product
    landed: landedAt(plan, time), // loads of empty bottles set down before their truck is booked
    workers: plan.workers.map((moves, line) => workerAt(moves, line, time)),
  };
}
