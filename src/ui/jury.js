// The three people of the hidden mode: what they notice in a plan, and what they say about an edit.
import { MATERIALS, MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { formatNumber } from "../engine/util.js";

/** What the three care about in a run. */
export function factsOf(run) {
  const lots = run.orders.filter(({ m, ops, dropped }) => ops && dropped == null && MATERIALS[m].level === 1);
  return { late: run.kpi.late ?? 0, share: run.kpi.service, blocked: run.kpi.blocked, lots: lots.length };
}

const level = (value, limits) => limits.filter((limit) => value > limit).length;
/** From 0, delighted, to 4, beyond words. */
export function angerOf({ late, share, blocked, lots }) {
  return {
    voss: late ? 1 + level(100 - (share ?? 100), [5, 15, 30]) : 0,
    magda: level(blocked, [10, 60, 120, 220]),
    bruno: level(lots, [8, 14, 20, 28]),
  };
}

const turns = new Map();
/** The next of several lines, so that none comes twice in a row. */
export function next(key, lines) {
  const turn = turns.get(key) ?? 0;
  turns.set(key, turn + 1);
  return lines[turn % lines.length];
}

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
      const what = mat.lot === "FX" ? q(mat.size) : { WB: "A whole week", MB: "A whole MONTH" }[mat.lot];
      return isLarge
        ? ["magda", next("large", [`${what}? At once? Where? On my HEAD?`, `${what}. Sure. I will just swallow the ${name}.`, `${what}. I had a hobby once. It was space.`]), 4]
        : ["bruno", next("small", [`Smaller lots of ${name}. I will tell my wrench. It will not take it well.`, "Another setup. Lovely. I was afraid I might sit down.", "You could hand me one vial at a time. Go on. I see you thinking it."]), 4];
    }
    if (mat.version !== was.version) {
      return mat.version
        ? ["bruno", next("fast", ["HIGH SPEED. My eyebrows are gone. I do not miss them.", "Faster. FASTER. What is that noise? It is me."]), 3]
        : ["bruno", "Slow again. I can hear my own thoughts. Turn it back.", 2];
    }
    if (mat.ss !== was.ss) {
      return mat.ss > was.ss
        ? ["magda", `${q(mat.ss)} 'just in case'. My grandmother stored like this. We never found her cat.`, 3]
        : mat.ss
          ? ["voss", `Only ${q(mat.ss)} in reserve. Bold. I also like to live in fear.`, 3]
          : ["voss", `No reserve of ${name}. None. I have started to knit. To cope.`, 4];
    }
    if (!isMade && mat.lead !== was.lead) {
      return mat.lead > was.lead
        ? ["voss", `${mat.lead} days for ${name}? Is it coming on foot? Is it ALONE?`, 4]
        : ["magda", `${mat.lead} days. The van will arrive before I have hidden.`, 3];
    }
    if (!isMade && mat.allocation !== was.allocation) {
      return ["magda", { A: "Supplier A. We have history.", B: "Supplier B. Who IS that? Why are they smiling?", Split: "BOTH? They will meet. In MY yard." }[mat.allocation], 3];
    }
    if (limits[m] !== old.limits[m] && limits[m] != null) {
      return limits[m] > old.limits[m]
        ? ["magda", next("room", [`Room for ${q(limits[m])}. For me? Nobody ever gave me a shelf.`, `${q(limits[m])}! I will name the new shelf after you. Then I will fill it.`]), 0]
        : ["magda", `${q(limits[m])}. You took my shelf. I raised that shelf.`, 4];
    }
  }
  for (const [line, shift] of shifts.entries()) {
    const was = old.shifts[line];
    if (shift.hours !== was.hours) {
      return shift.hours > was.hours
        ? ["bruno", shift.hours >= 24 ? "24 hours. The sun is a rumour now." : `${formatNumber(shift.hours)} hours. I have told my family. They asked who is calling.`, 4]
        : ["voss", `Only ${formatNumber(shift.hours)} hours. Of course. Rest. I will not. But you rest.`, 3];
    }
    if (shift.weekend !== was.weekend) {
      return shift.weekend
        ? ["bruno", "You took my parasol. I was UNDER the parasol.", 4]
        : ["bruno", "A weekend. I do not remember how they work. Do I just stand there?", 0];
    }
  }
  return null;
}
