// The trucks of a plant with a dock: from the road to a place in the yard, to the door, and away.
// Everything follows from who stood at the door and when, so any moment can be shown at once.
import { DOOR_OUT, DOOR_SILL } from "./places.js";
import { EAST, NORTH, WEST, count, ease, wayOf } from "./ways.js";

const DAY = 86400;
/** The middle of the truck at the door; its open end looks into the plant. */
export const DOOR = { x: DOOR_OUT, z: DOOR_SILL - 2.42, turn: NORTH };
export const SLOTS = [0, 1, 2].map((k) => ({ x: DOOR.x - 2.82 - 2.5 * k, z: DOOR.z + 3.62, turn: NORTH })); // the yard, behind the wall
export const AWAY = 28; // out of sight, on the road
const [INWARD, ACROSS, OUTWARD] = [3.88, 3.28, 6.18].map((far) => DOOR.z - far); // z of the lanes on the yard
const CURVE = 2.5;

const ARRIVE = 240; // seconds from the road to a place
const CLEAR = 110; // seconds in which a truck makes the door free
const GAP = 70; // seconds between two trucks on the road
const ENTER = 130; // seconds from the yard to the free door

/** The ways between two places, one per gear: a truck stops where it changes from forward to back. */
function gearsOf(from, to) {
  const leave = (lane) => [
    { z: lane + CURVE },
    { x: from.x + CURVE, z: lane, turn: EAST }, // right, onto the lane
  ];
  const back = (lane, turn) => [
    { x: to.x, z: lane + CURVE, turn: NORTH },
    { z: to.z, turn: NORTH },
  ];
  if (!to) {
    return [wayOf(from, [...leave(OUTWARD), { x: AWAY }])];
  }
  if (!from) {
    const first = wayOf({ x: AWAY, z: INWARD, turn: WEST }, [{ x: to.x - CURVE }]);
    return [first, wayOf(first.end, back(INWARD))];
  }
  const first = wayOf(from, [...leave(ACROSS), ...(to.x > from.x ? [{ x: to.x + CURVE }] : [])]);
  const second = wayOf(first.end, [{ x: to.x + CURVE }, ...back(ACROSS)]);
  return [first, second];
}

/** One drive in a truck's day: which way it goes from `a` to `b`. */
function legOf(a, b, from, to) {
  const ways = gearsOf(from, to);
  const length = ways.reduce((total, way) => total + way.length, 0);
  let t = a;
  const gears = ways.map((way) => {
    const gear = { way, a: t, b: t + ((b - a) * way.length) / length };
    t = gear.b;
    return gear;
  });
  return { a, b, gears, to };
}

/** What visits the yard, from the lists of the engine: { no, kind, come, leave, stays at the door }. */
function visitsOf({ trucks, pickups, doors }) {
  const visits = pickups
    .filter(({ state }) => state === "Gone" || state === "Here")
    .map(({ no, come, leave }) => ({ no, kind: "Outbound", come, leave }));
  for (const { no, kind, in: come, out } of trucks) {
    if (kind !== "Outbound") {
      visits.push({ no, kind, come, leave: out });
    }
  }
  return visits.map((visit) => ({ ...visit, stays: doors.filter(({ no }) => no === visit.no) }));
}

/**
 * Plans every truck. The engine changes the truck at the door in no time. Here the first one drives off
 * at that moment and the next one is ready `CLEAR + ENTER` seconds later, or sooner if the first move is
 * short; `readyAt` tells the forklift. A truck that finds the door free is there on time.
 */
export function planYard(des) {
  const doors = des.doors;
  const ready = new Map(); // per stay at the door: when the truck stands there
  const entry = new Map(); // ... and when it begins to drive in
  const all = visitsOf(des);
  const comes = new Map(all.map(({ no, come }) => [no, come]));
  doors.forEach((stay, k) => {
    const before = doors[k - 1]?.b ?? -Infinity;
    const first = des.moves.find(({ a, from, to }) => a >= stay.a && (from === stay.no || to === stay.no));
    const most = 0.6 * (first ? first.b - first.a : 600);
    const free = stay.a - before; // for so long nobody stood there
    if (stay.a > comes.get(stay.no) + 1 && free > 1) {
      // It waited in the yard for a place in the store. Nobody knew before that there would be one.
      const cleared = Math.min(stay.a + most / 2, Math.max(stay.a, before + CLEAR - 25));
      entry.set(stay, cleared);
      ready.set(stay, Math.min(stay.a + most, cleared + ENTER));
    } else if (free >= CLEAR + ENTER) {
      ready.set(stay, stay.a);
      entry.set(stay, stay.a - Math.min(ARRIVE, free - CLEAR));
    } else {
      const share = Math.min(1, (most + free) / (CLEAR + ENTER));
      ready.set(stay, Math.max(stay.a, before + share * (CLEAR + ENTER)));
      entry.set(stay, before + share * (CLEAR - 25));
    }
  });
  const taken = SLOTS.map(() => -Infinity); // until when
  /** A place in the yard from a to b, or undefined if there is none: then the truck waits on the road. */
  const place = (a, b) => {
    const free = taken.findIndex((until) => until <= a);
    if (free >= 0) {
      taken[free] = b + 60;
    }
    return SLOTS[free];
  };
  const visits = all.sort((a, b) => a.come - b.come).map((visit) => ({ ...visit, legs: [] }));
  // In order of time, so that places in the yard go to who comes first.
  const stops = visits.flatMap((visit, order) => {
    const { come, leave, stays } = visit;
    const list = stays.map((stay) => ({ visit, order, at: DOOR, a: entry.get(stay), stay, until: stay.b }));
    const early = !stays.length || stays[0].a > come + 1;
    const waits = early ? [{ visit, order, a: come - ARRIVE, until: stays[0] ? list[0].a : leave }] : [];
    stays.forEach((stay, k) => {
      const next = list[k + 1];
      if (next || (stay.b ?? Infinity) < leave - 1) {
        waits.push({ visit, order, a: stay.b, until: next?.a ?? leave });
      }
    });
    return [...list, ...waits];
  });
  // Of two that come at once, the one that goes on to the yard drives ahead.
  stops.sort((x, y) => x.a - y.a || !!y.stay - !!x.stay || x.order - y.order);
  let last = -Infinity; // trucks come one behind the other
  for (const { visit, at, a, stay, until } of stops) {
    const { legs, leave } = visit;
    const from = legs.at(-1)?.to ?? null;
    const to = at ?? place(a, until ?? Infinity) ?? null;
    const isNew = !from && to;
    const start = isNew && !stay ? Math.min(a, visit.come - ARRIVE) : a;
    const lead = isNew && start < last + GAP && !stay ? Math.max(0, start - last) + GAP : 0;
    if (from || to) {
      const end = stay ? ready.get(stay) : isNew ? visit.come : a + CLEAR + ENTER / 2;
      legs.push(legOf(start - lead, Math.max(end - lead, start - lead + 1), from, to));
      last = isNew ? start - lead : last;
    }
    if (to && (until ?? Infinity) >= leave - 1 && leave < Infinity) {
      legs.push(legOf(leave, leave + CLEAR + ENTER / 2, to, null));
    }
  }
  return {
    visits,
    /** When the truck of a move stands at the door. */
    readyAt(no, time) {
      const stay = doors.findLast((other) => other.no === no && other.a <= time + 1e-3);
      return stay ? ready.get(stay) : time;
    },
  };
}

/** The trucks in sight: { no, kind, x, z, turn, moves, place: "door", "yard" or null on the way }. */
export function trucksAt({ visits }, time) {
  return visits.flatMap(({ no, kind, legs }) => {
    const leg = legs[count(legs, time, "a") - 1];
    if (!leg || (time >= leg.b && !leg.to)) {
      return [];
    }
    if (time >= leg.b) {
      return [{ no, kind, ...leg.to, moves: false, place: leg.to === DOOR ? "door" : "yard" }];
    }
    const { way, a, b } = leg.gears[count(leg.gears, time, "a") - 1];
    return [{ no, kind, ...way.at(ease(Math.min(1, (time - a) / (b - a)))), moves: true, place: null }];
  });
}

/** The regular truck of a day that did not come, from its hour until the site closes. */
export function missedAt({ pickups }, time, closes) {
  const day = Math.floor(time / DAY);
  return pickups.find(
    ({ d, state, come }) => d === day && state === "Missed" && come <= time && time < day * DAY + closes,
  );
}
