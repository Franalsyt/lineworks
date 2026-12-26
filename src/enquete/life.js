// The daily life of the plant in an investigation: people who fetch things before the shift, the beep of a scanner
// when something is booked by hand, the counters on the lines and the scale at the gate. All of it is there in every
// month, whether something is wrong or not. The player has to notice what does not fit. SPOILERS for a case.
import { LINE_NAMES, MATERIALS } from "../engine/catalog.js";
import { countedBy, unloadedShare } from "../engine/hidden.js";
import { dice, sum } from "../engine/util.js";
import { CLUE_SPOTS } from "../floor/clues.js";
import { CORRIDOR, DOORS, DOOR_IN, SMALL_TANK, STORE_SPOTS, WALL } from "../floor/places.js";
import { PEOPLE, whoOf } from "./causes.js";

const DAY = 86400;
const PACE = 0.06; // metres per second of the plant's clock, which runs fast
const LANE = CORRIDOR + 0.85; // where people walk in the corridor
const HANDLING = 45; // seconds at the store
const REST = 60; // seconds at the place where the box goes
const WHO = Object.keys(PEOPLE); // the first four work at the lines
const home = (person) => [DOORS[person] ?? -9.2, LANE];

/** From the corridor to the aisle, through the room with the tanks: its two doors, around the small tank. */
const THROUGH = [
  [-4.4, LANE],
  [-4.4, 1.9],
  [-3.6, 1.9],
  [-3.6, -1.7],
  [-4.6, -2.1],
  [-4.6, -3.1],
];
/** From the corridor to where somebody stands who takes something out of a store. */
function wayTo(m) {
  const [x, , z] = STORE_SPOTS[m];
  if (m === 2 || m === 8) {
    return [...THROUGH.slice(0, 2), [x, 1.9], [x, m === 8 ? SMALL_TANK.z + 1 : 0.1]];
  }
  return [...THROUGH, [x, -3.1], [x, z > -3 ? -2.75 : -3.75]];
}
const lengthOf = (path) => sum(path.slice(1), ([x, z], k) => Math.hypot(x - path[k][0], z - path[k][1]));

/** One errand: a walk to a store at `at`, and with a box to `to`, a place in the corridor. */
function errand(person, m, at, to, isScanned) {
  const there = [home(person), ...wayTo(m)];
  const back = [...wayTo(m).reverse(), [to, LANE]];
  const off = [[to, LANE], home(person)];
  const legs = [];
  let t = at - lengthOf(there) / PACE;
  for (const [path, hasBox, rest] of [
    [there, false, HANDLING],
    [back, true, REST],
    [off, false, 0],
  ]) {
    const walks = lengthOf(path) / PACE;
    legs.push({ path, hasBox, a: t, b: t + walks });
    t += walks + rest;
  }
  return { person, who: WHO[person], m, at, legs, from: legs[0].a, to: t, isScanned };
}

/**
 * The errands of a month. Everybody has some, at any store, and only some of the boxes need a scan: what is in the
 * others was never in stock. What somebody really takes away without a booking is one more of the same kind.
 */
export function errandsOf({ seed, clues, answer }) {
  const next = dice(seed, "errands");
  const pick = (list) => list[Math.floor(next() * list.length)];
  const ends = [...DOORS, -8.6, 8.6, ...clues.map(({ clue }) => CLUE_SPOTS[clue][0])];
  const errands = [];
  const taken = new Map(); // per day: who has something to do
  for (const { cause, day } of [answer, answer.side].filter(Boolean)) {
    if (cause.isCarried) {
      const person = WHO.indexOf(whoOf(cause));
      const to = CLUE_SPOTS[cause.clue][0];
      for (let d = day; d < 28; d++) {
        if (d % 7 < 5) {
          errands.push(errand(person, Number(cause.place.split(":")[1]), (d + 5 / 24) * DAY, to, false));
          taken.set(d, [...(taken.get(d) ?? []), person]);
        }
      }
    }
  }
  for (let d = 0; d < 28; d++) {
    for (let person = 0; person < WHO.length && d % 7 < 5; person++) {
      const [goes, minute, m, to, isScanned] = [next(), next(), next(), pick(ends), next() < 0.55];
      if (goes < 0.5 && !taken.get(d)?.includes(person)) {
        const at = (d + 5 / 24) * DAY + Math.round(20 * minute - 10) * 60;
        errands.push(errand(person, Math.floor(m * MATERIALS.length), at, to, isScanned));
      }
    }
  }
  return errands.sort((a, b) => a.from - b.from);
}

/** Where somebody on an errand is: { person, name, x, z, turn, step, hasBox }. */
function walkerAt({ person, who, legs }, time) {
  const leg = legs.findLast(({ a }) => a <= time) ?? legs[0];
  let left = Math.max(0, Math.min(time, leg.b) - leg.a) * PACE;
  const isStanding = time >= leg.b;
  let k = 0;
  const long = (i) => Math.hypot(leg.path[i + 1][0] - leg.path[i][0], leg.path[i + 1][1] - leg.path[i][1]);
  while (k < leg.path.length - 2 && left > long(k)) {
    left -= long(k++);
  }
  const [[x0, z0], [x1, z1]] = [leg.path[k], leg.path[k + 1]];
  const share = Math.min(1, left / (long(k) || 1));
  return {
    person,
    name: PEOPLE[who].name.split(",")[0],
    x: x0 + (x1 - x0) * share,
    z: z0 + (z1 - z0) * share,
    turn: Math.atan2(x1 - x0, z1 - z0),
    step: isStanding ? 0 : Math.sin((time - leg.a) * PACE * 11),
    hasBox: leg.hasBox,
  };
}

const BEEP = 200; // seconds of the plant's clock that a beep can be seen
/** Bookings that somebody makes with a scanner. A line books what it uses and makes by itself. */
const BY_HAND = /^(Purchase|Shipping notice|Stock transfer|Quality release|Shipped|Batch released)/;

/** Every scan of a month: [{ t, m }]. */
export const scansOf = ({ run }, errands) =>
  [
    ...run.des.events.filter(({ why, q }) => q && BY_HAND.test(why)).map(({ t, m }) => ({ t, m })),
    ...errands.filter(({ isScanned }) => isScanned).map(({ at, m }) => ({ t: at, m })),
  ].sort((a, b) => a.t - b.t);

/** Kilos: a litre, an empty vial, a carton. */
const WEIGHTS = { L: 1, vials: 0.012, pcs: 0.02 };
/** What the paper of a delivery says: { t, items: [{ m, q }], kilos }, and what the scale at the gate shows. */
export function deliveriesOf({ run, seed }) {
  return run.des.trucks
    .filter(({ kind }) => kind === "Inbound")
    .map(({ t, items }, k) => {
      const all = new Map();
      items.forEach(({ m, q }) => all.set(m, (all.get(m) ?? 0) + q));
      const goods = [...all].map(([m, q]) => ({ m, q }));
      const weigh = (share) => sum(goods, ({ m, q }) => q * share(m) * WEIGHTS[MATERIALS[m].unit]);
      const wobble = 1 + 0.02 * (dice(seed, "scale" + k)() - 0.5); // no scale is exact
      return {
        t,
        items: goods,
        kilos: weigh(() => 1),
        scale: weigh((m) => unloadedShare(run.config, m, t)) * wobble,
      };
    });
}
export const kilos = (value) => (value < 100 ? value.toFixed(1) : String(Math.round(value))) + " kg";

/** Everything of a month, as the plant asks for it: a function of the time. */
export function lifeOf(theCase) {
  const errands = errandsOf(theCase);
  const scans = scansOf(theCase, errands);
  const deliveries = deliveriesOf(theCase);
  const at = (time) => {
    const delivery = deliveries.find(({ t }) => time >= t - 600 && time < t + 300);
    return {
      people: errands.filter(({ from, to }) => from <= time && time < to).map((one) => walkerAt(one, time)),
      scans: [...new Set(scans.filter(({ t }) => t <= time && time < t + BEEP).map(({ m }) => m))],
      counters: LINE_NAMES.map((_, line) => Math.round(countedBy(theCase.run, line, time))),
      gate: delivery && {
        spot: [DOOR_IN, 2.9, WALL],
        text: `Paper: ${kilos(delivery.kilos)}\nScale: ${kilos(delivery.scale)}`,
      },
    };
  };
  return { at, errands, scans, deliveries };
}
