// Records that drift: now and then something leaves a store and nobody books it. Drawn before the run, like the world,
// and played by the engine as `config.hidden`, see hidden.js. The player puts a record right by having the store counted.
//
// Two pictures of one month come out of it. The run is the floor. asBooked() is the system: the same run as the
// records tell it, which is what every screen shows except the 3D plant.
import { MATERIALS } from "./catalog.js";
import { prepareConfig } from "./prepare.js";
import { createScenario } from "./scenarios.js";
import { dice, round6, sum, times } from "./util.js";

const DAY = 86400;
const HOUR = 3600;

/**
 * What can be counted: bought materials. Packs are scanned one by one, vials pass a counter and bulk stands in tanks
 * with a gauge, so those records hold.
 */
export const canCount = (m) => MATERIALS[m]?.level === 3;
export const countedIn = ({ mats }) => mats.map((_, m) => m).filter(canCount);

/** What the demand of the 28 days needs of each material, by the recipes in force. */
export function needOf({ mats, orders }) {
  const need = mats.map((_, m) => sum(orders, (order) => (order.type < 2 && order.m === m ? order.q : 0)));
  const byStage = mats.map((_, m) => m).sort((a, b) => MATERIALS[a].level - MATERIALS[b].level);
  for (const m of byStage) {
    const { versions, version, source } = mats[m];
    if (source !== "F") {
      versions[version].bom.forEach((item) => (need[item.m] += need[m] * item.q));
    }
  }
  return need;
}

const TIMES = 8; // losses per material and month

/**
 * Draws the drift of one month from a number. Every store loses about 1% of what the month needs, one of them about
 * 25%. Which one is for the player to find out. The draw knows the opening data and never the player's plan.
 */
export function drawDrift(config, seed) {
  const need = needOf(config);
  const stores = countedIn(config);
  const leak = stores[Math.floor(dice(seed, "leak")() * stores.length)];
  const losses = stores.flatMap((m) => {
    const next = dice(seed, "drift" + m);
    const each = (need[m] / TIMES) * (m === leak ? 0.25 : 0.01);
    return times(TIMES, (k) => {
      const day = Math.floor(k * 3.5 + next() * 3);
      const t = Math.round(day * DAY + (6 + 12 * next()) * HOUR);
      const q = each * (0.5 + next());
      return { t, m, q: MATERIALS[m].whole ? Math.round(q) : Math.round(10 * q) / 10 };
    }).filter(({ q }) => q > 0);
  });
  return { seed, countHours: 1, losses: losses.sort((a, b) => a.t - b.t || a.m - b.m) };
}

/**
 * A month in which the records drift: the orders of "Rush order", with a plan that is good enough for them as long as
 * the records are right. So what goes wrong comes from the records.
 */
export function driftMonth(seed) {
  const config = createScenario(1);
  config.mats[0].version = 1; // packing at high speed
  config.shifts[2].hours = 12;
  return prepareConfig({ ...config, hidden: drawDrift(config, seed) });
}

/**
 * The run as the records tell it: nobody knows what left unseen until somebody counts, and then it is posted as a
 * difference. Same orders, lines and results; only stock figures and movements differ. `floor` is the run itself.
 */
export function asBooked(run) {
  const { des, config } = run;
  const gap = config.mats.map(() => 0);
  const gone = config.mats.map(() => []); // the lots of what left unseen
  const counts = run.counts.filter(({ real }) => real !== undefined).sort((a, b) => a.b - b.b);
  const events = [];
  const post = ({ m, b, booked, real }) => {
    if (booked !== real) {
      const q = round6(real - booked);
      const inputs = gone[m];
      events.push({ d: Math.floor(b / DAY), t: b, m, q, why: "Count difference", ref: "", after: real, lot: 0, index: 0, inputs });
    }
    gap[m] = 0;
    gone[m] = [];
  };
  for (const event of run.events) {
    while (counts.length && counts[0].b < event.t) {
      post(counts.shift());
    }
    const { m, why, q, after, inputs } = event;
    if (why === "Unseen") {
      gap[m] = round6(gap[m] - q);
      gone[m].push(...inputs);
    } else {
      events.push(gap[m] ? { ...event, after: round6(after + gap[m]) } : event);
    }
  }
  counts.forEach(post);
  const series = des.series.map(([opening]) => [opening]);
  events.forEach((event) => series[event.m].push(event));
  const stock = (time) => config.mats.map((_, m) => des.bookedAt(m, time));
  const at = (time) => {
    const now = des.at(time);
    const index = des.upper(events, now.t, "t");
    return { ...now, stock: stock(now.t), index, last: events[index - 1] };
  };
  const snap = run.snap.map((day, d) => ({ ...day, stock: stock((d + 1) * DAY - 1e-4) }));
  return { ...run, des: { ...des, series, events, at, stockAt: des.bookedAt }, events, snap, floor: run };
}

/** Hours until `time` in which a line waited for something that the records said was there. */
export const ghostHours = ({ des }, m, time) =>
  sum(des.breaks, ({ m: material, a, b, q }) =>
    material === m && a < time && des.bookedAt(m, a) >= q ? (Math.min(b, time) - a) / HOUR : 0,
  );

/** How each store that can be counted stands at `time`: { m, booked, last, coming, ghost }. No word about the floor. */
export const recordsAt = (run, time) =>
  countedIn(run.config).map((m) => {
    const own = run.counts.filter((count) => count.m === m && count.t <= time);
    return {
      m,
      booked: run.des.bookedAt(m, time),
      last: own.findLast(({ b, real }) => b <= time && real !== undefined) ?? null,
      coming: own.find(({ b }) => b > time) ?? null,
      ghost: ghostHours(run, m, time),
    };
  });

/** What really left each store unseen in the 28 days: [{ m, q, share }], share of what the month needs. */
export function lostIn(run, opening) {
  const need = needOf(opening);
  return countedIn(opening).map((m) => {
    const q = round6(-sum(run.events, (event) => (event.m === m && event.why === "Unseen" ? event.q : 0)));
    return { m, q, share: q / need[m] };
  });
}
