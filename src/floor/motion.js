// Where the robot, the forklift and the workers are at a moment. Everything follows from what the
// engine reports: the same run and time always give the same picture, forwards or backwards.
import { MATERIALS } from "../engine/catalog.js";
import { dockAt, notPicked, planDock } from "./dock.js";
import {
  BATCH,
  BAYS,
  HOME,
  OUTFEED,
  atRack,
  drive,
  fromRack,
  grabbedAt,
  heightOf,
  liftAt,
  loadSpot,
  productsOf,
  putAway,
  rackPlace,
  slot,
} from "./lift.js";
import {
  AISLE,
  CORRIDOR,
  DOORS,
  DOOR_IN,
  DOOR_OUT,
  LEVEL,
  LINE,
  MACHINES,
  REACH,
  WALL,
  goodsSpot,
  mostLoads,
} from "./places.js";
import { NORTH, clamp, count, ease, mix } from "./ways.js";

export { BAYS, OUTFEED, loadSpot, slot };
export const ROBOT = { x: 7.4, y: 1, z: -0.4, upper: 1.28, fore: 2.06 };
export const BELT_END = { x: 8.65, y: 0.87, z: LINE };
export const BELT_START = MACHINES.packer + 0.55;
export const BENCH = { x: 7.95, y: 0.86, z: 1.98 }; // hand packing
const HAND = 1.04; // from the bottom of a held pack up to the wrist
const TRAVEL = 1.75; // height of a pack while the robot swings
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
const IN_TRUCK = WALL + 0.35; // z of the forklift that sets down in a truck
function loadTruck(start, place, m, q) {
  return drive(start, [
    ...atRack(place),
    { load: { kind: "pack", q, packs: Array(q).fill(m), sold: true } },
    { h: place.h + 0.15 },
    ...fromRack,
    { x: DOOR_OUT },
    { turn: NORTH, h: 0.6 },
    { z: IN_TRUCK },
    { load: null },
    { z: AISLE },
    { turn: 0, h: 0 },
    HOME,
  ]);
}
/** A load of empty vials, from the truck at the door for goods in. The forklift stays in front of the rack. */
function unloadVials(start, k, from) {
  const { x, y } = goodsSpot(4, k);
  return drive(
    start,
    [
      { x: DOOR_IN },
      { turn: NORTH, h: 0.6 },
      { z: IN_TRUCK },
      { load: { kind: "empties", q: 1 } },
      { z: AISLE },
      { turn: 0, h: 0.12 },
      { x },
      { turn: NORTH, h: heightOf(y) + 0.12 },
      { z: AISLE - REACH },
      { h: heightOf(y) },
      { load: null },
      { z: AISLE },
      { turn: 0, h: 0 },
    ],
    from,
  );
}

const STACK = 800; // empty vials in one load
const STACKS = mostLoads(4, true);
const LOADING = 240; // seconds: what no forklift fetches is on the truck by then

function planLift(des, picks) {
  const trips = [];
  const shipments = []; // { t, goods: Map of material to { q, fetched: [times] } }
  const deliveries = []; // { t, room, landed: [times] }: loads of vials set down before t
  let free = -Infinity;
  const add = (keys) => {
    trips.push({ from: keys[0].t, to: keys.at(-1).t, keys });
    free = keys.at(-1).t;
  };
  for (const truck of des.trucks) {
    // Goods are booked at truck.t: vials come off the truck before that, packs go on after it.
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
    const moments = []; // when the forklift takes packs from the rack, or sets vials down
    const until = inbound ? truck.t : truck.t + 300;
    let start = Math.max(free, inbound ? truck.t - 600 : truck.t);
    let from; // it goes home after the last load only
    for (let k = 0; k < pallets; k++) {
      const level = Math.max(0, Math.min(STACKS - 1, stacked + Math.min(k, room - 1)));
      const left = des.stockAt(material, truck.t);
      const keys = inbound
        ? unloadVials(start, level, from)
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
      from = keys.at(-1);
    }
    if (inbound && from) {
      add(drive(free, [HOME], from));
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
    const probe = putAway(start, [], { x: BAYS[2], h: LEVEL });
    const length = probe.at(-1).t - start;
    for (const trip of busy) {
      if (start < trip.to && start + length > trip.from) {
        start = trip.to;
      }
    }
    const grab = start + (grabbedAt(probe) - probe[0].t);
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

/** Loads of empty vials that stand on the floor although their truck is not booked yet. */
function landedAt({ deliveries }, time) {
  const next = deliveries[count(deliveries, time, "t")];
  return next ? Math.max(0, Math.min(next.room, next.landed.filter((t) => t <= time).length)) : 0;
}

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
const BACKWARDS = Math.PI; // facing the machines
const STANDING = LINE + 0.95; // z of who works at a machine
/** Outside the rooms, at the door of a line: who is not at work has left through it. */
const goneBy = (line) => ({ x: DOORS[line], z: CORRIDOR, turn: 0, outside: true });
/** Per line; the cleaning cart stands at `cart`, next to who cleans. */
export const SPOTS = [
  {
    panel: { x: -6.9, z: 1.65, turn: BACKWARDS },
    setup: { x: -5.6, z: 1.65, turn: BACKWARDS },
    cart: { x: -4.95, z: 1.6 },
    blocked: { x: -5, z: 1.9, turn: 0.4 },
    starved: { x: -7.75, z: 1.75, turn: -Math.PI / 2 },
    gone: goneBy(0),
  },
  {
    panel: { x: MACHINES.filler + 0.86, z: STANDING + 0.05, turn: BACKWARDS },
    setup: { x: MACHINES.filler - 0.1, z: STANDING, turn: BACKWARDS },
    cart: { x: MACHINES.filler - 0.72, z: STANDING },
    blocked: { x: MACHINES.filler + 0.55, z: STANDING + 0.05, turn: 0.4 },
    starved: { x: MACHINES.filler - 0.9, z: STANDING, turn: BACKWARDS },
    gone: goneBy(1),
  },
  {
    panel: { x: MACHINES.packer + 0.34, z: STANDING + 0.05, turn: BACKWARDS },
    setup: { x: MACHINES.packer + 0.75, z: STANDING, turn: BACKWARDS },
    cart: { x: MACHINES.packer - 0.02, z: STANDING + 0.05 },
    blocked: { x: MACHINES.packer + 1.2, z: STANDING + 0.1, turn: 0.4 },
    starved: { x: MACHINES.packer - 0.25, z: STANDING, turn: -Math.PI / 2 },
    gone: goneBy(2),
  },
  {
    // hand packing, at its own bench
    panel: { x: BENCH.x, z: BENCH.z + 0.6, turn: BACKWARDS },
    setup: { x: BENCH.x + 0.45, z: BENCH.z + 0.6, turn: BACKWARDS },
    cart: { x: BENCH.x + 1.05, z: BENCH.z + 0.1 },
    blocked: { x: BENCH.x - 0.95, z: BENCH.z + 0.45, turn: 0.4 },
    starved: { x: BENCH.x - 0.95, z: BENCH.z + 0.2, turn: -Math.PI / 2 },
    gone: goneBy(3),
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
  // Only with a dock. A line that is down or has no power gets no people.
  "No power": "gone",
  "No technician": "gone",
  Repair: "gone",
  Service: "gone",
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
  return walksOf(calm.map((stay) => ({ ...stay, to: SPOTS[line][stay.spot] })));
}
/** From one place to another: through the door of the line, or along the corridor from door to door. */
const wayBetween = (from, to) => {
  if (from.outside === to.outside) {
    return [from, to];
  }
  const [inside, door] = from.outside ? [to, from] : [from, to];
  const corner = { x: door.x, z: inside.z };
  return [from, corner, to];
};
/** The walks between stays: { spot, to, t, b }, `to` is the place. */
function walksOf(stays) {
  const moves = [];
  for (const stay of stays) {
    if (stay.spot !== moves.at(-1)?.spot && (!moves.length || stay.b - stay.t >= SHORTEST)) {
      const { to } = stay;
      const from = moves.at(-1)?.to ?? to;
      const path = moves.length ? wayBetween(from, to) : [to]; // already there when the 28 days begin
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

function workerAt(moves, time) {
  const move = moves[Math.max(0, count(moves, time, "t") - 1)];
  const { x, z, turn } = move.to;
  let left = Math.max(0, time - move.t) * move.speed;
  if (left >= move.length - 1e-9) {
    return { x, z, turn, step: 0, spot: move.spot, here: move.spot !== "gone" };
  }
  const walked = left;
  let leg = 0;
  while (leg < move.lengths.length - 1 && left >= move.lengths[leg]) {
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

/** Technicians walk to a line when its repair or service begins, and leave when it is done. */
function planTechnicians({ periods }) {
  const works = [];
  periods.forEach((list, line) => {
    for (const { state, a, b } of list) {
      if (state === "Repair" || state === "Service") {
        const last = works.at(-1);
        if (last?.line === line && a - last.b < 1) {
          last.b = b;
        } else {
          works.push({ line, a, b });
        }
      }
    }
  });
  const teams = [];
  for (const { line, a, b } of works.sort((x, y) => x.a - y.a)) {
    const { setup, gone } = SPOTS[line];
    let stays = teams.find((other) => other.at(-1).t <= a);
    if (!stays) {
      stays = [{ spot: "gone", to: gone, t: 0 }];
      teams.push(stays);
    }
    stays.at(-1).b = a;
    stays.push(
      { spot: "line" + line, line, to: setup, t: a, b },
      { spot: "gone", to: gone, t: b, b: Infinity },
    );
  }
  return teams.map(walksOf);
}

// ---- Everything together ----
const plans = new WeakMap();
function planOf(des, config) {
  if (!plans.has(des)) {
    const picks = planRobot(des);
    const dock = des.moves && planDock(des, picks, config);
    const lift = dock ? { taken: dock.taken } : planLift(des, picks);
    picks.forEach((pick, k) => {
      const gone = lift.taken[count(lift.taken, pick.placed, "t") - 1]?.total ?? 0;
      pick.slot = k - gone;
    });
    const workers = des.periods.map(planWorker);
    plans.set(des, { picks, ...lift, workers, ...(dock && { dock, teams: planTechnicians(des) }) });
  }
  return plans.get(des);
}

const PALLET = 16; // packs that have a place on the robot's pallet

/** The moving things of the plant at a moment of a run. A run with a dock needs its `config`. */
export function motionAt(des, time, config) {
  const plan = planOf(des, config);
  const robot = robotAt(plan, time);
  const dock = plan.dock && dockAt(plan.dock, time, des.siteAt(time).lifts.length);
  const lift = dock ? dock.lifts[0] : liftAt(plan.trips, time);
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
    const stock = dock
      ? booked + notPicked(plan.dock, m, time)
      : Math.max(booked, Math.min(des.limit[m], booked + waitingToGo(plan, m, time)));
    // A dock may have sold what still stands on the robot's pallet. It stays there until it is fetched.
    const out = dock ? mine : Math.min(stock, mine);
    // Packs for which the pallet has no place are shown in the rack, so that none is missing.
    let left = out;
    const before = outfeed.length;
    placed.forEach((pick, k) => {
      if (pick.m === m && left-- > 0 && k < PALLET) {
        outfeed.push({ m, slot: k });
      }
    });
    const away =
      outfeed.length -
      before +
      (robot.holding?.m === m ? 1 : 0) +
      carried.filter((other) => other === m).length;
    rack[m] = Math.max(0, stock - away);
  }
  return {
    robot,
    lift,
    outfeed, // the packs on the robot's pallet: { m, slot }
    rack, // packs in the rack, per product
    landed: dock ? 0 : landedAt(plan, time), // loads of empty vials set down before their truck is booked
    workers: plan.workers.map((moves) => workerAt(moves, time)),
    ...(dock && { dock, technicians: plan.teams.map((moves) => workerAt(moves, time)) }),
  };
}

/**
 * When the next forklift or truck of a dock starts to move: `time` itself if one is under way, and
 * Infinity without a dock. Play skips the quiet hours of a night up to there.
 */
export function nextAtDock({ des, config }, time) {
  const { dock } = planOf(des, config);
  const drives = dock
    ? [
        ...dock.lifts.flatMap(({ trips }) => trips.map(({ from, to }) => [from, to])),
        ...dock.yard.visits.flatMap(({ legs }) => legs.map(({ a, b }) => [a, b])),
      ]
    : [];
  return drives.reduce((next, [a, b]) => (b > time ? Math.min(next, Math.max(a, time)) : next), Infinity);
}
