// The state words and lamps of the lines at high speed: calm enough to read.
const HOLD = 500; // milliseconds a shown state stays at least
const PAUSE = 1000; // longer without an update is a pause, not a slow frame
const STEP = 900; // plant seconds that always count as playing on

/** The state that filled most of the time between two moments. */
export function mostIn(des, line, from, to) {
  const periods = des.periods[line];
  const filled = new Map();
  let best;
  for (let k = Math.max(0, des.upper(periods, from, "a") - 1); k < periods.length; k++) {
    const { a, b, state } = periods[k];
    if (a > to) {
      break;
    }
    filled.set(state, (filled.get(state) ?? 0) + Math.min(b, to) - Math.max(a, from));
    if (best == null || filled.get(state) > filled.get(best)) {
      best = state;
    }
  }
  return best;
}

/**
 * Give it every moment that is shown. While time plays on, a line keeps its shown state for half a
 * second of real time. After a pause, a jump or a new plan it is the exact state at once.
 */
export function createCalm() {
  let last = { t: Infinity, clock: -Infinity, des: null, rate: 0 };
  let lines = [];
  return (des, state, clock) => {
    const { t, stations } = state;
    const passed = clock - last.clock;
    const step = t - last.t;
    const playing =
      des === last.des &&
      step > 0 &&
      passed < PAUSE &&
      (step <= STEP || step <= 1.5 * last.rate * passed) &&
      lines.length === stations.length;
    last = { t, clock, des, rate: Math.max(0, step / passed) || 0 };
    if (!playing) {
      lines = stations.map(({ state: shown }) => ({ shown, from: t, since: clock }));
    }
    for (const [line, entry] of lines.entries()) {
      if (clock - entry.since >= HOLD) {
        lines[line] = { shown: mostIn(des, line, entry.from, t), from: t, since: clock };
      }
    }
    return { playing, states: lines.map(({ shown }) => shown) };
  };
}
