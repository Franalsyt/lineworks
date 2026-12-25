// The forklifts of a plant with a dock. Each move of the engine is one trip that lasts exactly as long
// as the move: the goods are taken at their source and set down at their destination when it ends.
import { MATERIALS } from "../engine/catalog.js";
import {
  AISLE,
  BATCH,
  BAYS,
  FORKS,
  HOME,
  atRack,
  drive,
  fromRack,
  liftAt,
  putAway,
  rackPlace,
} from "./lift.js";
import { count, EAST, NORTH, SOUTH, WEST, wayOf } from "./ways.js";
import { planYard, trucksAt } from "./yard.js";

// ---- Where things are ----
export const LANE = 5.72; // x of the lane between the pallets, from the aisle to the door
export const CROSS = -3; // z of the lane to the goods that came
export const ROWS = [-8.2, -6.9, -5.6, -4.3]; // z of the pallets on the dock, from the door
export const DOOR_SILL = -9.9; // where the floor ends
const FLOOR = 0.04; // the lower side of a pallet that stands
/** The floor of the dock holds eight pallets; more stand in shelves above them. */
export const dockPlace = (index) => {
  const [row, side] = [Math.floor((index % 8) / 2), index % 2 ? 1 : -1];
  return {
    lane: "dock",
    x: LANE + side * FORKS,
    y: FLOOR + Math.floor(index / 8) * 1.4,
    z: ROWS[row],
    face: side < 0 ? WEST : EAST,
  };
};
/** Bought goods stand here, but for the empty vials: material to place, and to loads side by side. */
export const GOODS = {
  3: { x: 9.25, z: CROSS - FORKS, wide: 2, high: 0.945, base: 0.04, most: 4 },
  5: { x: 10.65, z: CROSS - FORKS, wide: 1, high: 0.49, base: 0.04, most: 4 },
  9: { x: 9.25, z: CROSS + FORKS, wide: 2, high: 0.945, base: 0.04, most: 4 },
  10: { x: 10.65, z: CROSS + FORKS, wide: 1, high: 0.49, base: 0.04, most: 4 },
  4: { x: -1.6, z: -1.304, wide: 1, high: 0.255, base: 0.23, most: 8 },
};
/** How much one load on the floor stands for: a pallet, unless the store holds more of them than fit. */
export const loadSize = (m, { limits, site }) => Math.max(site.pallet[m], limits[m] / GOODS[m].most);
/** Where the k-th load of a bought material stands. */
export function goodsSpot(m, k) {
  const { x, z, wide, high, base } = GOODS[m];
  return { x: x + (wide - 1) * ((k % wide) - 0.5) * 0.72, y: base + Math.floor(k / wide) * high, z };
}
const HOMES = [HOME, ...[0, 1, 2].map((k) => ({ x: 12.1, z: -1.2 + 1.7 * k, turn: SOUTH, h: 0 }))];
export const PARKING = 12.1; // x of the second to fourth forklift when they rest

// ---- Driving ----
/** The lanes and the ways between them, `aside` of their middle: with several forklifts, two fit abreast. */
const lanesOf = (aside) => ({
  dock: { x: LANE + aside, turn: NORTH },
  cross: { z: CROSS + aside, turn: EAST },
  aisle: { z: AISLE, turn: EAST },
});
const waysOf = ({ dock: { x }, cross: { z } }) => ({
  "dock aisle": [
    { x, z: -3.2 },
    { x: HOME.x, z: AISLE, turn: EAST },
  ],
  "aisle dock": [{ x: HOME.x }, { x, z: -3.2, turn: NORTH }],
  "dock cross": [
    { x, z: -4.3 },
    { x: HOME.x, z, turn: EAST },
  ],
  "cross dock": [{ x: HOME.x }, { x, z: -4.3, turn: NORTH }],
  "aisle cross": [{ x: 3 }, { x: 5.6, z, sway: true }],
  "cross aisle": [{ x: 5.6 }, { x: 3, z: AISLE, sway: true }],
});
const ASIDE = 0.44; // half the width of a forklift
const LOW = 0.12; // the forks on the way
const HIGH = 1.45; // a load that passes over its neighbours
const IN_TRUCK = -9.38; // z of the forklift that sets down in a truck
const SWAY = 1.2; // on so many metres it changes to its side of the lane
const DEEPER = 2; // so much further go two of them when four load a truck at once
const GATE = -7.5; // where it waits for one
const heading = ({ turn }) => [Math.cos(turn), -Math.sin(turn)];

/** One forklift: where it stands, the lane it can leave by, and the steps of the trip under way. */
function createDriver(home, index) {
  let aside = 0;
  let lanes = lanesOf(aside);
  let ways = waysOf(lanes);
  let deeper = 0;
  let pose = { ...home, load: null };
  let lane = home === HOME ? "aisle" : "park";
  let out = []; // steps back onto the lane
  let steps = [];
  const step = (...list) => {
    for (const next of list) {
      steps.push(next);
      const { go, mark, ...rest } = next;
      pose = { ...pose, ...rest, ...(go && wayOf(pose, go).end) };
    }
  };
  /** Follows nodes, with a stop where the forklift changes between forward and back. */
  function follow(nodes, during, atEnd = during) {
    const gears = [];
    let at = pose;
    for (const node of nodes) {
      const next = { ...at, ...node };
      const [dx, dz] = [next.x - at.x, next.z - at.z];
      const [[ax, az], [bx, bz]] = [heading(at), heading(next)];
      const along = dx * (ax + bx) + dz * (az + bz);
      if (Math.hypot(dx, dz) > 1e-6) {
        const forward = along >= 0;
        if (gears.at(-1)?.forward !== forward) {
          gears.push({ forward, go: [] });
        }
        gears.at(-1).go.push(node);
      }
      at = { x: next.x, z: next.z, turn: next.turn };
    }
    gears.forEach(({ go }, k) => step({ go, h: k === gears.length - 1 ? atEnd : during }));
  }
  /** With several forklifts: soon to its own side of the lane, and from there to the point. */
  function inLane(to, point) {
    const [along, across] = to === "dock" ? ["z", "x"] : ["x", "z"];
    const own = lanes[to][across];
    const start = lane === to ? pose : { [along]: to === "dock" ? -3.2 : HOME.x, [across]: own };
    const [far, way] = [Math.abs(point[along] - start[along]), Math.sign(point[along] - start[along])];
    const begins = Math.abs(start[across] - own) > 0.1;
    const ends = Math.abs(point[across] - own) > 0.1;
    if (aside === 0 || to === "aisle" || far < SWAY * (begins + ends) + 0.05) {
      return [point];
    }
    return [
      ...(begins ? [{ [along]: start[along] + way * SWAY, [across]: own, sway: true }] : []),
      ...(ends ? [{ [along]: point[along] - way * SWAY, sway: false }] : []),
      { ...point, sway: ends },
    ];
  }
  /** Along the lanes to a point of `to`. */
  function travel(to, node, during = LOW, atEnd = during) {
    step(...out);
    out = [];
    if (lane === "park") {
      follow([{ z: -2.2 }, { x: PARKING - 0.8, z: lanes.cross.z, turn: EAST }], during);
      lane = "cross";
    }
    const { x = pose.x, z = pose.z } = lanes[to];
    follow([...(lane === to ? [] : ways[lane + " " + to]), ...inLane(to, { x, z, ...node })], during, atEnd);
    lane = to;
  }
  /** Turns into a place beside the lane. */
  function enter(place, h) {
    const { face, x, z } = place;
    const [sideX, sideZ] = [Math.round(Math.cos(face)), -Math.round(Math.sin(face))];
    const loaded = pose.load != null;
    const over = Math.max(HIGH, h + 0.15);
    const [before, stand] =
      place.lane === "dock"
        ? [
            { x: LANE - 0.2 * sideX, z: z + 0.55 },
            { x: LANE, z },
          ]
        : [
            { x: x - 0.55, z: CROSS - 0.2 * sideZ },
            { x, z: CROSS },
          ];
    travel(place.lane, before, LOW, loaded ? over : h);
    step({ go: [{ ...stand, turn: face }] }, { h });
    return (carries) => {
      const back = { go: [{ ...before, turn: lanes[place.lane].turn }] };
      out = carries ? [{ h: over }, back] : [back];
    };
  }
  const drop = { load: null };
  return {
    isHome: () => pose.x === home.x && pose.z === home.z && !out.length,
    /** Before a trip: how many forklifts there are, which decides where this one drives. */
    share(number) {
      aside = number > 1 ? (index % 2 ? ASIDE : -ASIDE) : 0;
      lanes = lanesOf(aside);
      ways = waysOf(lanes);
      deeper = number > 2 && index < 2 ? DEEPER : 0;
    },
    /** Seconds it waits before it goes home: one after the other, those deep in a truck last. */
    patience: () => (aside > 0 ? 40 : 0) + (deeper ? 80 : 0),
    save() {
      const before = { pose, lane, out };
      return () => ({ pose, lane, out } = before);
    },
    take: () => {
      const list = steps;
      steps = [];
      return list;
    },
    pose: () => pose,
    goHome() {
      if (home === HOME) {
        travel("aisle", { x: home.x });
        step({ h: 0 });
        return;
      }
      travel("cross", { x: PARKING - 0.8 });
      step({ go: [{ x: PARKING, z: -2.2, turn: SOUTH }, { z: home.z }], h: 0 });
      lane = "park";
    },
    /** A pallet from its place on the dock. */
    fromDock(place, load) {
      const leave = enter(place, place.y - 0.21);
      step({ load });
      leave(true);
    },
    toDock(place) {
      const leave = enter(place, place.y - 0.21);
      step(drop);
      leave(false);
    },
    toGoods(m, k) {
      const { x, y } = goodsSpot(m, k);
      if (m === 4) {
        travel("aisle", { x: GOODS[4].x + FORKS });
        step({ turn: WEST, h: y - 0.09 }, { z: GOODS[4].z }, { h: y - 0.21 }, drop);
        out = [{ z: AISLE }, { turn: EAST, h: 0 }];
        return;
      }
      const leave = enter(
        { lane: "cross", x, z: GOODS[m].z, face: GOODS[m].z < CROSS ? NORTH : SOUTH },
        y - 0.21,
      );
      step(drop);
      leave(false);
    },
    fromRack({ x, h }, load) {
      travel("aisle", { x });
      step(...atRack({ x, h }).slice(1), { load });
      out = [{ h: h + 0.15 }, ...fromRack];
    },
    toRack({ x, h }) {
      travel("aisle", { x });
      step(...atRack({ x, h }).slice(1), { h }, drop);
      out = fromRack;
    },
    /** Bought vials stand with those of the filler. */
    toCrates(x) {
      travel("aisle", { x });
      step({ turn: SOUTH, h: 0.4 }, { z: -2.1 }, { h: 0.02 }, drop);
      out = [{ z: AISLE }, { turn: EAST, h: LOW }];
    },
    /** Bulk that was bought is pumped away next to the filler. */
    toPump() {
      travel("aisle", { x: 0.9 });
      step({ turn: WEST, h: 0.02 }, drop);
      out = [{ turn: EAST, h: LOW }];
    },
    /** Into the truck; `waits` if it is still on its way to the door. */
    toTruck(waits) {
      if (waits) {
        travel("dock", { z: GATE }, LOW, 0.7);
        steps.at(-1).mark = "door";
      }
      travel("dock", { z: IN_TRUCK - deeper }, 0.7);
      step({ h: 0.55 }, drop);
    },
    fromTruck(waits, load) {
      if (waits) {
        travel("dock", { z: GATE }, LOW, 0.5);
        steps.at(-1).mark = "door";
      }
      travel("dock", { z: IN_TRUCK - deeper }, LOW, 0.5);
      step({ load }, { h: 0.6 });
    },
  };
}

/** Fits a trip into the time from a to b. The marked moment is not before `ready`. */
function fit(keys, a, b, ready) {
  const total = keys.at(-1).t;
  const mark = keys.find((key) => key.mark)?.t;
  const early = mark && a + ((b - a) * mark) / total < ready;
  return early ? retimed(keys, [a, 0], [ready, mark], [b, total]) : retimed(keys, [a, 0], [b, total]);
}
/** The trip with other times: at each point [t, k] it is as far as the keyframes at k. */
function retimed(keys, ...points) {
  const timeOf = (k) => {
    const next = Math.max(
      1,
      points.findIndex(([, until]) => k <= until),
    );
    const [[t0, k0], [t1, k1]] = [points[next - 1], points[next]];
    return k1 > k0 ? t0 + ((t1 - t0) * (k - k0)) / (k1 - k0) : t1;
  };
  return {
    from: points[0][0],
    to: points.at(-1)[0],
    keys: keys.map((key) => ({ ...key, t: timeOf(key.t) })),
  };
}

const APART = 1.2; // the middles of two forklifts should not be closer
/** How much a trip runs into others: 0 if it keeps clear of them. It stops counting at `most`. */
function clash(trip, others, most = Infinity) {
  let total = 0;
  for (let k = 1; k <= 30 && total < most; k++) {
    const t = trip.from + ((trip.to - trip.from) * k) / 30 - 0.01;
    const { x, z } = liftAt([trip], t);
    for (const other of others) {
      const at = liftAt(other.trips, t, other.home);
      total += Math.max(0, APART - Math.hypot(x - at.x, z - at.z)) ** 2;
    }
  }
  return total;
}
/**
 * A trip that gives way: it starts later, or takes its goods sooner or later. `others` are the forklifts
 * that have begun a move by then; nobody can know yet what the rest will do. `haste` is how much faster
 * than its usual pace it drives as it is.
 */
function giveWay(trip, others, haste) {
  const { from: a, to: b, keys } = trip;
  let best = { trip, cost: others.length ? clash(trip, others) : 9 };
  if (best.cost < 0.05 || keys.some(({ mark }) => mark)) {
    return best.trip;
  }
  const taken = keys.find(({ load }) => load).t;
  for (const wait of [0, 0.08, 0.16, 0.24, 0.32, 0.4]) {
    for (const pick of [0.28, 0.35, 0.42, 0.49, 0.56, 0.63, 0.7, 0.77]) {
      const [start, middle] = [a + wait * (b - a), a + pick * (b - a)];
      const faster = Math.max((taken - a) / (middle - start), (b - taken) / (b - middle));
      if (middle <= start || haste * faster > Math.max(1.3, haste)) {
        continue; // it would have to race
      }
      const points = [
        [a, a],
        [start, a + 1e-6],
        [middle, taken],
        [b, b],
      ];
      const other = retimed(keys, ...points);
      other.keys.unshift({ ...keys[0], t: a });
      const cost =
        clash(other, others, best.cost) +
        (others.length ? 0.1 * wait : pick) +
        (others.length ? (0.1 * Math.abs(middle - taken)) / (b - a) : wait);
      if (cost < best.cost - 1e-6) {
        best = { trip: other, cost };
      }
    }
  }
  return best.trip;
}

/**
 * The place each pallet gets on the dock: the free one nearest to the door, but not opposite to one that
 * another forklift is bringing.
 */
function planPallets(moves, lanes) {
  const pallets = new Map();
  const places = []; // per place, the pallet that has it
  const rowOf = (index) => Math.floor((index % 8) / 2);
  for (const move of moves) {
    if (move.to === "Dock") {
      const { pno: no, m, q, sales, b } = move;
      const isFree = (index) => index < lanes && !(places[index]?.freed > move.a);
      const coming = places.filter(({ from }) => from > move.a + 1).map((other) => rowOf(other.index));
      const free = Array.from({ length: lanes }, (_, index) => index).filter(isFree);
      const index = free.find((other) => !coming.includes(rowOf(other))) ?? free[0];
      const pallet = { no, m, q, sales, index, from: b, until: Infinity, freed: Infinity };
      places[index] = pallet;
      pallets.set(no, pallet);
    } else if (move.from === "Dock") {
      pallets.get(move.pno).freed = move.a; // the engine gives its place away now
    }
  }
  return pallets;
}

/** The steps of a move, from wherever the forklift is. `waits`: the truck is still on its way. */
function addTrip(driver, move, { des, config, pallets, waits }) {
  const { m, q, from, to, a, b, pno, sales, order } = move;
  const load = { kind: "goods", m, q, move: move.no, pno, sales, order };
  const before = b - 1e-3;
  if (from === "Store") {
    driver.fromRack(rackPlace(des, m, des.stockAt(m, a)), load);
    driver.toDock(dockPlace(pallets.get(pno).index));
  } else if (from === "Dock") {
    driver.fromDock(dockPlace(pallets.get(pno).index), load);
    driver.toTruck(waits);
  } else {
    driver.fromTruck(waits, load);
    const share = des.stockAt(m, before) / des.limit[m];
    if (MATERIALS[m].finished) {
      driver.toRack(rackPlace(des, m, des.stockAt(m, before)));
    } else if (GOODS[m]) {
      const loads = Math.ceil(des.stockAt(m, before) / loadSize(m, config) - 1e-8);
      driver.toGoods(m, Math.min(GOODS[m].most - 1, loads));
    } else if (MATERIALS[m].level === 1) {
      driver.toCrates(m === 1 ? 1.32 + 1.45 * Math.min(1, Math.floor(2 * share)) : 4.22);
    } else {
      driver.toPump();
    }
  }
}

/**
 * All trips of all forklifts, the pallets on the dock and the trucks. `picks` are the packs of the
 * robot: when nothing else is to do, the first forklift takes them to the rack as in every plant.
 */
export function planDock(des, picks, config) {
  const { moves } = des;
  const yard = planYard(des);
  const pallets = planPallets(moves, config.site.lanes);
  const picked = []; // { m, q, a, t }: booked out of the stock at a, taken from the rack at t
  const taken = []; // { t, total }: packs that have left the robot's pallet
  let total = 0;
  const lifts = HOMES.map((home, index) => ({
    home,
    trips: [],
    driver: createDriver(home, index),
    free: 0, // when it has done its last trip
  }));
  const add = (lift, trip) => {
    lift.trips.push(trip);
    lift.free = trip.to;
  };
  /** Goes home, and with the first forklift brings full pallets from the robot to the rack. */
  function rest(lift, until) {
    const { driver } = lift;
    if (!driver.isHome()) {
      const from = driver.pose();
      const undo = driver.save();
      driver.goHome();
      const keys = drive(lift.free + driver.patience(), driver.take(), from);
      if (keys.at(-1).t > until) {
        undo(); // it waits where it is, the next trip begins soon
        return;
      }
      add(lift, { from: keys[0].t, to: keys.at(-1).t, keys });
    }
    while (lift === lifts[0] && total + BATCH <= picks.length) {
      const start = Math.max(lift.free, picks[total + BATCH - 1].placed);
      const probe = putAway(start, [], { x: BAYS[2], h: 1.28 });
      if (probe.at(-1).t > until) {
        return;
      }
      const grab = probe[2].t;
      const packs = picks.slice(total, count(picks, grab, "placed")).map((pick) => pick.m);
      const { m } = picks[total]; // a mixed pallet goes to the place of its first pack
      const same = packs.filter((other) => other === m).length;
      const keys = putAway(start, packs, rackPlace(des, m, des.stockAt(m, start) - same));
      add(lift, { from: start, to: keys.at(-1).t, keys });
      total += packs.length;
      taken.push({ t: grab, total });
    }
  }
  for (const move of moves) {
    const lift = lifts[move.lift];
    const { driver } = lift;
    rest(lift, move.a);
    const number = des.siteAt(move.a).lifts.length;
    driver.share(number);
    const truck = move.to === "Dock" ? null : move.from === "Dock" ? move.to : move.from;
    const ready = truck ? yard.readyAt(truck, move.a) : move.a;
    const from = driver.pose();
    addTrip(driver, move, { des, config, pallets, waits: ready > move.a + 1 });
    const others = lifts.filter((other) => other !== lift && other.free > move.a);
    const keys = drive(0, driver.take(), from);
    const haste = keys.at(-1).t / (move.b - move.a);
    const fitted = fit(keys, move.a, move.b, ready);
    const trip = number > 1 ? giveWay(fitted, others, haste) : fitted;
    const loaded = trip.keys.find(({ load }) => load);
    if (move.from === "Store") {
      picked.push({ m: move.m, q: move.q, a: move.a, t: loaded.t });
    } else if (move.from === "Dock") {
      pallets.get(move.pno).until = loaded.t;
    }
    add(lift, trip);
  }
  lifts.forEach((lift) => rest(lift, Infinity));
  const list = [...pallets.values()].map((pallet) => ({ ...pallet, place: dockPlace(pallet.index) }));
  return { yard, pallets: list, picked, taken, lifts: lifts.map(({ home, trips }) => ({ home, trips })) };
}

/** What stands or drives around the dock at a moment. `lifts` says how many forklifts there are. */
export function dockAt({ yard, pallets, lifts }, time, number) {
  return {
    lifts: lifts.slice(0, number).map(({ home, trips }) => liftAt(trips, time, home)),
    pallets: pallets.filter(({ from, until }) => from <= time && time < until),
    trucks: trucksAt(yard, time),
  };
}
/** Packs of a product that are sold but have not left the rack yet: the forklift is on its way. */
export const notPicked = ({ picked }, m, time) =>
  picked.reduce((all, { m: of, q, a, t }) => (of === m && a <= time && time < t ? all + q : all), 0);
