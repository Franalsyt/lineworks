// The three people of the hidden mode: what they notice in a plan, who pays for a change, and what they say.
//
// Bruno fills. He is in love with Sabine, his wrench, and speaks as if every changeover were an opera.
// Magda runs the warehouse like a family business. She never raises her voice. The softer, the worse.
// Dr. Voss waits in the hospital and counts. Writes short, polite letters.
import { MATERIALS, MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { formatNumber } from "../engine/util.js";

export const PEOPLE = ["bruno", "magda", "voss"];

/** What the three care about in a run. */
export function factsOf(run) {
  const lots = run.orders.filter(({ m, ops, dropped }) => ops && dropped == null && MATERIALS[m].level === 1);
  const { hours, weekend } = run.config.shifts[1];
  return {
    late: run.kpi.late ?? 0,
    share: run.kpi.service,
    blocked: run.kpi.blocked,
    lots: lots.length,
    week: hours * (weekend ? 7 : 5),
  };
}

const level = (value, limits) => limits.filter((limit) => value > limit).length;
/** From 0, moved to tears, to 4, beyond words. */
export function angerOf({ late, share, blocked, lots }) {
  return {
    voss: late ? 1 + level(100 - (share ?? 100), [5, 15, 30]) : 0,
    magda: level(blocked, [10, 60, 120, 220]),
    bruno: level(lots, [8, 14, 20, 28]),
  };
}

/** What a change cost each of them, in points: 1 is worth a remark. Below zero they gained. */
export const painOf = (from, to) => ({
  bruno: (to.lots - from.lots) / 3 + (to.week - from.week) / 40,
  magda: (to.blocked - from.blocked) / 20,
  voss: (to.late - from.late) / 40,
});

/** Who pays most for a change, and who gains most: { payer, winner }, each a person or null. */
export function whoPays(from, to) {
  const pain = painOf(from, to);
  const [most] = [...PEOPLE].sort((a, b) => pain[b] - pain[a]);
  const [least] = [...PEOPLE].sort((a, b) => pain[a] - pain[b]);
  return { payer: pain[most] >= 0.5 ? most : null, winner: pain[least] <= -0.5 ? least : null };
}

/** The figure each of them stands for, before and after. */
export function figuresOf(from, to) {
  const n = (value) => formatNumber(Math.round(value));
  return {
    bruno: ["Vial lots, filling hours a week", `${n(from.lots)}, ${n(from.week)} h`, `${n(to.lots)}, ${n(to.week)} h`],
    magda: ["Lines blocked by full stores", n(from.blocked) + " h", n(to.blocked) + " h"],
    voss: ["Late packs", n(from.late), n(to.late)],
  };
}

const turns = new Map();
/** The next of several lines, so that none comes twice in a row. */
export function next(key, lines) {
  const turn = turns.get(key) ?? 0;
  turns.set(key, turn + 1);
  return lines[turn % lines.length];
}

// How a line is written: one thought, the twist in the last words, nothing after it. Bruno betrays himself,
// Magda threatens with kindness, and with Voss the signature is the joke.

/** When it takes the whole screen: headline and a line below it, for anger 0 to 4. */
export const VERDICTS = {
  bruno: ({ lots }) => [
    [`${lots} lots.`, "Sabine and I finally had time to talk. She is a wrench. It went very well."],
    [`${lots} lots.`, "I told Sabine it would be a quiet month. Now she thinks I lie."],
    [`${lots} lots.`, "Every changeover, she says goodbye. I am the one holding her."],
    [`${lots} lots.`, "Doctors say I should let go. I tried. She landed on my foot."],
    [`${lots} LOTS!`, "I used to have a grip on my life. Now I only have a grip."],
  ],
  magda: ({ blocked }) => [
    [`${blocked} hours.`, "A clean floor. I could cry. I will have someone do it for me."],
    [`${blocked} hours.`, "I forgive you. I say that once per customer."],
    [`${blocked} hours.`, "My shelves are full, my patience is not. We should swap."],
    [`${blocked} hours.`, "I always find space for people like you. Usually behind the pallets."],
    [`${blocked} hours.`, "I am not angry. Angry people leave fingerprints."],
  ],
  voss: ({ late }) => [
    ["0.", "Dear planner. Nothing to complain about. How dare you. Voss"],
    [`${late}.`, `Dear planner. ${late} late. I round up, emotionally. Regards, Voss`],
    [`${late}.`, `Dear planner. ${late} late. I ran out of fingers, then of colleagues. Regards, Voss`],
    [`${late}.`, `Dear planner. ${late} late. Please find my regards attached. They are late. Voss`],
    [`${late}.`, `Dear planner. ${late} late. I have shortened this letter to spare you what I think. V.`],
  ],
};

/** The one who pays, right after the dominoes. The figures are the change, as text. */
export const COMPLAINTS = {
  bruno: ({ lots, week }) =>
    week > 0
      ? [
          `${week} more hours a week. My wife asked who Sabine is.`,
          `${week} more hours a week. At last, a relationship with overtime.`,
          `${week} more hours a week. My bed has reported me missing.`,
        ]
      : [
          `${lots} more changeovers. I have been loosened more often than the machine.`,
          `${lots} more changeovers. Even my wrist wants to see other people.`,
          `${lots} more changeovers. I set up so much, I should be a comedian.`,
        ],
  magda: ({ blocked }) => [
    `${blocked} more hours blocked. Nice plan. Shame if someone read it.`,
    `${blocked} more hours blocked. You think outside the box. Now think where I put the box.`,
    `${blocked} more hours blocked. I stored your excuse. It was the last free shelf.`,
    `${blocked} more hours blocked. I never hold a grudge. I have no room for it.`,
  ],
  voss: ({ late }) => [
    `Dear planner. ${late} more late packs. The patients send their patience. Voss`,
    `Dear planner. ${late} more late packs. Your plan was on time. Congratulations to your plan. Voss`,
    `Dear planner. ${late} more late packs. I laughed. Then I counted. Regards, Voss`,
  ],
};

/** The one who gains answers the one who pays. */
export const THANKS = {
  bruno: ["Fewer changeovers! Sabine and I are taking things slow.", "I went home early. My family introduced themselves."],
  magda: [
    "You made me an offer I could shelve.",
    "Less waiting. I owe you a favour. That should worry you.",
    "I have space again. Bruno, stop looking at it like that.",
  ],
  voss: [
    "Dear planner. Fewer late packs. I had to buy an eraser. Send me the bill for my joy. Voss",
    "Dear planner. An improvement. I have told no one, to protect you. Regards, Voss",
    "Dear planner. Better. I almost used an exclamation mark. Voss.",
  ],
};

/** Nobody pays and nobody gains. */
export const SHRUGS = [
  ["magda", "You moved everything and changed nothing. Have you considered management?", 1],
  ["bruno", "I felt nothing. So this is what marriage is like for other people.", 1],
  ["voss", "Dear planner. No change. I have framed your effort. It is an empty frame. Regards, Voss", 1],
];

/** What somebody has to say about one changed setting, or null: [who, text, how angry]. */
export function remarkOn(old, now) {
  const { mats, limits, shifts } = now;
  if (old.mats.length !== mats.length || old.shifts.length !== shifts.length || old.scene !== now.scene) {
    return null;
  }
  for (const [m, mat] of mats.entries()) {
    const was = old.mats[m];
    const name = MATERIAL_NAMES[m].toLowerCase();
    const q = (value) => formatNumber(value) + " " + UNITS[m];
    const isMade = MATERIALS[m].level < 3;
    if (mat.lot !== was.lot || (mat.lot === "FX" && mat.size !== was.size)) {
      const isLarge = mat.lot !== "EX" && !(was.lot === "FX" && mat.lot === "FX" && mat.size < was.size);
      const what = mat.lot === "FX" ? q(mat.size) : { WB: "A whole week", MB: "A whole month" }[mat.lot];
      return isLarge
        ? ["magda", next("large", [`${what} at once. I had an uncle who stacked like that. Had.`, `${what}. You bring guests. I bring a list of names.`, `${what}. Size matters. Ask anyone under it.`]), 3]
        : ["bruno", next("small", [`Smaller lots of ${name}. Small lots, big feelings.`, "More setups. Sabine calls it romance. The union calls it Tuesday.", "Tighten, loosen, tighten, loosen. My therapist says the same about me."]), 3];
    }
    if (mat.version !== was.version) {
      return mat.version
        ? ["bruno", next("fast", ["High speed! I have not blinked since. I am afraid to miss a vial. Or start crying.", "So fast. I waved at a vial. It was already a customer."]), 3]
        : ["bruno", "Slow again. I heard a thought. It was not mine.", 0];
    }
    if (mat.ss !== was.ss) {
      return mat.ss > was.ss
        ? ["magda", `${q(mat.ss)} just in case. I also keep something just in case. It is a shovel.`, 2]
        : ["voss", mat.ss ? `Dear planner. Only ${q(mat.ss)} in reserve. Mine is emotional, and also low. Voss` : `Dear planner. No reserve of ${name}. I admire your faith. I work in a hospital. We see where it leads. Voss`, 3];
    }
    if (!isMade && mat.lead !== was.lead) {
      return mat.lead > was.lead
        ? ["voss", `Dear planner. ${mat.lead} days for ${name}. Some of my patients are quicker, and they are in traction. Voss`, 3]
        : ["magda", `${mat.lead} days. The driver used to be slow. Then he met me.`, 0];
    }
    if (!isMade && mat.allocation !== was.allocation) {
      return ["magda", { A: "Supplier A. Reliable people. They know where I live.", B: "Supplier B. I trust them completely. Count the boxes.", Split: "Two suppliers. Now they compete for my affection. Nobody has ever won." }[mat.allocation], 2];
    }
    if (limits[m] !== old.limits[m] && limits[m] != null) {
      return limits[m] > old.limits[m]
        ? ["magda", next("room", [`Room for ${q(limits[m])}. You are family now. I am sorry for your loss.`, `Room for ${q(limits[m])}. Other people get flowers. I get shelves. I win.`]), 0]
        : ["magda", `Down to ${q(limits[m])}. You took my shelf. Sleep well. On your side. Facing the door.`, 4];
    }
  }
  for (const [line, shift] of shifts.entries()) {
    const was = old.shifts[line];
    if (shift.hours !== was.hours) {
      const hours = formatNumber(shift.hours) + " hours";
      return shift.hours > was.hours
        ? ["bruno", shift.hours >= 24 ? "24 hours. I asked when I sleep. They said between." : `${hours}. I missed my own birthday. Sabine blew out the candles. With compressed air.`, 4]
        : ["voss", `Dear planner. Only ${hours}. Illness will be informed of the opening times. Voss`, 2];
    }
    if (shift.weekend !== was.weekend) {
      return shift.weekend
        ? ["bruno", "You took my weekend! I had plans! They were lying down, but they were PLANS!", 4]
        : ["bruno", "A free weekend! Two days without Sabine. I lasted until Saturday, ten past nine.", 0];
    }
  }
  return null;
}

/** They did this before: the same setting, the same value, and what it cost then. */
export const memoryLine = ({ who, name, to, cost }) => [
  who,
  {
    bruno: `${name}, ${to}. Last time: ${cost}. I have scars. Sabine has the receipts.`,
    magda: `${name}, ${to}. Last time: ${cost}. I forgot about it. Then I checked my list.`,
    voss: `Dear planner. ${name}, ${to}. Last time: ${cost}. Once is a mistake. Twice is a signature. Voss`,
  }[who],
  4,
];

/** For someone who does nothing. */
export const idleLines = ({ late, blocked, lots, worst }) => [
  ["voss", late ? `Dear planner. Still ${formatNumber(late)} late. Please continue to do nothing. It is your best work today. Voss` : "Dear planner. Still zero late. I am losing my reason to write. Voss", late ? 2 : 0],
  ["magda", `${formatNumber(Math.round(blocked))} hours blocked. Take your time. Everybody else's is already gone.`, 2],
  ["bruno", `${formatNumber(lots)} lots and you are resting. One of us is a tool, and Sabine says it is not her.`, 1],
  ["voss", worst ? `Dear planner. ${formatNumber(worst)} late packs is your record here. Nobody has tried to beat it. Nobody dares. Voss` : "Dear planner. No complaints today. I have filed one about that. Voss", 1],
];
