import { MATERIALS } from "./catalog.js";
import { paired, verdict } from "./study.js";
import { clone, sum } from "./util.js";

/**
 * Is the best choice still the best if the plant starts almost the same? The lines, the crew and the dock
 * depend on each other so closely that a few packs more on day 1 can move the result by ten points. So one
 * run per choice can name the wrong one.
 */
const REACH = 10; // packs more or less

/** The opening data 20 times, each with a few finished packs more or fewer in stock on day 1. */
export function nearbyStarts(opening) {
  const m = MATERIALS.findIndex(({ finished }) => finished);
  const least = -Math.min(REACH, opening.mats[m].stock);
  return Array.from({ length: 2 * REACH + 1 }, (_, k) => least + k)
    .filter((packs) => packs)
    .map((packs) => {
      const copy = clone(opening);
      copy.mats[m].stock += packs;
      return copy;
    });
}

/**
 * What the choices did. cards: per choice the cards of all starts in the same order; the first choice is
 * "nothing". `starts` are the starts in which every choice could be played. Returns the choices with their
 * average, lowest and highest service and in how many starts they reach the goal, and the best one against
 * the second best: { best, second, pair, word }. null with fewer than two starts.
 */
export function compareNearby(choices, goal) {
  const starts = choices[0].cards.map((_, k) => k).filter((k) => choices.every(({ cards }) => cards[k]));
  if (starts.length < 2) {
    return null;
  }
  const rows = choices.map(({ name, cards }) => {
    const services = starts.map((k) => cards[k].service);
    const mean = (values) => sum(values, (value) => value) / values.length;
    return {
      name,
      services,
      service: mean(services),
      late: mean(starts.map((k) => cards[k].late)),
      low: Math.min(...services),
      high: Math.max(...services),
      reached: services.filter((service) => service >= goal).length,
    };
  });
  const [best, second] = [...rows].sort((a, b) => b.service - a.service);
  const pair = paired(best.services.map((service, k) => service - second.services[k]));
  return { count: starts.length, rows, best, second, pair, word: verdict("service", pair, second.service) };
}
