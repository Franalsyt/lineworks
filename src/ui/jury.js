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

/** When it takes the whole screen: headline and a line below it, for anger 0 to 4. */
export const VERDICTS = {
  bruno: ({ lots }) => [
    [`${lots} lots.`, "All day, one long song. Sabine slept in my hand. I wept on the conveyor. Quality has been informed."],
    [`${lots} lots.`, "Sabine and I had a whole afternoon. We looked at each other. We looked at the vials."],
    [`${lots} lots.`, "We were almost happy. Then the light turned orange, and I had to loosen everything we had built."],
    [`${lots} lots.`, "Sabine is tired. She does not say it. She just slips."],
    [`${lots} LOTS!`, "You have made her turn and turn and turn. Tonight she would not even click. WHAT HAVE YOU DONE TO SABINE?"],
  ],
  magda: ({ blocked }) => [
    [`${blocked} hours.`, "You kept my floor clean. I do not forget this. You need something, anything, you come to me."],
    [`${blocked} hours.`, "A small thing. Between friends. I mention it so that nobody has to mention it later."],
    [`${blocked} hours.`, "The lines stood still, out of respect for my full shelves. Respect is nice. Space is nicer."],
    [`${blocked} hours.`, "I gave you shelves. I gave you trust. You gave me vials. Sit. Let us talk about your vials."],
    [`${blocked} hours.`, "I am not angry. Look at my face. Now look at the pallets behind you. Slowly."],
  ],
  voss: ({ late }) => [
    ["0.", "Dear planner. Zero. I have counted again. Zero. I do not know what to do with my hands. Regards, Voss"],
    [`${late}.`, `Dear planner. ${late}. I am sure you had your reasons. Regards, Voss`],
    [`${late}.`, `Dear planner. ${late}. I have begun a second notebook. Regards, Voss`],
    [`${late}.`, `Dear planner. ${late}. The first notebook misses its friend. Both send you their regards. So do I. Voss`],
    [`${late}.`, `Dear planner. ${late}. I have stopped writing "regards". Voss`],
  ],
};

/** The one who pays, right after the dominoes. The figures are the change, as text. */
export const COMPLAINTS = {
  bruno: ({ lots, week }) =>
    week > 0
      ? [`${week} more hours a week. Sabine asked where I was. I was HERE. She was in my HAND.`, `${week} more hours a week. We had a table by the window, Sabine and I. For Friday.`]
      : [`${lots} more changeovers. Each one a small divorce.`, `${lots} more times I loosen, clean and tighten. Sabine calls it love. The doctor calls it a wrist.`],
  magda: ({ blocked }) => [
    `${blocked} more hours of machines waiting for my shelves. Nice line you have. Shame if it had nowhere to put things.`,
    `${blocked} hours. You did not ask me. People usually ask me.`,
    `${blocked} hours more. I wrote your name on a pallet. It is not a gift.`,
  ],
  voss: ({ late }) => [
    `Dear planner. ${late} more. I had already sharpened the pencil. Regards, Voss`,
    `Dear planner. ${late} more than yesterday. I noticed at once. I always notice. Regards, Voss`,
  ],
};

/** The one who gains answers the one who pays. */
export const THANKS = {
  bruno: ["Sabine and I are going dancing. She leads.", "It was quiet today. I heard her hum."],
  magda: ["You made room for me. That makes you family. Family helps me carry things.", "Finally. A floor. Bruno, take your wrench off it."],
  voss: ["Dear planner. Fewer. I had to erase something. A new feeling. Regards, Voss", "Dear planner. Better. Magda is a serious person. Tell her nothing. Regards, Voss"],
};

/** Nobody pays and nobody gains. */
export const SHRUGS = [
  ["magda", "You moved something and nothing moved. In my family we call this a meeting.", 1],
  ["bruno", "I felt nothing. Sabine felt nothing. We checked.", 1],
  ["voss", "Dear planner. The number is the same number. I counted it with fresh eyes. Regards, Voss", 1],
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
        ? ["magda", next("large", [`${what} at once. Beautiful. And where do they sleep tonight?`, `${what}. You bring guests. You do not call first.`, `${what}. I had an uncle who stacked like that. Had.`]), 3]
        : ["bruno", next("small", [`Smaller lots of ${name}. Sabine, my love, do not listen.`, "So we meet more often, Sabine and I. Always in a hurry. Always in public.", "Again tighten, again loosen. This is not a job. This is an affair."]), 3];
    }
    if (mat.version !== was.version) {
      return mat.version
        ? ["bruno", next("fast", ["High speed! Sabine lost an earring. She did not wear earrings.", "So fast. We used to talk, she and I. Now we just hold on."]), 3]
        : ["bruno", "Slow. Like when we met.", 0];
    }
    if (mat.ss !== was.ss) {
      return mat.ss > was.ss
        ? ["magda", `${q(mat.ss)} 'just in case'. In case of what. Who have you been talking to.`, 2]
        : ["voss", mat.ss ? `Dear planner. Only ${q(mat.ss)} in reserve. I admire people who sleep. Regards, Voss` : `Dear planner. No reserve of ${name}. I have cleared my evenings. All of them. Regards, Voss`, 3];
    }
    if (!isMade && mat.lead !== was.lead) {
      return mat.lead > was.lead
        ? ["voss", `Dear planner. ${mat.lead} days for ${name}. I once waited that long for an apology. Regards, Voss`, 3]
        : ["magda", `${mat.lead} days. The driver is a cousin. He drives well when I ask.`, 0];
    }
    if (!isMade && mat.allocation !== was.allocation) {
      return ["magda", { A: "Supplier A. We know the family.", B: "Supplier B. They smile too much. Count the boxes.", Split: "Both of them. In my yard. On the same day. Interesting." }[mat.allocation], 2];
    }
    if (limits[m] !== old.limits[m] && limits[m] != null) {
      return limits[m] > old.limits[m]
        ? ["magda", next("room", [`Room for ${q(limits[m])}. Come here. Closer. You are family now.`, `${q(limits[m])}. Whoever says you are a bad planner will answer to me.`]), 0]
        : ["magda", `${q(limits[m])}. You took a shelf from me. It is fine. I have a good memory.`, 4];
    }
  }
  for (const [line, shift] of shifts.entries()) {
    const was = old.shifts[line];
    if (shift.hours !== was.hours) {
      const hours = formatNumber(shift.hours) + " hours";
      return shift.hours > was.hours
        ? ["bruno", shift.hours >= 24 ? "24 hours. Then we never have to part, Sabine. Never. Never. Never." : `${hours}. I bought candles for tonight. Sabine will understand. She has no ears.`, 4]
        : ["voss", `Dear planner. Only ${hours}. How nice for them. Regards, Voss`, 2];
    }
    if (shift.weekend !== was.weekend) {
      return shift.weekend
        ? ["bruno", "Saturday was ours! We had a parasol! ONE parasol! For TWO!", 4]
        : ["bruno", "A free weekend. Sabine, pack your case. You ARE in your case. Perfect.", 0];
    }
  }
  return null;
}

/** They did this before: the same setting, the same value, and what it cost then. */
export const memoryLine = ({ who, name, to, cost }) => [
  who,
  {
    bruno: `${name}, ${to}. Again? Last time: ${cost}. Sabine still talks about it.`,
    magda: `${name}, ${to}. We have been here. Last time: ${cost}. I forgave. I did not forget.`,
    voss: `Dear planner. ${name}, ${to}. See notebook one. Last time: ${cost}. Regards, Voss`,
  }[who],
  4,
];

/** For someone who does nothing. */
export const idleLines = ({ late, blocked, lots, worst }) => [
  ["voss", late ? `Dear planner. Still ${formatNumber(late)}. I only wanted to see it written down. Regards, Voss` : "Dear planner. Zero. I keep looking at the door. Regards, Voss", late ? 2 : 0],
  ["magda", `${formatNumber(Math.round(blocked))} hours blocked. Take your time. I have all of it on my shelves.`, 2],
  ["bruno", `She is polished. For the ${formatNumber(lots)} times you need her. We wait. We hold hands. Well. I hold.`, 1],
  ["voss", worst ? `Dear planner. ${formatNumber(worst)} late packs, your record here. I light a candle each year. Regards, Voss` : "Dear planner. I have no complaint today. I am looking for one. Regards, Voss", 1],
];
