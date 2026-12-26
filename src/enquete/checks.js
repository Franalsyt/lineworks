// What the player finds out: the places, the checks that cost one of the few there are, and the verdict at the end.
// Nothing here knows the cause but `verdict` and `story`, which are only asked after the accusation.
import { LINE_NAMES, MATERIALS, ONE } from "../engine/catalog.js";
import { measured, timed } from "../engine/hidden.js";
import { formatNumber } from "../engine/util.js";
import { PEOPLE } from "./causes.js";

export const LINES = LINE_NAMES.map((_, line) => "line:" + line);
export const STORES = MATERIALS.map((_, m) => "store:" + m);
const numberOf = (place) => Number(place.split(":")[1]);
export const isLine = (place) => place.startsWith("line");

/** What is bought by the litre keeps its name: "Antibiotic broths" is no word. */
export const storeName = (m) => {
  const { store, name, unit } = MATERIALS[m];
  return store ?? (unit === "L" ? name : name + "s");
};
export const placeName = (place) =>
  isLine(place) ? LINE_NAMES[numberOf(place)] : storeName(numberOf(place));

const tidy = (value) => formatNumber(Math.round(value * 1000) / 1000);
export const amount = (m, qty) => {
  const { unit } = MATERIALS[m];
  return tidy(qty) + " " + (qty === 1 ? (ONE[unit] ?? unit) : unit);
};
/** "1.25 empty vials" for what goes into one piece. */
const dose = (m, qty) =>
  MATERIALS[m].unit === "g" || MATERIALS[m].unit === "L"
    ? amount(m, qty) + " of " + MATERIALS[m].name.toLowerCase()
    : tidy(qty) + " × " + MATERIALS[m].name.toLowerCase();
const pieceOf = (m) => (MATERIALS[m].unit === "g" ? "gram" : MATERIALS[m].unit === "vials" ? "vial" : "pack");

/** The person who knows a place. */
export const personAt = (place) => Object.keys(PEOPLE).find((who) => PEOPLE[who].at === place) ?? "magda";

/** The checks at a place: [id, what the button says]. */
export function checksAt(place) {
  const who = personAt(place);
  const ask = ["ask:" + who, "Ask " + PEOPLE[who].name.split(",")[0]];
  return isLine(place)
    ? [
        ["time:" + numberOf(place), "Take the time"],
        ["weigh:" + numberOf(place), "Measure what goes in"],
        ask,
      ]
    : [["count:" + numberOf(place), "Count it"], ask];
}

/** The result of a check tonight: { title, text, odd }. `odd` is a difference to the records, not a guess. */
export function finding({ run, now, says }, id) {
  const [kind, key] = id.split(":");
  if (kind === "ask") {
    return { title: PEOPLE[key].name, text: "“" + says[key] + "”", odd: null };
  }
  const number = Number(key);
  if (kind === "count") {
    const [booked, real] = [run.des.bookedAt(number, now), run.des.stockAt(number, now)].map(Math.round);
    const gap = booked - real;
    return {
      title: placeName("store:" + key) + ", counted",
      text:
        `Booked ${amount(number, booked)}, counted ${amount(number, real)}. ` +
        (gap
          ? `${amount(number, Math.abs(gap))} ${gap > 0 ? "are missing" : "too many"}.`
          : "The books are right."),
      odd: gap !== 0,
    };
  }
  const line = number;
  if (kind === "time") {
    const results = timed(run.config, line, now);
    return {
      title: LINE_NAMES[line] + ", timed",
      text: results
        .map(
          ({ made, standard, real }) =>
            `${MATERIALS[made].name}: ${amount(made, Math.round(real))} an hour, the standard is ${tidy(standard)}.`,
        )
        .join(" "),
      odd: results.some(({ standard, real }) => standard !== real),
    };
  }
  const results = measured(run.config, line, now);
  const odd = results.filter(({ recipe, real }) => recipe !== real);
  return {
    title: LINE_NAMES[line] + ", measured",
    text: odd.length
      ? odd
          .map(
            ({ made, m, recipe, real }) =>
              `One ${pieceOf(made)} of ${MATERIALS[made].medicine.toLowerCase()} takes ${dose(m, real)}. The recipe says ${tidy(recipe)}.`,
          )
          .join(" ")
      : "Everything goes in as the recipe says.",
    odd: odd.length > 0,
  };
}

/** The one check that shows the difference where it begins. */
const proofOf = ({ place, how }) =>
  (how === "slow" ? "time:" : how === "more" ? "weigh:" : "count:") + numberOf(place);

const PROOFS = {
  time: (place) => `the time taken at ${placeName(place)}`,
  weigh: (place) => `what goes in, measured at ${placeName(place)}`,
  count: (place) => `a count of the ${placeName(place).toLowerCase()}`,
};

/** Each part of the accusation against the truth: { place, how, dry, next, proof: { text, done } }. */
export function verdict({ answer }, guess, checks) {
  const id = proofOf(answer);
  return {
    place: guess.place === answer.place,
    how: guess.how === answer.how,
    dry: answer.dry.lines.length ? answer.dry.lines.includes(Number(guess.dry)) : guess.dry === "none",
    next: guess.next === answer.next,
    proof: { text: PROOFS[id.split(":")[0]](answer.place), done: checks.includes(id) },
  };
}

const dryName = (line) => (line === 2 ? "Packing" : LINE_NAMES[line]);
export const DRY = [
  ["0", "Purification"],
  ["1", "Filling"],
  ["2", "Packing, by machine or by hand"],
  ["none", "No line had to wait for it"],
];

/** How it went through the plant, for the list and for the floor: [{ day, title, text, place, tone, pin }]. */
export function story({ answer, first, choices }) {
  const { cause, day, size, dry, next } = answer;
  const [, number] = cause.place.split(":").map(Number);
  const steps = [
    {
      day,
      title: placeName(cause.place),
      text: `It begins: ${size}.`,
      place: isLine(cause.place) ? { line: number } : { clue: cause.clue },
      tone: "bad",
      pin: "It begins",
    },
  ];
  if (dry.lines.length) {
    steps.push({
      day: dry.day,
      title: dry.lines.map(dryName).join(" and "),
      text: "Has to wait for material, for the first time because of this.",
      place: { line: dry.lines.at(-1) },
      pin: "Has to wait",
      tone: "",
    });
  }
  const late = first.reduce((all, { more }) => all + more, 0);
  steps.push({
    day: first[0].d,
    title: "The hospital",
    text: `${first.map(({ id }) => id).join(" and ")}: ${tidy(late)} packs late. The letter.`,
    place: {},
    tone: "bad",
    pin: "The letter",
  });
  const { d } = choices.find(({ id }) => id === next);
  steps.push({ day: d, title: next, text: "The next one, if nobody acts.", place: null, tone: "" });
  return steps;
}

/** What the gap looks like over the days: what the records believe, and what was there. */
export function gapOf({ run, honest, answer, today }) {
  const { place, how, cause } = answer;
  const days = Array.from({ length: today + 1 }, (_, d) => d);
  if (how === "slow") {
    const line = numberOf(place);
    const [m] = timed(run.config, line, 0).map(({ made }) => made);
    const total = (one) => {
      let sum = 0;
      return days.map((d) => (sum += one.snap[d].lines[line].done));
    };
    return {
      title: `${LINE_NAMES[line]}, ${MATERIALS[m].unit} made since D01`,
      plan: ["At its normal speed", total(honest)],
      real: ["On the floor", total(run)],
    };
  }
  const m = isLine(place) ? run.config.hidden.doses[0].m : numberOf(place);
  const at = (d) => (d + 18 / 24) * 86400;
  return {
    title: `${storeName(m)}, ${MATERIALS[m].unit} in stock at 18:00`,
    plan: ["In the books", days.map((d) => run.des.bookedAt(m, at(d)))],
    real: ["On the floor", days.map((d) => run.des.stockAt(m, at(d)))],
    ...(cause.clue === "drums" && { note: "The books count what stands under the wrong label." }),
  };
}
