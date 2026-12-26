// Draws a case: one cause, three harmless things that look just as odd, and the day on which the hospital complains.
// Nothing here tells the player what was drawn. A draw is only kept if the customers feel it, if it can be followed
// from line to line, and if putting the records right still helps somebody.
import { firstDry, hitOrders, lateAfter } from "../engine/hidden.js";
import { prepareConfig } from "../engine/prepare.js";
import { createScenario } from "../engine/scenarios.js";
import { runFactory } from "../engine/simulate.js";
import { clone, dice } from "../engine/util.js";
import { CAUSES, PEOPLE } from "./causes.js";

const DAY = 86400;
export const MOST_CHECKS = 3;
const EVENING = 18 * 3600; // the truck has left
const [EARLIEST, LATEST] = [6, 21]; // days on which a complaint may come
const LETTER = 15; // late packs that make the hospital write
const TRIES = 15;
const CHOICES = 4; // customer orders to choose the next victim from

/** The plant of every case: "Batch and quality" with a plan that is on time as long as the floor does what it says. */
export function plantOf() {
  const config = createScenario(6);
  config.mats[0].ss = 100;
  config.mats[3].stock = 160; // less broth and fewer vials to begin with, so that a loss shows
  config.mats[4].stock = 1500;
  config.shifts[0].hours = config.shifts[1].hours = 10;
  return prepareConfig(config);
}

let twin;
/** The same month with nothing hidden. */
export const honestRun = () => (twin ??= runFactory(plantOf()));

function drawer(seed, key) {
  const next = dice(seed, key);
  const whole = (from, to) => from + Math.floor(next() * (to - from + 1));
  return { whole, pick: (list) => list[whole(0, list.length - 1)] };
}

/** One draw of a seed, or null if it makes no good case. */
export function tryCase(seed, attempt, only = null) {
  // The cause belongs to the seed, and only its size and day are drawn again. Else the causes that customers feel
  // at once would come up most of the time. After TRIES of them the next cause has its turn.
  const { whole, pick } = drawer(seed, "case" + attempt);
  const first = drawer(seed, "cause").whole(0, CAUSES.length - 1);
  const drawn = CAUSES[(first + Math.floor(attempt / TRIES)) % CAUSES.length];
  const cause = CAUSES.find(({ key }) => key === only) ?? drawn; // the tests ask for a certain one
  const { day, hidden, size } = cause.draw({ whole, pick });
  const config = Object.assign(clone(plantOf()), { hidden });
  const honest = honestRun();
  const run = runFactory(config);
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
  if (!straight && (!dry || dry.day > today || dry.day < day)) {
    return null;
  }
  const now = today * DAY + EVENING;
  const repaired = runFactory(Object.assign(clone(config), { hidden: { ...hidden, found: now + 1 } }));
  const [later, laterFound] = [run, repaired].map((one) => lateAfter(one, today));
  if (later - laterFound < 30) {
    return null;
  }
  const others = CAUSES.filter(({ clue }) => clue !== cause.clue);
  const decoys = [];
  while (decoys.length < 3) {
    const other = pick(others);
    // Two of the same person would give away that one of them is honest.
    if (!decoys.some(({ cause }) => cause.who === other.who)) {
      decoys.push({ key: other.key, day: whole(1, Math.max(1, today - 1)), cause: other });
    }
  }
  const says = Object.fromEntries(
    Object.entries(PEOPLE).map(([who, { says }]) => {
      const odd = decoys.find((decoy) => decoy.cause.who === who);
      return [who, cause.who === who ? cause.guilty : odd ? odd.cause.innocent : pick(says)];
    }),
  );
  return {
    seed,
    run,
    honest,
    now,
    today,
    first: hit.filter(({ d }) => d === today),
    choices: choices.map(({ id, m, d, q }) => ({ id, m, d, q })),
    clues: [{ key: cause.key, day }, ...decoys]
      .map(({ key, day }) => ({ day, ...pickClue(key) }))
      .sort((a, b) => a.clue.localeCompare(b.clue)), // the order says nothing
    says,
    /** Only for the end of the game. */
    answer: {
      cause,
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
}

const pickClue = (key) => {
  const { clue, look } = CAUSES.find((cause) => cause.key === key);
  return { clue, look };
};

/** Draws until a case is good. Between two draws the page can breathe. */
export async function makeCase(seed, pause = () => {}) {
  for (let attempt = 0; attempt < TRIES * CAUSES.length; attempt++) {
    const found = tryCase(seed, attempt);
    if (found) {
      return found;
    }
    await pause();
  }
  throw Error("No case found.");
}
