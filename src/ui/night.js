// When the plant sleeps: the hours that Play may skip, because nothing on the floor changes.
import { HORIZON } from "./format.js";

const isClosed = (period) => period.state === "Off shift";
const WALK_HOME = 240; // seconds the workers get to leave before the clock runs ahead
const TOP_RATE = 90000;
const RAMP = 0.5; // real seconds from the chosen speed to the top rate

/** True if nothing on a belt moves. A unit left standing by a blocked line does not count. */
function beltsRest(des, now) {
  const later = des.at(now.t + 1).conveyors;
  return now.conveyors.every(
    (belt, k) =>
      belt.length === later[k].length &&
      belt.every(({ p, pos }, i) => p === later[k][i].p && pos === later[k][i].pos),
  );
}

/** The next moment at which a line opens, stock or a forklift moves or a truck comes. A closed night is cut at midnight. */
export function nextActivity(run, now) {
  const opens = run.des.periods.map(
    (list) => list.slice(run.des.upper(list, now.t, "a")).find((period) => !isClosed(period))?.a ?? HORIZON,
  );
  return Math.min(
    ...opens,
    run.events[now.index]?.t ?? HORIZON,
    ...run.des.trucks.map((truck) => truck.in).filter((time) => time > now.t), // not in this order with a dock
    run.des.moves?.find(({ a }) => a > now.t)?.a ?? HORIZON,
  );
}

/** How long all lines have been closed; 0 while one is open. */
export function closedFor(run, now) {
  if (!now.stations.every(isClosed)) {
    return 0;
  }
  const last = run.des.periods.map(
    (list) => list.slice(0, run.des.upper(list, now.t, "a")).findLast((period) => !isClosed(period))?.b ?? 0,
  );
  return now.t - Math.max(...last);
}

/** True while a truck is at the door. With a dock, one that waits there for the morning does not count. */
function isTruckBusy({ des }, { t, truck }) {
  return des.siteAt ? truck?.kind === "Outbound" || des.siteAt(t).lifts.some(Boolean) : !!truck;
}

/** The end of the quiet hours the plant is in at `now`, or null if there is something to see. */
export function quietUntil(run, now) {
  if (!closedFor(run, now) || isTruckBusy(run, now) || !beltsRest(run.des, now)) {
    return null;
  }
  const end = nextActivity(run, now);
  return end - now.t > 60 ? end : null;
}

/** Plant seconds per second while a quiet stretch is skipped, `passed` real seconds after it began. */
export const skipRate = (speed, passed) => speed * (TOP_RATE / speed) ** Math.min(1, passed / RAMP);

/** The workers walk home first. That part never takes more than about a second and a half. */
export const walkingHome = (run, now) => closedFor(run, now) < WALK_HOME;
export const walkRate = (speed) => Math.max(speed, 160);
