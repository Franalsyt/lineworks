import { createPlanner } from "./planning.js";
import { clone, sum, times } from "./util.js";

/**
 * What the master schedule needs before it is applied: what each week asks for, what is in
 * stock when it ends, and the hours it takes on every line. Planned from day 1, without running.
 */
export function checkWeeks(config, material) {
  const { gross, supply, projected, load, capacity } = createPlanner(clone(config), { numbered: true });
  const inWeek = (row, week) => sum(row.slice(week * 7, week * 7 + 7), (value) => value);
  return times(4, (week) => ({
    demand: inWeek(gross[material], week),
    made: inWeek(supply[material], week),
    lowest: Math.min(...projected[material].slice(week * 7, week * 7 + 7)),
    end: projected[material][week * 7 + 6],
    hours: load.map((row, line) => ({ planned: inWeek(row, week), open: inWeek(capacity[line], week) })),
  }));
}

/** What must have been made by the end of each week, so that stock covers the start of the next. */
function neededBy(config, material) {
  const copy = clone(config);
  Object.assign(copy.mats[material], { mrp: "M0", weeks: times(4) });
  const { projected } = createPlanner(copy, { numbered: true });
  const { ss } = copy.mats[material];
  return times(4, (week) => Math.max(0, Math.ceil(ss - projected[material][Math.min(27, week * 7 + 8)])));
}

/** Weekly quantities that follow demand. */
export function followDemand(config, material) {
  let made = 0;
  return neededBy(config, material).map((needed) => {
    const qty = Math.max(0, needed - made);
    made += qty;
    return qty;
  });
}

/** The smallest equal quantity per week that still covers every week. */
export function levelWeeks(config, material) {
  const qty = Math.max(...neededBy(config, material).map((needed, week) => Math.ceil(needed / (week + 1))));
  return times(4, () => qty);
}
