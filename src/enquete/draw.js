// Draws a case: one cause, harmless things that look just as odd, and the day on which the hospital complains. On the
// hardest level a second cause is real as well, but too small for any customer to feel.
// Nothing here tells the player what was drawn. A draw is only kept if the customers feel it, if it can be followed
// from line to line, and if putting the records right still helps somebody.
import { firstDry, halfHourOf, hitOrders, lateAfter } from "../engine/hidden.js";
import { prepareConfig } from "../engine/prepare.js";
import { runFactory } from "../engine/simulate.js";
import { clone, dice } from "../engine/util.js";
import { CAUSES, PEOPLE, THINGS, whoOf } from "./causes.js";
import { monthOf, openingOf } from "./months.js";
import { openingFor } from "./openings.js";

const DAY = 86400;
/** `things` are the odd things on the floor. Only the first level promises that one of them has to do with it. */
export const LEVELS = {
  apprentice: {
    name: "Apprentice",
    things: 3,
    checks: 4,
    isSeen: true,
    text: "4 checks, 3 odd things, and one of them matters.",
  },
  planner: {
    name: "Planner",
    things: 4,
    checks: 3,
    text: "3 checks, 4 odd things, and perhaps none of them matters.",
  },
  detective: {
    name: "Detective",
    things: 4,
    checks: 3,
    hasSide: true,
    text: "As Planner, and a second gap is real but too small to matter.",
  },
};
export const levelOf = (key) => LEVELS[key] ?? LEVELS.planner;
const EVENING = 18 * 3600; // the truck has left
const [EARLIEST, LATEST] = [6, 21]; // days on which a complaint may come
const LETTER = 15; // late packs that make the hospital write
const TRIES = 8;
const SIDES = 4; // second gaps tried for one case
const CHOICES = 4; // customer orders to choose the next victim from

/** The plant of every case: "Batch and quality" with a plan that is on time as long as the floor does what it says. */
export function plantOf(month = "usual") {
  const config = openingOf(month);
  config.mats[0].ss = 100;
  config.mats[3].stock = 160; // less broth and fewer vials to begin with, so that a loss shows
  config.mats[4].stock = 1500;
  config.shifts[0].hours = config.shifts[1].hours = 10;
  return prepareConfig(config);
}

const twins = {};
/** The same month with nothing hidden. */
export const honestRun = (month = "usual") => (twins[month] ??= runFactory(plantOf(month)));

function drawer(seed, key) {
  const next = dice(seed, key);
  const whole = (from, to) => from + Math.floor(next() * (to - from + 1));
  return { whole, pick: (list) => list[whole(0, list.length - 1)] };
}

/** The same habit, but so small that the stores can take it. */
const faint = ({ losses, doses, paces, shorts, claims }) => ({
  losses: losses?.map((one) => ({ ...one, q: Math.max(1, Math.round(one.q * 0.02)) })),
  doses: doses?.map((one) => ({ ...one, factor: 1 + Math.max(1, Math.round((one.factor - 1) * 6)) / 100 })),
  paces: paces?.map((one) => ({ ...one, factor: 0.95 })),
  shorts: shorts?.map((one) => ({ ...one, factor: 0.97 })),
  claims: claims?.map((one) => ({ ...one, factor: 0.97 })),
});
const KINDS = ["losses", "doses", "paces", "shorts", "claims"];
const together = (one, other) =>
  Object.fromEntries(KINDS.map((kind) => [kind, [...(one[kind] ?? []), ...(other[kind] ?? [])]]));
/** The stores and lines that something hidden touches. */
const touched = (hidden) => [
  ...new Set(
    KINDS.flatMap((kind) =>
      (hidden[kind] ?? []).flatMap(({ m, line }) => [
        m != null && "store:" + m,
        line != null && "line:" + line,
      ]),
    ).filter(Boolean),
  ),
];

/** One draw of a seed, or null if it makes no good case. */
export function tryCase(seed, attempt, only = null, level = "planner") {
  const { things, isSeen, hasSide } = levelOf(level);
  const causes = CAUSES.filter(({ clue }) => clue || !isSeen);
  // The cause belongs to the seed, and only its size and day are drawn again. Else the causes that customers feel
  // at once would come up most of the time. After TRIES of them the next cause has its turn.
  const { whole, pick } = drawer(seed, "case" + attempt);
  const first = drawer(seed, "cause").whole(0, causes.length - 1);
  const drawn = causes[(first + Math.floor(attempt / TRIES)) % causes.length];
  const cause = CAUSES.find(({ key }) => key === only) ?? drawn; // the tests ask for a certain one
  const { day, hidden, size } = cause.draw({ whole, pick });
  const month = monthOf(seed);
  const honest = honestRun(month);
  const play = (hidden) => runFactory(Object.assign(clone(plantOf(month)), { hidden }));
  const run = play(hidden);
  const hit = hitOrders(run, honest);
  // A few late packs are bad luck, and nobody writes a letter about them.
  const today = hit.find(({ more }) => more >= LETTER)?.d;
  if (today == null || today < EARLIEST || today > LATEST) {
    return null;
  }
  // Who is late next, if nobody does anything. The answer has to be one of the orders the player can choose.
  const choices = run.sales.filter(({ d }) => d > today).slice(0, CHOICES);
  const next = choices.find(({ late = 0 }) => late >= 5);
  if (!next || !hit.some(({ id }) => id === next.id)) {
    return null;
  }
  const straight = !cause.stops.length; // nothing between that store and the customer
  const dry = firstDry(run, honest, cause.stops);
  // The line right after the gap must be the first that stands still. If another one is, the log keeps quiet about a line
  // that had no order to wait with, and two answers would be right.
  const isClear =
    straight || (dry && dry.lines[0] === cause.stops[0][0] && dry.day <= today && dry.day >= day);
  if (!isClear) {
    return null;
  }
  const now = today * DAY + EVENING;
  const repaired = play({ ...hidden, found: now + 1 });
  const [later, laterFound] = [run, repaired].map((one) => lateAfter(one, today));
  if (later - laterFound < 30) {
    return null;
  }
  const who = whoOf(cause);
  // A second gap, on the hardest level: real, somewhere else, by somebody else, and felt by no customer.
  let side = null;
  let shown = run;
  for (let k = 0; hasSide && !side; k++) {
    if (k === SIDES) {
      return null;
    }
    const places = touched(hidden);
    const other = pick(CAUSES.filter((one) => one.clue && one.clue !== cause.clue && whoOf(one) !== who));
    const drawn = other.draw({ whole, pick });
    const small = faint(drawn.hidden);
    if (touched(small).some((place) => places.includes(place))) {
      continue;
    }
    // The case must be the same with it as without it.
    const both = play(together(hidden, small));
    const [here, there] = [run, both].map((one) => [
      hitOrders(one, honest).map(({ id }) => id),
      straight ? null : firstDry(one, honest, cause.stops),
    ]);
    // And it must look as small as it is: whoever counts there should not think that this is it.
    const [gaps, usual] = [both, run].map((one) =>
      one.config.mats.map((_, m) => one.des.bookedAt(m, now) - one.des.stockAt(m, now)),
    );
    const isSmall = gaps.every((gap, m) => gap - usual[m] <= halfHourOf(both.config, m));
    if (isSmall && JSON.stringify(here) === JSON.stringify(there)) {
      side = { cause: other, day: drawn.day, hidden: small };
      shown = both;
    }
  }
  const clues = [
    { clue: cause.clue, day },
    { clue: side?.cause.clue, day: side?.day },
  ].filter(({ clue }) => clue);
  const says = { [who]: cause.guilty };
  if (side) {
    says[whoOf(side.cause)] = side.cause.guilty;
  }
  const taken = side ? [whoOf(side.cause)] : [];
  while (clues.length < things) {
    const clue = pick(Object.keys(THINGS).filter((key) => clues.every((one) => one.clue !== key)));
    const { who: owner, innocent } = THINGS[clue];
    // Two of the same person would give away that one of them is honest.
    if (!taken.includes(owner)) {
      taken.push(owner);
      clues.push({ clue, day: whole(1, Math.max(1, today - 1)) });
      says[owner] ??= pick(innocent);
    }
  }
  for (const [key, person] of Object.entries(PEOPLE)) {
    says[key] ??= pick(person.says);
  }
  const found = {
    seed,
    level,
    month,
    run: shown,
    honest,
    now,
    today,
    first: hitOrders(shown, honest).filter(({ d }) => d === today),
    choices: choices.map(({ id, m, d, q }) => ({ id, m, d, q })),
    clues: clues
      .map(({ clue, day }) => ({ clue, day, look: THINGS[clue].look }))
      .sort((a, b) => a.clue.localeCompare(b.clue)), // the order says nothing
    says,
    /** Only for the end of the game. */
    answer: {
      cause,
      side,
      day,
      size,
      place: cause.place,
      how: cause.how,
      dry: straight ? { lines: [], day } : dry,
      next: next.id,
      later,
      laterFound,
      hit,
    },
  };
  return { ...found, opening: openingFor(found) };
}

/**
 * What an evening allows: { most, isFree(id), silent }. `mood` is what came of the last reports, see adler.js. The
 * night guard's count and people who have time or trust you cost no check.
 */
export function eveningOf({ level, opening: { kind, place } }, { more, silent, open }) {
  const most = levelOf(level).checks + more - (kind === "short" ? 1 : 0);
  const isTalking = (who) => !silent.includes(who) && (kind === "short" || open.includes(who));
  return {
    most: Math.max(2, Math.min(5, most)),
    silent,
    isFree: (id) =>
      id.startsWith("ask:")
        ? isTalking(id.slice(4))
        : kind === "guard" && id === place.replace("store", "count"),
  };
}
/** The checks that somebody still has. */
export const checksLeft = ({ most, isFree }, checks) => most - checks.filter((id) => !isFree(id)).length;

/** So many draws of a seed there are. */
export const ATTEMPTS = TRIES * CAUSES.length;

/** Draws until a case is good. Between two draws the page can breathe, and stop it. */
export async function makeCase(seed, pause = () => {}, level = "planner", isOff = () => false) {
  for (let attempt = 0; attempt < ATTEMPTS && !isOff(); attempt++) {
    const found = tryCase(seed, attempt, null, level);
    if (found) {
      return found;
    }
    await pause();
  }
  throw Error("No case found.");
}

/** A case as plain data, to send it from a worker to the page. The two runs are played again there. */
export function packCase({ run, honest: _, answer, ...rest }) {
  const { cause, side } = answer;
  const named = { ...answer, cause: cause.key, side: side && { ...side, cause: side.cause.key } };
  return { ...rest, answer: named, hidden: run.config.hidden };
}
export function unpackCase({ hidden, answer, ...rest }) {
  const causeOf = (name) => CAUSES.find(({ key }) => key === name);
  const { cause, side } = answer;
  return {
    ...rest,
    run: runFactory(Object.assign(clone(plantOf(rest.month)), { hidden })),
    honest: honestRun(rest.month),
    answer: { ...answer, cause: causeOf(cause), side: side && { ...side, cause: causeOf(side.cause) } },
  };
}
