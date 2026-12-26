// The domino effect: what a plan changed against the baseline, effect by effect, in the order in which they
// began. Both runs are the same plant in the same future, so with one edit every effect here is caused by it.
// With several, `without` takes one of them back, and a third run then shows what that one did.
import { LINE_NAMES, MATERIALS, MATERIAL_NAMES, UNITS } from "./catalog.js";
import { prepareConfig } from "./prepare.js";
import { clone, formatNumber, sum } from "./util.js";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const LOTS = { EX: "as needed", WB: "weekly", MB: "monthly" };
const VENDORS = { A: "supplier A", B: "supplier B", Split: "both suppliers" };

/** The parts of a material that are set together: [name, its keys, what it reads as]. */
const PARTS = [
  ["lot", ["lot", "size"], (mat, m) => LOTS[mat.lot] ?? `${formatNumber(mat.size)} ${UNITS[m]}`],
  ["lot limits", ["least", "most", "round"]],
  ["safety stock", ["ss"], ({ ss }, m) => `${formatNumber(ss)} ${UNITS[m]}`],
  ["delivery time", ["lead"], ({ lead }) => lead + " days"],
  ["supplier", ["allocation", "quota"], ({ allocation }) => VENDORS[allocation]],
  ["speed", ["version", "anyVersion"], ({ version }) => (version ? "high speed" : "standard")],
];
const NAMED = PARTS.flatMap(([, keys]) => keys);
function putBack(object, old, key) {
  if (old[key] === undefined) {
    delete object[key];
  } else {
    object[key] = clone(old[key]);
  }
}
/** Older games lack settings that are off by default: missing, off and 0 read the same. */
const pick = (object, keys) => keys.map((key) => object[key] || null);

/**
 * What the player set differently, one entry per setting:
 * { key, name, from, to, take(config) } where `take` puts the value of `base` back into a config.
 */
export function editsBetween(base, plan) {
  const edits = [];
  const add = (key, name, from, to, take) => edits.push({ key, name, from, to, take });
  plan.shifts.forEach((shift, line) => {
    const old = base.shifts[line];
    if (shift.hours !== old.hours) {
      const text = ({ hours }) => formatNumber(hours) + " h";
      add(`hours.${line}`, LINE_NAMES[line] + " shifts", text(old), text(shift), (config) => {
        config.shifts[line].hours = old.hours;
      });
    }
    if (shift.weekend !== old.weekend) {
      const text = ({ weekend }) => (weekend ? "works" : "closed");
      add(`weekend.${line}`, LINE_NAMES[line] + " weekend", text(old), text(shift), (config) => {
        config.shifts[line].weekend = old.weekend;
      });
    }
  });
  plan.mats.forEach((mat, m) => {
    const old = base.mats[m];
    const others = [...new Set([...Object.keys(mat), ...Object.keys(old)])].filter((key) => !NAMED.includes(key));
    for (const [name, keys, read] of [...PARTS, ["other settings", others]]) {
      const isUnused = name === "lot" && read(old, m) === read(mat, m); // only a fixed lot has a size
      if (!isUnused && !same(pick(mat, keys), pick(old, keys))) {
        const [from, to] = read ? [read(old, m), read(mat, m)] : ["", "changed"];
        add(`${name}.${m}`, `${MATERIAL_NAMES[m]} ${name}`, from === to ? "" : from, from === to ? "changed" : to, (config) => {
          for (const key of keys) {
            putBack(config.mats[m], old, key);
          }
        });
      }
    }
    if ((plan.limits[m] ?? null) !== (base.limits[m] ?? null)) {
      const text = (q) => (q == null ? "no limit" : `${formatNumber(q)} ${UNITS[m]}`);
      const name = MATERIALS[m].store ?? MATERIAL_NAMES[m] + " store";
      add(`room.${m}`, name, text(base.limits[m]), text(plan.limits[m]), (config) => {
        config.limits[m] = base.limits[m];
      });
    }
  });
  const known = ["shifts", "mats", "limits", "world", "scene"];
  const names = { orders: "Demand and receipts", site: "Dock, trucks and prices", plant: "Cleaning and crew" };
  const rest = [...new Set([...Object.keys(plan), ...Object.keys(base)])].filter((key) => !known.includes(key));
  for (const key of rest) {
    if (!same(plan[key] ?? null, base[key] ?? null)) {
      add(key, names[key] ?? "Other rules", "", "changed", (config) => {
        putBack(config, base, key);
      });
    }
  }
  return edits;
}

/** The plan with one of its edits taken back, ready to run. */
export function without(plan, edit) {
  const config = clone(plan);
  edit.take(config);
  config.orders = config.orders.filter((order) => order.type < 3 || order.locked);
  return prepareConfig(config);
}

/** Adds up day by day. */
const running = (list) => {
  let total = 0;
  return list.map((value) => (total += value));
};
const perDay = (run, read) => run.snap.map((snap) => read(snap));
const lotsOf = (run, line) =>
  running(
    run.snap.map((_, day) =>
      sum(run.orders, ({ ops, dropped, startAt }) =>
        ops?.at(-1).line === line && dropped == null && startAt != null && Math.floor(startAt / 86400) === day ? 1 : 0,
      ),
    ),
  );
const lateOf = (run) =>
  running(run.snap.map((_, day) => sum(run.sales, (sale) => (sale.d === day ? (sale.late ?? 0) : 0))));

/** What can fall over, along the flow. `good`: 1 if more is better, -1 if less is, 0 if it depends. */
function measuresOf({ config }) {
  const lines = config.shifts.flatMap((_, line) => {
    const hours = (key) => (run) => running(perDay(run, ({ lines }) => lines[line][key] ?? 0));
    const name = LINE_NAMES[line];
    return [
      { key: "lots", line, name: `${name}: lots started`, unit: "", least: 1, scale: 4, good: 0, read: (run) => lotsOf(run, line) },
      { key: "used", line, name: `${name} works`, unit: "h", least: 2, scale: 25, good: 0, read: hours("used") },
      { key: "blocked", line, name: `${name} blocked`, unit: "h", least: 2, scale: 12, good: -1, read: hours("blocked") },
      { key: "starved", line, name: `${name} waits for material`, unit: "h", least: 2, scale: 12, good: -1, read: hours("starved") },
    ];
  });
  const stores = config.mats.flatMap((_, m) => {
    const room = config.limits[m];
    return MATERIALS[m].level < 3 && room
      ? [
          {
            key: "stock",
            store: m,
            name: `${MATERIAL_NAMES[m]} in stock`,
            unit: UNITS[m],
            least: 0.03 * room,
            scale: 0.25 * room,
            good: 0,
            read: (run) => perDay(run, ({ stock }) => stock[m]),
            total: (series) => sum(series, (q) => q) / series.length,
          },
        ]
      : [];
  });
  return [...lines, ...stores];
}

const compare = (measure, base, run) => {
  const [before, after] = [measure.read(base), measure.read(run)];
  const total = measure.total ?? ((series) => series.at(-1));
  const [from, to] = [total(before), total(after)];
  const change = to - from;
  const visible = Math.max(measure.least / 4, Math.abs(change) / 10);
  const day = Math.abs(change) < measure.least ? -1 : after.findIndex((value, k) => Math.abs(value - before[k]) > visible);
  const { key, line, store, name, unit, good } = measure;
  return { key, line, store, name, unit, from, to, change, day: day < 0 ? null : day, good, size: Math.abs(change) / measure.scale };
};

/**
 * The dominoes: up to `most` effects inside the plant in the order in which they began, then always what
 * the customers and the purse got, also if that is nothing. What an edit was meant to move is listed as well,
 * even if it did not: more hours for a line that works no more.
 * [{ key, line, store, name, unit, from, to, change, day, good, size }]
 */
export function dominoes(base, run, edits = [], most = 5) {
  const aims = edits.map(({ key }) => {
    const [part, index] = key.split(".").map((text, k) => (k ? Number(text) : text));
    const line = 2 - MATERIALS[index]?.level;
    return {
      hours: `used ${index}`,
      weekend: `used ${index}`,
      speed: `used ${line}`,
      lot: `lots ${line}`,
      room: `stock ${index}`,
      "safety stock": `stock ${index}`,
    }[part];
  });
  const isAim = ({ key, line, store }) => aims.includes(`${key} ${line ?? store}`);
  const inside = measuresOf(run)
    .map((measure) => [measure, compare(measure, base, run)])
    .filter(([measure, { change }]) => Math.abs(change) >= measure.least || isAim(measure))
    .map(([, effect]) => effect)
    .sort((a, b) => isAim(b) - isAim(a) || b.size - a.size)
    .slice(0, most)
    .sort((a, b) => (a.day ?? -1) - (b.day ?? -1) || (a.line ?? 9) - (b.line ?? 9));
  const late = compare({ key: "late", name: "Late packs", unit: "packs", least: 1, scale: 40, good: -1, read: lateOf }, base, run);
  const money = run.kpi.siteCost != null && base.kpi.siteCost != null ? "siteCost" : "cost";
  const [from, to] = [base.kpi[money], run.kpi[money]];
  const spend = {
    key: "money",
    name: money === "cost" ? "Purchase spend" : "Total cost",
    unit: "€",
    from,
    to,
    change: to - from,
    day: null,
    good: -1,
    size: 0,
  };
  return [...inside, late, ...(Math.abs(to - from) >= Math.max(1, 0.005 * from) ? [spend] : [])];
}
