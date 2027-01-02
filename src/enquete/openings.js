// How a case begins: who complains, and what is special about the evening. Both are drawn apart from the cause. What
// somebody claims here is right about as often as the text says it may be, so it has to be tested like anything else.
import { MATERIALS } from "../engine/catalog.js";
import { dayCode, dice, formatNumber } from "../engine/util.js";
import { HOW } from "./causes.js";
import { LINES, STORES, placeName } from "./checks.js";

const packs = ({ m, q, late, id }) =>
  `order ${id}: ${formatNumber(Math.round(late))} of ${formatNumber(q)} ${MATERIALS[m].name.toLowerCase()}s are missing`;

/** The complaints: [who signs, first words, last words]. The facts stand between them and are always the same. */
export const LETTERS = [
  [
    "Dr. Voss, hospital pharmacy",
    "Dear planner,",
    "I counted twice, because my patients cannot swallow a promise. Your system tells me that everything is fine. How nice for your system. What is going on in your plant?",
  ],
  [
    "Dr. Voss, hospital pharmacy",
    "Dear planner,",
    "I called your hotline. It told me that my call is important. I now know what the word means at your place. Please look at the floor, and not at the screen.",
  ],
  [
    "Pavel, driver",
    "Hey boss, it is Pavel, with the truck.",
    "I stood at the ramp and waited for the rest. Nobody came, so I drove. At the hospital they looked at me as if I had eaten them. I have not eaten them.",
  ],
  [
    "Mrs. Okafor, accounts",
    "To planning, copy to nobody, for now.",
    "I have an invoice for all of it, and a customer who pays for less. The books balance perfectly. In my job that is when I start to worry.",
  ],
  [
    "The night nurse, ward 4",
    "Hello? Is this the factory?",
    "Dr. Voss is asleep, on the delivery notes. So I write. I gave the last pack to a man who asked if there would be more tomorrow. I said yes. Please make it true.",
  ],
  [
    "Quality, second floor",
    "Deviation report, page 1 of (we hope) 1.",
    "Under “cause” somebody has already typed “human error”. That is not a cause, that is a species. Kindly find a better one.",
  ],
  [
    "The answering machine of planning",
    "You have. Three. New messages.",
    "All three are from the hospital. The first one is polite. The third one is only somebody counting, slowly, and stopping too early.",
  ],
  [
    "Dr. Voss, hospital pharmacy",
    "Dear planner,",
    "I enclose the empty shelf. Not a photo, the shelf. It is in the truck. Fill it, or keep it as a reminder.",
  ],
];

const CIRCUMSTANCES = ["plain", "plain", "suspect", "tip", "guard", "short"];
const NEAR = ["store:0", "store:1", "store:2", "store:3", "store:4", "store:5"]; // the way of the antibiotic
/** What the board can say about a place: only what is bought can come in a delivery that is too small. */
const waysAt = (place) =>
  place.startsWith("line")
    ? ["more", "slow", "over"]
    : ["gone", "place", ...(MATERIALS[place.split(":")[1]].level === 3 ? ["fewer"] : [])];

/**
 * The letter and the evening of a case: { letter, kind, place, how, isRight }.
 *   suspect  the board has a culprit already: right in 1 of 3, and it is filled in on the accusation
 *   tip      a note names a place: right in 1 of 2
 *   guard    the night guard has counted a store, whichever was on the way
 *   short    one check fewer, and people have time to talk
 */
export function openingFor({ seed, answer }) {
  const next = dice(seed, "opening");
  const pick = (list) => list[Math.floor(next() * list.length)];
  const letter = pick(LETTERS);
  const kind = pick(CIRCUMSTANCES);
  const chance = next();
  if (kind === "guard") {
    return { letter, kind, place: pick(NEAR) };
  }
  if (kind !== "suspect" && kind !== "tip") {
    return { letter, kind };
  }
  const isRight = chance < (kind === "suspect" ? 1 / 3 : 1 / 2);
  const others = [...LINES.slice(0, 3), ...NEAR].filter((place) => place !== answer.place);
  const place = isRight ? answer.place : pick(others);
  const how = isRight ? answer.how : pick(waysAt(place));
  return { letter, kind, place, how, isRight };
}

export const letterPanel = ({ opening, first, today }, weekday) => {
  const [who, hello, words] = opening.letter;
  return `<div class="letter"><small>${weekday} · ${dayCode(today)}, 18:00</small><p>${hello}</p><p>${first.map(packs).join(". And ").replace(/^o/, "O")}.</p><p>${words}</p><p class="sign">${who}</p></div>`;
};

/** What is special about the evening, as HTML, or nothing. */
export function eveningText({ opening: { kind, place, how } }) {
  const name = place && placeName(place).toLowerCase();
  const [title, text] = {
    plain: [],
    suspect: [
      "The board has decided already",
      `“${place && placeName(place)}. ${HOW[how]}. Sign here.” It is filled in on your accusation. The board has been right in one of three cases so far. You can sign it, or you can check it and change it.`,
    ],
    tip: [
      "A note under your door",
      `Block letters, no name: “LOOK AT ${name?.toUpperCase()}.” Such notes are right about every second time. The others are about old quarrels.`,
    ],
    guard: [
      "The night guard was bored",
      `And counted a store on the round, whichever was on the way: ${name}. It is in your notebook, and it costs you nothing.`,
    ],
    short: [
      "A short evening",
      "The last bus goes early, so you have one check fewer. But everybody waits at the same bus stop: asking people is free tonight.",
    ],
  }[kind];
  return title ? `<div class="place evening"><h3>${title}</h3><p>${text}</p></div>` : "";
}

/** How the claim of the evening turned out, for the end. */
export function claimText({ opening: { kind, place, how, isRight }, answer }, guess) {
  if (kind === "tip") {
    return isRight
      ? "The note under your door named the right place. You still had to find out what happened there."
      : `The note under your door was wrong about ${placeName(place).toLowerCase()}. Somebody has an old quarrel.`;
  }
  if (kind !== "suspect") {
    return "";
  }
  if (isRight) {
    return guess.place === place && guess.how === how
      ? "The board was right this time. A broken clock is, too. Without your check nobody could have told the difference."
      : "The board was right this time, and you were not convinced. Doubt is good. It needs a check to end it.";
  }
  return guess.place === place && guess.how === how
    ? "You signed what the board had filled in. It is the easiest mistake there is: an answer that is there already looks like a fact."
    : guess.place === answer.place
      ? "The board had the wrong one, and your name is under the right one. Nobody thanked you. They used a different pen."
      : "The board was wrong as well. You can share a taxi.";
}

export const isPlace = (place) => LINES.includes(place) || STORES.includes(place);
