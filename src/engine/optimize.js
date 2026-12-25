import { DISPATCH_RULES } from "./catalog.js";
import { runFactory } from "./simulate.js";

const score = (run) => [run.kpi.late, run.kpi.backlog, run.kpi.clean ?? 0];
const better = (a, b) => {
  const [x, y] = [score(a), score(b)];
  const k = x.findIndex((value, n) => Math.abs(value - y[n]) > 1e-6);
  return k >= 0 && x[k] < y[k];
};

/**
 * Compares ways to order the work from `time` on. Every plan is played out by the simulator
 * itself, so a plan that looks good here is one the factory can really run.
 *
 * First each dispatching rule, then a search: starting from the best rule, it puts the work
 * for a late sale first and keeps the change if fewer packs are late. It tries `tries`
 * changes; the result is a good plan, not a proven best one.
 *
 * A generator, so that a screen can show progress: yields { name, decisions, run } per plan.
 */
export function* comparePlans({ opening, decisions }, time, tries = 14) {
  const play = (extra) => runFactory(opening, { decisions: [...decisions, ...extra] });
  const plans = [];
  for (const rule of Object.keys(DISPATCH_RULES)) {
    if (opening.mats.length < 7 && ["campaign", "antibiotic", "vitamin"].includes(rule)) {
      continue; // one medicine only
    }
    const extra = [{ t: time, type: "dispatch", rule }];
    const plan = { name: DISPATCH_RULES[rule], decisions: extra, run: play(extra) };
    plans.push(plan);
    yield plan;
  }
  let best = plans.reduce((a, b) => (better(b.run, a.run) ? b : a));
  const start = best;
  const tried = new Set();
  for (let k = 0; k < tries; k++) {
    const next = nextMove(best, time, tried);
    if (!next) {
      break;
    }
    const extra = withFirst(best.decisions, next, time);
    try {
      const run = play(extra);
      if (better(run, best.run)) {
        best = { name: "Search", decisions: extra, run };
      }
    } catch {} // a job that started meanwhile cannot move
    yield null; // one more try done
  }
  if (best !== start) {
    yield best;
  }
}

/**
 * All open work for the sale with the most late packs: bulk, vials and packs together, or only
 * the packs, on their own line or on the other one that can make them.
 */
function nextMove({ run }, time, tried) {
  const late = run.sales.filter((sale) => sale.late > 1e-6).sort((a, b) => b.late - a.late);
  for (const sale of late) {
    const chain = run.orders.filter(
      (order) =>
        order.ops &&
        order.dropped == null &&
        !(order.startAt <= time) &&
        order.covers?.some((cover) => cover.id === sale.id),
    );
    const packs = chain.filter((order) => order.m === sale.m);
    const place = (order, other) => {
      const op = order.ops[Math.min(order.step ?? 0, order.ops.length - 1)];
      return { no: order.no, line: other && op.alt ? op.alt.line : op.line };
    };
    for (const [jobs, other] of [
      [chain, false],
      [packs, true],
      [packs, false],
    ]) {
      const moves = jobs.sort((a, b) => a.d - b.d).map((order) => place(order, other));
      const key = JSON.stringify(moves);
      if (moves.length && !tried.has(key)) {
        tried.add(key);
        return moves;
      }
    }
  }
  return null;
}

/** The decisions with these jobs first on their lines. */
function withFirst(decisions, moves, time) {
  const lists = new Map();
  for (const decision of decisions) {
    if (decision.type === "sequence") {
      lists.set(decision.line, decision.orders);
    }
  }
  const moved = new Set(moves.map((move) => move.no));
  lists.forEach((orders, line) =>
    lists.set(
      line,
      orders.filter((no) => !moved.has(no)),
    ),
  );
  for (const { no, line } of [...moves].reverse()) {
    lists.set(line, [no, ...(lists.get(line) ?? [])]);
  }
  return [
    ...decisions.filter((decision) => decision.type !== "sequence"),
    ...[...lists]
      .filter(([, orders]) => orders.length)
      .map(([line, orders]) => ({ t: time, type: "sequence", line, orders })),
  ];
}
