// What happens on the floor and is in no record. `config.hidden` is plain data, drawn before the run like the world:
//
//   losses  [{ t, m, q }]                 at t that much of a material leaves its store, as far as there is any
//   shorts  [{ m, factor, from }]         from then on only that share of a delivery is in it, and all of it is booked
//   claims  [{ line, m, factor, from }]   from then on only that share of what the line books as made is there
//   doses   [{ line, m, factor, from }]   from then on the line takes `factor` times what the recipe says
//   paces   [{ line, factor, from }]      from then on the line works at that share of its speed
//   found   t                             somebody counts: the records are put right, all of this ends, and MRP runs
//
// Planning goes by what is booked. The lines, the trucks and the 3D plant go by what is there. A run with this has
// des.bookedAt(m, t) next to des.stockAt(m, t). Without it nothing in the engine changes.
import { LINE_NAMES, MATERIALS } from "./catalog.js";
import { sum } from "./util.js";

/** Hours a line waited for material, added up to the end of each day. */
export function waitedBy(run, line) {
  let total = 0;
  return run.snap.map(({ lines }) => (total += lines[line].starved));
}

/**
 * Which of these groups of lines had to wait for material first because of what is hidden: { groups, day }, with
 * the places in the list. Two that began on the same day both count. null if none waited longer than usual.
 */
export function firstDry(run, twin, groups) {
  const days = groups.map((lines) => {
    const starts = lines.map((line) => {
      const usual = waitedBy(twin, line);
      const day = waitedBy(run, line).findIndex((hours, d) => hours - usual[d] >= 0.5);
      return day < 0 ? Infinity : day;
    });
    return Math.min(...starts);
  });
  const day = Math.min(...days);
  return day < 28 ? { lines: groups.filter((_, k) => days[k] === day).map(([line]) => line), day } : null;
}

/** Customer orders that are late in `run` by at least `least` packs more than in `twin`. */
export const hitOrders = (run, twin, least = 5) =>
  run.sales
    .map((sale, k) => ({
      id: sale.id,
      m: sale.m,
      d: sale.d,
      q: sale.q,
      late: sale.late ?? 0,
      more: (sale.late ?? 0) - (twin.sales[k].late ?? 0),
    }))
    .filter(({ more }) => more >= least);

/** Late packs of the orders due after `day`. */
export const lateAfter = (run, day) => sum(run.sales, ({ d, late = 0 }) => (d > day ? late : 0));

/** The share of a delivery that is really in it. */
export const unloadedShare = (config, m, t) =>
  config.hidden?.shorts?.find((one) => one.m === m && t >= one.from)?.factor ?? 1;

/** What the counter on a line shows: good pieces since midnight. It counts what is there, and not what is booked. */
export function countedBy({ des, config }, line, time) {
  const midnight = 86400 * Math.floor(time / 86400);
  const share = (m, t) =>
    config.hidden?.claims?.find((one) => one.line === line && one.m === m && t >= one.from)?.factor ?? 1;
  let made = 0;
  for (const units of des.units) {
    for (const unit of units) {
      if (unit.line === line && unit.done > midnight && unit.done <= time) {
        made += unit.q * share(unit.j.m, unit.done);
      }
    }
  }
  return made;
}

/** The recipes of a line: [{ made, op, bom }], one per product, as the system knows them. */
export const recipesOf = (config, line) =>
  config.mats.flatMap(({ versions, version }, made) => {
    const { bom, ops } = versions[version];
    const { alt, ...first } = ops?.[0] ?? {};
    const op = first.line === line ? first : alt?.line === line ? alt : null;
    return MATERIALS[made].level > 2 || !op ? [] : [{ made, op, bom }];
  });

/** What half an hour of work is worth in a material: a smaller difference in its store explains no late order. */
export const halfHourOf = (config, m) =>
  Math.max(
    ...LINE_NAMES.flatMap((_, line) =>
      recipesOf(config, line).flatMap(({ made, op, bom }) => [
        ...(MATERIALS[m].level === 0 && made === m ? [op.rate / 2] : []),
        ...bom.flatMap((one) => (one.m === m ? [(one.q * op.rate) / 2] : [])),
      ]),
    ),
  );

/** What goes into one piece on a line, measured: [{ made, m, recipe, real }]. */
export const measured = (config, line, t) =>
  recipesOf(config, line).flatMap(({ made, bom }) =>
    bom.map(({ m, q }) => {
      const dose = config.hidden?.doses?.find((one) => one.line === line && one.m === m && t >= one.from);
      return { made, m, recipe: q, real: q * (dose?.factor ?? 1) };
    }),
  );

/** Pieces per hour while a line works, measured with a stopwatch: [{ made, standard, real }]. */
export function timed(config, line, t) {
  const pace = config.hidden?.paces?.find((one) => one.line === line && t >= one.from);
  return recipesOf(config, line).map(({ made, op }) => ({
    made,
    standard: op.rate,
    real: op.rate * (pace?.factor ?? 1),
  }));
}
