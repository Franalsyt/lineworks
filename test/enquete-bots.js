// Players for the tests of the investigation. They get what a player sees, and nothing of the answer.
import { LINE_NAMES } from "../src/engine/catalog.js";
import { countedBy, recipesOf } from "../src/engine/hidden.js";
import { finding } from "../src/enquete/checks.js";
import { levelOf } from "../src/enquete/draw.js";

const LINES = LINE_NAMES.map((_, line) => line);
const TRACES = [
  [/simply gone/, "gone"],
  [/tracks lead/, "place"],
  [/seals are whole/, "fewer"],
];

/**
 * Looks for what cannot be true in the records. A line waits for a material that the books say is there: count it. The
 * customer waits for packs that the books say are there: count them. Neither? Then a line made less in its busy hours
 * than its standard: take the time.
 */
export function detective(theCase) {
  const { run, now, today, first, level } = theCase;
  const { config } = run;
  const clues = [];
  const add = (id, weight) => clues.push({ id, weight });
  for (const line of LINES) {
    const recipes = recipesOf(config, line);
    const waited = new Map();
    for (let d = 0; d <= today; d++) {
      for (const [key, hours] of Object.entries(run.snap[d].lines[line].idleCause)) {
        const m = Number(key);
        const need = Math.max(
          ...recipes.flatMap(({ op, bom }) => bom.map((one) => (one.m === m ? one.q * op.rate : 0))),
        );
        // Seen with the slider: what the system believed all through that day, in hours of work for the line.
        const believed = need
          ? Math.min(...[7, 12, 18].map((hour) => run.des.bookedAt(m, d * 86400 + hour * 3600))) / need
          : 0;
        waited.set(m, (waited.get(m) ?? 0) + Math.min(hours, believed));
      }
    }
    waited.forEach((hours, m) => hours > 0.5 && add("count:" + m, hours));
    const work = run.snap.slice(0, today + 1).map(({ lines }) => lines[line]);
    const [busy, done] = ["used", "done"].map((key) => work.reduce((all, one) => all + one[key], 0));
    const share = done / (busy * Math.max(...recipes.map(({ op }) => op.rate)));
    // The counter on the line against the log, evening by evening.
    const counted = work.reduce((all, _, d) => all + countedBy(run, line, (d + 1) * 86400 - 1), 0);
    if (counted < 0.95 * done) {
      add("count:" + [2, 1, 0, 0][line], 900 * (1 - counted / done));
    }
    add("time:" + line, busy > 5 ? 0.4 * (1 - share) : 0);
  }
  first.forEach(({ m, late }) => run.des.bookedAt(m, now) > 0.3 * late && add("count:" + m, 1000));
  const ideas = [...new Set(clues.sort((a, b) => b.weight - a.weight).map(({ id }) => id))];
  const isLarge = (id) => {
    const [kind, key] = id.split(":");
    const { text, odd } = finding(theCase, id);
    if (!odd) {
      return false;
    }
    const [a, b] = (text.match(/\d[\d,.]*\d|\d/g) ?? []).map((one) => Number(one.replaceAll(",", "")));
    return kind === "time" || kind === "weigh"
      ? Math.abs(a - b) > 0.1 * Math.max(a, b) || kind === "weigh"
      : Math.abs(a - b) > 0.08 * Math.max(a, b) && key != null;
  };
  let left = levelOf(level).checks;
  let answer = null;
  const checks = [];
  while (left > 0 && ideas.length && !answer) {
    const id = ideas.shift();
    left--;
    checks.push(id);
    if (!isLarge(id)) {
      continue;
    }
    const [kind, key] = id.split(":");
    if (kind === "time") {
      answer = { place: "line:" + key, how: "slow" };
    } else if (kind === "weigh") {
      answer = { place: "line:" + key, how: "more" };
    } else {
      const { text } = finding(theCase, id);
      const how = TRACES.find(([words]) => words.test(text))?.[1];
      if (/the line confirmed/.test(text)) {
        answer = {
          place:
            "line:" + LINES.find((one) => recipesOf(config, one).some(({ made }) => made === Number(key))),
          how: "over",
        };
      } else if (how) {
        answer = { place: "store:" + key, how };
      } else {
        // A line took it: the one that uses this material.
        const line = LINES.find((one) =>
          recipesOf(config, one).some(({ bom }) => bom.some(({ m }) => m === Number(key))),
        );
        answer = { place: "line:" + line, how: "more" };
      }
    }
  }
  return { ...answer, checks };
}
