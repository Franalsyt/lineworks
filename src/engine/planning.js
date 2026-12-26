import { ELEMENT_NAMES, MATERIALS, UNITS, planningOrder } from "./catalog.js";
import { forecastLeft, forecastLines } from "./forecast.js";
import { linkSupply } from "./links.js";
import { scrapFactor } from "./prepare.js";
import {
  byLevel,
  clone,
  dayCode,
  formatNumber,
  isBought,
  isPlannedAhead,
  isToOrder,
  minus,
  round6,
  sum,
  times,
} from "./util.js";

const EPS = 1e-6;

/**
 * The three zones of a buffer (MRP type DD), for a material with `buffer: { use, factor, spread, cycle }`.
 * Yellow is what is used during one lead time, red the reserve below it, green what an order adds.
 */
export function bufferZones({ buffer, vendors, usePIR, lead, lot, size }) {
  const { use, factor, spread, cycle } = buffer;
  const leads = usePIR ? vendors.filter(({ allowed }) => allowed).map((vendor) => vendor.lead) : [lead];
  const days = Math.ceil(Math.max(1, ...leads));
  const base = use * days * factor;
  const up = (qty) => Math.ceil(round6(qty));
  return {
    lead: days,
    red: up(base * (1 + spread)),
    yellow: up(use * days),
    green: up(Math.max(base, use * cycle, lot === "FX" ? size : 0)),
  };
}

const isWorkday = (day) => ((day % 7) + 7) % 7 < 5;

/**
 * The first day the time fence of a material does not protect: `fence` workdays from `today` on. Within the
 * fence a replan leaves proposals as they are and adds none; what is missing there is planned on this day.
 */
export function fenceEnd({ fence = 0, mrp }, today) {
  let day = today;
  for (let left = mrp === "PD" ? fence : 0; left > 0; day++) {
    left -= isWorkday(day) ? 1 : 0;
  }
  return day;
}

/** The last day a lot of this procedure covers when it is first needed on `day`: a week, the month or the day. */
const periodEnd = ({ lot }, day) => (lot === "WB" ? day - (day % 7) + 6 : lot === "MB" ? 27 : day);

/**
 * A need in lots: rounded up to the rounding value, none below the smallest and none above the largest lot.
 * Fixed lots and the master schedule have their own quantities. Without limits it is one lot.
 */
export function lotSizes({ lot, mrp, size, least = 0, most = 0, round = 0 }, qty) {
  if (lot === "FX") {
    return times(Math.max(1, Math.ceil(qty / size - 1e-10)), () => size);
  }
  if (mrp === "M0" || !(least || most || round)) {
    return [round6(qty)];
  }
  const up = (n) => (round ? Math.ceil(n / round - EPS) * round : n);
  const largest = most ? (round ? Math.floor(most / round + EPS) * round : most) : Infinity;
  const whole = largest < Infinity ? Math.max(0, Math.ceil(qty / largest - EPS) - 1) : 0;
  const rest = round6(Math.min(largest, Math.max(up(least), up(whole ? qty - whole * largest : qty))));
  return [...times(whole, () => largest), rest];
}

/**
 * The production version of an order: the one set for the material or, with `anyVersion`, the first whose
 * dates and lot sizes allow it. `isFit` tells if the version allows it at all.
 */
export function versionFor({ versions, version, anyVersion }, day, qty) {
  const allows = ({ from, to, min, max }) => day >= from && day <= to && qty >= min && qty <= max;
  const first = anyVersion ? versions.findIndex(allows) : -1;
  const index = first < 0 ? version : first;
  return { index, isFit: allows(versions[index]) };
}

/** A first value for `use`: what the opening plan needs of a material per day, with one decimal. */
export function averageUse(config, material) {
  const { gross } = createPlanner(clone(config), { numbered: true });
  return Math.max(0.1, Math.round((sum(gross[material], (qty) => qty) / 28) * 10) / 10);
}

/**
 * MRP: explodes demand into requirements, then covers shortages with purchase and production
 * orders. Execution keeps the returned planner and calls it again when new needs appear.
 *
 * Every order has a record in `book` with its number and its life: made (proposed), placed
 * (purchase placed or job released), dropped. Nothing arrives or runs before it is placed. In
 * automatic mode the planner places each order itself on its release day.
 *
 * With `numbered`, texts use the stable number (PK420-D09-1: material, due day, rank), each order is
 * linked to its demand, and wait time runs around the clock. Without it, all is as in the original app:
 * a plain counter, and eight hours of waiting count as one day.
 */
export function createPlanner(config, { numbered = false } = {}) {
  const mats = [...config.mats];
  const sequence = planningOrder(mats.length);
  let { orders, shifts, manual, plant, quality, site } = config;
  let origin = 0; // first day the current plan covers; moves forward when replanning
  let hoursFixedTo = -1;
  const openHours = (line, day) => {
    if (day >= 0 && day <= hoursFixedTo) {
      return capacity[line][day]; // a shift that has begun keeps its hours
    }
    const shift = shifts[line];
    return (shift.weekend || ((day % 7) + 7) % 7 < 5) &&
      !(shift.out >= 0 && day >= shift.out && day < shift.out + shift.span)
      ? shift.hours
      : 0;
  };
  const workdaysBefore = (day, count) => {
    let date = day;
    for (; count > 0; ) {
      date--;
      if (((date % 7) + 7) % 7 < 5) {
        count--;
      }
    }
    return date;
  };
  function startFromFinish(finish, op) {
    let left = op.hrs;
    for (let guard = 0; guard < 120 && left > 1e-8; guard++) {
      const day = Math.ceil(finish) - 1;
      const hours = openHours(op.line, day);
      if (hours > 0 && left <= (finish - day) * hours + 1e-8) {
        return Math.max(day, finish - left / hours);
      }
      left -= (finish - day) * hours;
      finish = day;
    }
    return finish;
  }
  /** When a line opens: at 06:00, or earlier if its hours would not fit in the day. */
  const opensAt = (line, day) => Math.min(6, 24 - openHours(line, day));
  /** A point of the plan is a day and the share of its shift that is over. In hours since the start: */
  const hourOf = (line, day, share) => day * 24 + opensAt(line, day) + share * openHours(line, day);
  function pointAt(line, hour) {
    const day = Math.floor(hour / 24);
    const open = openHours(line, day);
    const share = open ? (hour - day * 24 - opensAt(line, day)) / open : 0;
    return day + Math.max(0, Math.min(1, share));
  }
  /**
   * Until when an operation must be done, so that its wait is over when the next one starts at `start`. After
   * the last operation, `start` is the end of the shift on the due day.
   */
  function doneBefore(start, op, next) {
    if (!op.wait || !numbered) {
      return start - op.wait / 8;
    }
    const day = next ? Math.floor(start) : start - 1;
    return pointAt(op.line, hourOf((next ?? op).line, day, start - day) - op.wait);
  }
  /** When the next operation can start after one that ended at `end`. */
  function readyAfter(end, op, next) {
    if (!op.wait || !numbered) {
      return end + op.wait / 8;
    }
    const day = Math.ceil(end) - 1; // the end of a shift belongs to its own day
    return pointAt((next ?? op).line, hourOf(op.line, day, end - day) + op.wait);
  }
  const plan = [];
  const jobs = [];
  const receipts = [];
  const requirements = [];
  const issues = [];
  let lastOrder = 0;
  /** Finished stock that belongs to a customer order. The plant tells, once it has stock. */
  let ownedBy = () => 0;
  const openQty = (order) => (order.finish == null ? round6(order.q - (order.posted || 0)) : 0);
  // Where execution stands. Set by at().
  let clock = 0;
  let today = 0;
  let trucksDone = false;
  const book = [];
  const taken = new Set(); // numbers in use, and those of rejected proposals
  let reserved = new Set(); // numbers of the fixed lines in the planning data
  const declined = []; // rejected proposals, until the next replan
  const versions = [];
  const reservations = [];
  const sales = [];
  const gross = mats.map(() => times(28));
  const supply = mats.map(() => times(28));
  const projected = mats.map(() => times(28));
  const load = shifts.map(() => times(28));
  const capacity = shifts.map((_, line) => times(28, (day) => openHours(line, day)));
  const recordOf = (order) => book[order.id - 1];
  const label = (order) => "Order " + (numbered ? recordOf(order).no : order.id);
  const isPlaced = (order) => recordOf(order).placed != null;
  const isManual = (order) => !!(order.ops ? manual?.make : manual?.buy);
  /** What has been issued to a job by hand and is still waiting at its line, of one component. */
  const stagedQty = (job, m) => sum(job.staged?.[m] ?? [], (piece) => piece.q);
  /** What a job still has to take from stock: its requirement, less what already waits at its line. */
  function stillNeeded(job, item, share) {
    const need = item.q * share * allowance(job);
    const there = job.staged ? stagedQty(job, item.m) : 0;
    return there ? Math.max(0, need - there) : need;
  }
  const find = (no) => book.findLast((record) => record.no === no && record.dropped == null);
  function freeNumber(material, day) {
    const stem = MATERIALS[material].code.replace("-", "") + "-" + dayCode(day) + "-";
    let rank = 1;
    while (taken.has(stem + rank) || reserved.has(stem + rank)) {
      rank++;
    }
    return stem + rank;
  }
  function addRequirement(material, day, qty, why, ref = "") {
    day = Math.max(origin, day);
    if (day < 28) {
      gross[material][day] = round6(gross[material][day] + qty);
      requirements.push({ m: material, d: day, q: qty, why, ref });
    }
  }
  function addSupply(material, day, qty, kind, fixed, extra = {}, no = freeNumber(material, day)) {
    const order = {
      id: ++lastOrder,
      m: material,
      d: day,
      q: round6(qty),
      kind,
      fixed,
      finish: null,
      start: null,
      ...extra,
    };
    plan.push(order);
    taken.add(no);
    book.push({ order, no, made: clock, placed: null, byHand: false, dropped: null });
    if (day < 28) {
      const bucket = Math.max(origin, day);
      supply[material][bucket] = round6(supply[material][bucket] + order.q);
    }
    return order;
  }
  function addReceipt(material, day, qty, kind, fixed, extra = {}, no) {
    const arrival = truckDay(extra.arrival ?? day);
    const receipt = addSupply(material, day, qty, kind, fixed, { release: null, ...extra, arrival }, no);
    receipts.push(receipt);
    const record = recordOf(receipt);
    record.value = receipt.price == null ? 0 : qty * receipt.price;
    if (fixed && kind !== "Purchase req.") {
      record.placed = clock; // already with the supplier, or in the building
    }
    return receipt;
  }
  /** Trucks unload once a day, so nothing can arrive on a day whose trucks have been. */
  const truckDay = (day) => (trucksDone && day <= today ? today + 1 : day);
  const leadOf = (material, vendor) => {
    const mat = mats[material];
    return (mat.usePIR ? mat.vendors[vendor].lead : mat.lead) + mat.vendors[vendor].delay;
  };
  function planPurchase(material, day, qty, earliest, why) {
    const mat = mats[material];
    const validOn = Math.max(day, today); // an overdue need is met from today on
    const vendors = mat.vendors
      .map((vendor, index) => ({ i: index, ...vendor, lt: mat.usePIR ? vendor.lead : mat.lead }))
      .filter((vendor) => vendor.allowed && validOn >= vendor.from && validOn <= vendor.to);
    if (!vendors.length) {
      issues.push({
        m: material,
        d: day,
        msg: "No approved supplier for " + formatNumber(qty) + " " + UNITS[material],
      });
      return addSupply(material, day, qty, "No source", false, { invalid: true, why });
    }
    const split = mat.allocation === "Split" && vendors.length === 2;
    if (!split) {
      vendors.sort((a, b) => +(b.i === +(mat.allocation === "B")) - +(a.i === +(mat.allocation === "B")));
    }
    const firstShare = split
      ? MATERIALS[material].whole
        ? Math.round((qty * mat.quota) / 100)
        : round6((qty * mat.quota) / 100)
      : qty;
    for (let k = 0; k < (split ? 2 : 1); k++) {
      const vendor = vendors[k];
      const share = k ? minus(qty, firstShare) : firstShare;
      if (share <= 0) {
        continue;
      }
      const release = Math.max(earliest, day - vendor.lt);
      const arrival = release + vendor.lt + vendor.delay;
      addReceipt(material, day, share, "Purchase req.", false, {
        vendor: vendor.i,
        price: vendor.price,
        release,
        arrival,
        why,
      });
    }
  }
  function addLoad(ready, ops) {
    let cursor = ready;
    for (const [k, op] of ops.entries()) {
      let hours = op.hrs;
      for (; hours > 1e-8 && cursor < 28; ) {
        const onDay = Math.floor(cursor);
        const open = openHours(op.line, onDay);
        const worked = Math.min(hours, open * (1 + onDay - cursor));
        load[op.line][onDay] += worked;
        hours -= worked;
        cursor = hours > 1e-8 || !open ? onDay + 1 : cursor + worked / open;
      }
      cursor = readyAfter(cursor, op, ops[k + 1]);
    }
  }
  function planJob(material, day, qty, kind, fixed, earliest, why, no) {
    const mat = mats[material];
    const validOn = Math.max(day, today);
    const { index, isFit } = versionFor(mat, validOn, qty);
    const version = mat.versions[index];
    if (quality && MATERIALS[material].level === 2 && qty > tankOf(material) + EPS) {
      const sizes =
        formatNumber(qty) + " g does not fit its tank of " + formatNumber(tankOf(material)) + " g.";
      throw Error("A batch of " + sizes + " Use a smaller lot or order.");
    }
    if (!isFit && !fixed) {
      issues.push({
        m: material,
        d: day,
        msg:
          (mat.anyVersion ? "No version allows " : "Version " + (index ? "B" : "A") + " excludes ") +
          formatNumber(qty) +
          " " +
          UNITS[material] +
          " on " +
          dayCode(day),
      });
      return addSupply(material, day, qty, "Invalid version", false, { invalid: true, why });
    }
    const ops = version.ops.map((op) => ({ ...op, hrs: op.setup + qty / op.rate }));
    let ready = workdaysBefore(day, mat.make);
    if (mat.schedule === "Routing") {
      ready = day + 1;
      for (let k = ops.length - 1; k >= 0; k--) {
        ready = startFromFinish(doneBefore(ready, ops[k], ops[k + 1]), ops[k]);
      }
    }
    ready = Math.max(earliest, ready);
    const release = Math.floor(ready + 1e-8);
    const bom = version.bom
      .map((item) => ({ m: item.m, q: round6(qty * item.q) }))
      .filter((item) => item.q > 0);
    const job = addSupply(
      material,
      day,
      qty,
      kind,
      fixed,
      {
        release,
        ready,
        bom,
        ops,
        step: 0,
        left: ops[0].hrs,
        why,
        ...(numbered && index && { version: index }), // left out for the first one
      },
      no,
    );
    for (const item of bom) {
      addRequirement(item.m, release, item.q * allowance(job), "Dependent req.", label(job));
    }
    jobs.push(job);
    addLoad(ready, ops);
    return job;
  }
  const allowance = (job) => scrapFactor(quality, job);
  const tankOf = (material) => config.limits?.[material] ?? Infinity;
  /** Bulk is made in batches: as few as the tank allows, none below its minimum fill. */
  function batchSizes(qty, tank) {
    const most = Math.min(quality.most, tank);
    const count = Math.max(1, Math.ceil(qty / most - EPS));
    const size = Math.max(Math.min(quality.least, most), Math.ceil(qty / count - EPS));
    return times(count, () => size);
  }
  function coverShortage(material, day, qty, earliest, why) {
    // What is made for one customer order is made in exactly its quantity.
    const mat = isToOrder(mats[material])
      ? { ...mats[material], lot: "EX", least: 0, round: 0 }
      : mats[material];
    const bought = isBought(mat);
    if (quality && MATERIALS[material].level === 2 && mat.lot !== "FX" && !bought) {
      for (const size of batchSizes(qty, tankOf(material))) {
        planJob(material, day, size, "Planned order", false, earliest, why);
      }
      return;
    }
    const largest = mat.lot === "FX" ? mat.size : mat.most || Infinity;
    if (plan.length + Math.max(1, Math.ceil(qty / largest - 1e-10)) > 2500) {
      throw Error("Over 2,500 proposals. Increase the lot size or reduce demand.");
    }
    for (const lotQty of lotSizes(mat, qty)) {
      if (isBought(mat)) {
        planPurchase(material, day, lotQty, earliest, why);
      } else {
        planJob(material, day, lotQty, "Planned order", false, earliest, why);
      }
    }
  }
  /**
   * The needs of a material per day as MRP nets them: with a safety time they count some workdays sooner, so
   * that supplies come before they are needed.
   */
  function neededBy(material) {
    const { early = 0 } = mats[material];
    if (!early) {
      return gross[material];
    }
    const needs = times(28);
    gross[material].forEach((qty, day) => {
      needs[Math.max(Math.min(day, origin), workdaysBefore(day, early))] += qty;
    });
    return needs.map(round6);
  }
  /**
   * What to order for a shortage of `short` on `day`: with weekly or monthly lots all that will be short by
   * the end of the period. change(day) is by how much the balance moves on a later day.
   */
  function shortInPeriod(mat, day, short, change) {
    let most = short;
    let now = short;
    for (let next = day + 1; next <= periodEnd(mat, day); next++) {
      now = round6(now - change(next));
      most = Math.max(most, now);
    }
    return most;
  }
  // ---- Make-to-order: a segment of its own for each customer order ----
  function coverSales(material, earliest) {
    const { early = 0 } = mats[material];
    for (const sale of sales) {
      if (sale.m !== material || sale.left <= EPS) {
        continue;
      }
      const coming = sum(plan, (order) => (order.sale === sale.id && !order.invalid ? openQty(order) : 0));
      const refused = sum(declined, (entry) => (entry.sale === sale.id ? entry.q : 0));
      const short = round6(sale.left - ownedBy(sale.id, material) - coming - refused);
      if (short > EPS) {
        const before = plan.length;
        const day = Math.min(27, workdaysBefore(sale.d, early));
        coverShortage(material, day, short, earliest, "Sales order " + sale.id);
        plan.slice(before).forEach((order) => (order.sale = sale.id));
      }
    }
  }
  /**
   * Strategy 50: planned orders for the forecast that no customer order has used up, from day `from` on. They
   * stand in a planning segment: MRP orders their parts, and they can never be released.
   */
  function coverForecast(material, from) {
    netForecast(material).forEach((qty, day) => {
      if (day >= from && qty > 0) {
        const before = plan.length;
        coverShortage(material, day, qty, from, "Forecast, parts only");
        plan.slice(before).forEach((order) => (order.planning = true));
      }
    });
  }
  // ---- Master schedule: the player sets how much to make each week ----
  const byWeeks = (material) => mats[material].mrp === "M0";
  const spreads = []; // per material and week: { key, pieces }, the week's quantity per day
  /** The days a product can be finished on: those on which its last line works. */
  function finishDays(material, week) {
    const mat = mats[material];
    const days = times(7, (k) => week * 7 + k);
    const bought = isBought(mat);
    const { line } = mat.versions[mat.version].ops.at(-1);
    const open = bought ? [] : days.filter((day) => openHours(line, day) > 0);
    return open.length ? open : days.slice(0, 5);
  }
  /** Spreads a week evenly over its working days. Days that are over keep what they had. */
  function weekPieces(material, week) {
    const { weeks, lot, size } = mats[material];
    const days = finishDays(material, week);
    const step = lot === "FX" ? size : 1;
    const target = Math.ceil(weeks[week] / step - EPS);
    const key = JSON.stringify([target, step, days]);
    const known = (spreads[material] ??= [])[week];
    if (known?.key === key) {
      return known.pieces;
    }
    const open = known ? days.filter((day) => day >= today) : days;
    if (!open.length) {
      return known.pieces;
    }
    const pieces = times(7, (k) => (known && week * 7 + k < today ? known.pieces[k] : 0));
    const left = Math.max(0, target - sum(pieces, (qty) => qty) / step);
    open.forEach((day, k) => {
      const until = (count) => Math.round((left * count) / open.length);
      pieces[day - week * 7] = (until(k + 1) - until(k)) * step;
    });
    spreads[material][week] = { key, pieces };
    return pieces;
  }
  /** Proposes what is still missing of each week: its quantity less every order for that week. */
  function coverWeeks(material, earliest) {
    const have = times(28);
    const count = (day, slot, qty) => {
      const at = slot != null && Math.floor(slot / 7) === Math.floor(day / 7) ? slot : day;
      if (at < 28) {
        have[at] += qty;
      }
    };
    for (const order of plan) {
      if (order.m === material && !order.invalid && order.kind !== "Quality release") {
        count(order.d, order.slot, order.q);
      }
    }
    for (const [entry, qty] of declinedParts(material)) {
      count(entry.d, entry.slot, qty);
    }
    for (let week = 0; week < 4; week++) {
      const need = weekPieces(material, week).map((qty, k) => qty - have[week * 7 + k]);
      // An order larger than its day's share makes the later days smaller, then the earlier ones.
      need.forEach((over, k) => {
        for (const other of [...times(6 - k, (n) => k + n + 1), ...times(k, (n) => k - n - 1)]) {
          if (need[k] < -EPS && need[other] > EPS) {
            const part = Math.min(-need[k], need[other]);
            need[other] -= part;
            need[k] += part;
          }
        }
      });
      need.forEach((qty, k) => {
        if (qty > EPS) {
          const day = week * 7 + k;
          const before = plan.length;
          const text = "Master schedule, week " + (week + 1);
          coverShortage(material, day, round6(qty), earliest, text);
          plan.slice(before).forEach((order) => (order.slot = day));
        }
      });
    }
  }
  const reserveLineNumbers = () => {
    reserved = new Set(orders.filter((line) => line.type >= 3 && line.locked).map((line) => line.id));
  };
  reserveLineNumbers();
  mats.forEach((mat, material) => {
    if (mat.quality && mat.release >= 0 && mat.release < 28) {
      addReceipt(material, mat.release, mat.quality, "Quality release", true);
    }
  });
  /** Receipts and jobs entered by hand. They keep their date and quantity. */
  function addFixed(line, earliest) {
    const { m: material, d: day, q: qty, type, id } = line;
    if (type >= 7) {
      return planJob(material, day, qty, ELEMENT_NAMES[type], true, earliest, "Firm receipt", id);
    }
    const receipt = addReceipt(
      material,
      day,
      qty,
      ELEMENT_NAMES[type],
      true,
      {
        price: type === 5 ? 0 : (line.price ?? mats[material].vendors[0].price),
        vendor: line.vendor,
      },
      id,
    );
    if (type === 4 && (manual?.buy || clock > 0)) {
      receipt.release = Math.max(today, day - leadOf(material, line.vendor ?? 0)); // when to place it
      if (clock > 0) {
        startLeadTime(receipt); // entered during the run, so not ordered before now
      }
    }
    return receipt;
  }
  orders.forEach((order) => {
    const { m: material, d: day, q: qty, type } = order;
    if (type === 0) {
      sales.push({ ...order, left: qty });
      addRequirement(material, day, qty, ELEMENT_NAMES[type]);
    } else if (type === 2) {
      reservations.push({ ...order, left: qty });
      addRequirement(material, 0, qty, "Reservation", dayCode(day) + " issue");
    } else if (type >= 3 && order.locked) {
      addFixed(order, 0);
    }
  });
  const netForecast = (material) => forecastLeft(orders, sales, material, mats[material]);
  const addForecast = (from) =>
    mats.forEach((_, material) => {
      const net = netForecast(material);
      for (let day = from; day < 28; day++) {
        if (net[day] > 0) {
          addRequirement(material, day, net[day], "Net forecast");
        }
      }
    });
  addForecast(0);
  sales.sort((a, b) => a.d - b.d);
  reservations.sort((a, b) => a.d - b.d);
  sequence.forEach((material) => {
    const mat = mats[material];
    if (byWeeks(material)) {
      coverWeeks(material, 0);
    }
    if (isToOrder(mat)) {
      // Opening stock belongs to no customer order, so it covers none.
      coverSales(material, 0);
      if (isPlannedAhead(mat)) {
        coverForecast(material, 0);
      }
      projectOne(material, mat.stock, 0);
      return;
    }
    let balance = mat.stock;
    const needs = neededBy(material);
    const change = (day) => supply[material][day] - needs[day];
    for (let day = 0; day < 28; day++) {
      balance = round6(balance + supply[material][day] - needs[day]);
      if (mat.mrp === "PD" && balance < mat.ss - 1e-7) {
        const before = supply[material][day];
        coverShortage(
          material,
          day,
          shortInPeriod(mat, day, mat.ss - balance, change),
          0,
          "Net need " + formatNumber(mat.ss - balance) + " on " + dayCode(day),
        );
        balance = round6(balance + supply[material][day] - before);
      }
      projected[material][day] = balance;
    }
    if (mat.early) {
      projectOne(material, mat.stock, 0); // on the days of the needs themselves
    }
  });
  // ---- From proposal to commitment ----
  /** Tells the planner the time before anything below is called. */
  function at(time, day, trucksHaveBeen) {
    clock = time;
    today = day;
    trucksDone = trucksHaveBeen;
  }
  /** A purchase ordered late arrives late: the supplier's lead time starts today. */
  function startLeadTime(order) {
    order.arrival = truckDay(Math.max(order.arrival, today + leadOf(order.m, order.vendor ?? 0)));
  }
  /** Automatic mode: place every order whose release day has come. */
  function placeDue() {
    for (const order of plan) {
      if (order.planning) {
        continue;
      }
      if (!order.invalid && !isPlaced(order) && !isManual(order) && (order.release ?? 0) <= today) {
        const record = recordOf(order);
        record.placed = clock;
        if (!order.ops && order.release < today && record.made < clock) {
          startLeadTime(order); // it was waiting for the player until now
        }
      }
    }
  }
  function openProposal(no) {
    const record = find(no);
    if (record?.order.planning) {
      throw Error("Order " + no + " only plans parts, so it cannot be released or changed.");
    }
    if (!record || record.placed != null || record.order.invalid) {
      throw Error(
        "Order " + no + (record?.placed != null ? " is already placed." : " is not an open proposal."),
      );
    }
    return record;
  }
  /** The player's decision. */
  function place(no) {
    const record = openProposal(no);
    const { order } = record;
    record.placed = clock;
    record.byHand = true;
    if (!order.ops) {
      startLeadTime(order);
    }
  }
  /** Proposes invalid proposals due by `day` again: by now their version or supplier may be valid. */
  function retryInvalid(day) {
    const again = book.filter(
      ({ dropped, placed, order }) =>
        dropped == null && placed == null && order.invalid && !order.fixed && order.d <= day,
    );
    again.forEach((record) => drop(record, "Replanned"));
    const told = issues.length;
    for (const { order } of again) {
      const known = book.length;
      coverShortage(order.m, order.d, order.q, day, order.why);
      if (order.slot != null) {
        book.slice(known).forEach((record) => (record.order.slot = order.slot));
      }
      if (order.sale) {
        book.slice(known).forEach((record) => (record.order.sale = order.sale));
      }
      if (order.planning) {
        book.slice(known).forEach((record) => (record.order.planning = true));
      }
    }
    // Still impossible: that was reported before, so once is enough.
    const isNew = ({ m, msg }) => !issues.slice(0, told).some((issue) => issue.m === m && issue.msg === msg);
    issues.push(...issues.splice(told).filter(isNew));
  }
  function drop(record, reason) {
    const { order } = record;
    record.dropped = clock;
    record.reason = reason;
    if (reason !== "Rejected") {
      taken.delete(record.no); // a rejected number is free again after the next replan
    }
    for (const list of [plan, jobs, receipts]) {
      const index = list.indexOf(order);
      if (index >= 0) {
        list.splice(index, 1);
      }
    }
    for (let k = requirements.length - 1; k >= 0; k--) {
      if (requirements[k].ref === label(order)) {
        requirements.splice(k, 1);
      }
    }
  }
  /** The need stays open, but is not proposed again before the next replan. */
  function reject(no) {
    const record = openProposal(no);
    const { m, d, q, slot, sale } = record.order;
    drop(record, "Rejected");
    declined.push({
      no,
      m,
      d,
      q,
      ...(slot == null ? {} : { slot }),
      ...(sale && { sale }),
      feeds: record.feeds ?? [],
      spare: record.spare ?? 0,
    });
  }
  /**
   * What is left of each rejected need of a material: [entry, quantity]. The part for jobs that
   * are gone since is gone too, and together they never claim more than a job still needs.
   */
  function declinedParts(material) {
    const claimed = new Map(); // per job
    return declined
      .filter((entry) => entry.m === material)
      .map((entry) => [entry, declinedPart(entry, claimed)]);
  }
  function declinedPart({ m, q, feeds, spare }, claimed) {
    if (!feeds.length || byLevel(mats[m])) {
      return q;
    }
    const forJobs = sum(feeds, (feed) => {
      const job = find(feed.id)?.order;
      const need = sum(job?.bom ?? [], (item) =>
        item.m === m ? item.q * allowance(job) * (1 - issuedShare(job)) : 0,
      );
      const before = claimed.get(feed.id) ?? 0;
      const part = Math.min(feed.q, Math.max(0, need - before));
      claimed.set(feed.id, before + part);
      return part;
    });
    const wanted = q - sum(feeds, (feed) => feed.q) - spare + forJobs;
    return wanted > EPS ? round6(wanted + spare) : 0;
  }
  const declinedQty = (material) => sum(declinedParts(material), ([, qty]) => qty);
  const openOrders = (material) =>
    sum(plan, (order) => (order.m === material && !order.invalid ? openQty(order) : 0));
  /** Reorder level: proposes an order when stock plus open orders is below it. */
  function reorder(material, onHandQty, day) {
    const { rop } = mats[material];
    const position = round6(onHandQty + openOrders(material) + declinedQty(material));
    if (position < rop - EPS) {
      const text = "Position " + formatNumber(position) + " below " + formatNumber(rop);
      coverShortage(material, day, rop - position, today, text);
    }
  }
  /**
   * Buffer: when stock plus open orders, less the need, is not above red and yellow, proposes an order up
   * to the top of green. The need is what is due by now, and a later day within the lead time only if it
   * is a spike, more than half of red. Returns the figures it decided on.
   */
  function refill(material, onHandQty) {
    for (const record of book) {
      const { m, invalid, fixed } = record.order;
      if (m === material && invalid && !fixed && record.dropped == null) {
        drop(record, "Replanned"); // it brings nothing, and two of them could both become valid
      }
    }
    const { lead, red, yellow, green } = bufferZones(mats[material]);
    const needs = times(28);
    for (const job of jobs.filter(({ finish }) => finish == null)) {
      const share = (1 - issuedShare(job)) * allowance(job);
      const used = sum(job.bom, (item) =>
        item.m === material ? Math.max(0, item.q * share - stagedQty(job, item.m)) : 0,
      );
      needs[Math.min(27, Math.max(today, job.release))] += used;
    }
    const spikes = needs.slice(today + 1, today + lead + 1).filter((qty) => qty > red / 2);
    const reserved = sum(reservations, (entry) => (entry.m === material ? entry.left : 0));
    const demand = round6(needs[today] + sum(spikes, (qty) => qty) + reserved);
    const open = round6(openOrders(material));
    const flow = round6(onHandQty + open + declinedQty(material) - demand);
    if (flow <= red + yellow) {
      const text = "Buffer: flow " + formatNumber(flow) + " is at or below " + formatNumber(red + yellow);
      const missing = Math.ceil(red + yellow + green - flow);
      coverShortage(material, Math.min(27, today + lead), missing, today, text);
    }
    return { d: today, m: material, onHand: onHandQty, open, demand, flow, red, yellow, green };
  }
  /** Changes a proposal and fixes it: replanning no longer touches it. */
  function move(no, day, qty) {
    const { order } = openProposal(no);
    if (!(Number.isInteger(day) && day >= today && day < 28)) {
      throw Error("Choose a day from " + dayCode(today) + " to " + dayCode(27) + ".");
    }
    if (!(Number.isFinite(qty) && round6(qty) > 0)) {
      throw Error("The quantity must be above zero.");
    }
    if (order.ops) {
      if (!versionFor(mats[order.m], day, qty).isFit) {
        throw Error("The production version does not allow this quantity on " + dayCode(day) + ".");
      }
    } else if (order.vendor != null) {
      const { allowed, from, to } = mats[order.m].vendors[order.vendor];
      if (!allowed || day < from || day > to) {
        throw Error("The supplier is not approved for " + dayCode(day) + ".");
      }
    }
    const why = "Moved from " + formatNumber(order.q) + " on " + dayCode(order.d);
    const { sale } = order;
    drop(find(no), "Moved");
    if (order.ops) {
      planJob(order.m, day, qty, order.kind, true, today, why, no);
    } else {
      const lead = leadOf(order.m, order.vendor ?? 0);
      const { delay } = mats[order.m].vendors[order.vendor ?? 0];
      const release = Math.max(today, day - lead + delay);
      const { vendor, price } = order;
      const extra = { vendor, price, release, arrival: release + lead, why };
      addReceipt(order.m, day, qty, "Purchase req.", true, extra, no);
    }
    if (order.slot != null) {
      find(no).order.slot = order.slot; // it still stands for the same share of its week
    }
    if (sale) {
      find(no).order.sale = sale;
    }
  }

  // ---- Replanning from the actual state ----
  const lineKey = ({ type, m, d, q, locked, price, vendor, c }) =>
    JSON.stringify([type, m, d, q, type < 3 || !!locked, price, vendor, c]);
  /** What a replan may not change about the site: everything but forklifts, technicians and who goes first. */
  const fixedSite = (site) =>
    site && JSON.stringify({ ...site, forklifts: 0, rank: 0, repair: { ...site.repair, teams: 0 } });
  /** Takes over new planning data. Refuses to rewrite what has already happened. */
  function adopt(next, firstDay) {
    const refuse = (what) => {
      throw Error(what + " Plan production from day 1 to change it.");
    };
    next.mats.forEach((mat, material) => {
      const before = mats[material];
      if (clock > 0 && isToOrder(mat) !== isToOrder(before)) {
        refuse("The planning strategy of " + MATERIALS[material].name + " is fixed once the plant runs.");
      }
      if (["stock", "quality", "release"].some((key) => mat[key] !== before[key])) {
        refuse("The opening stock of " + MATERIALS[material].name + " is already on the floor.");
      }
      if (clock > 0 && mat.mrp === "M0" && before.mrp === "M0") {
        const week = mat.weeks.findIndex((qty, k) => k * 7 <= today && qty !== before.weeks[k]);
        if (week >= 0) {
          refuse("Week " + (week + 1) + " has begun, so its master schedule is frozen.");
        }
      }
    });
    if (JSON.stringify(next.limits) !== JSON.stringify(config.limits)) {
      refuse("Store capacities are fixed once the plant runs.");
    }
    // Before the site: a world also says which trucks stay away.
    if (JSON.stringify(next.world) !== JSON.stringify(config.world)) {
      throw Error(
        "Customers, suppliers and breakdowns are fixed once the plant runs. Plan production from day 1 to change them.",
      );
    }
    if (fixedSite(next.site) !== fixedSite(site)) {
      refuse("Trucks, dock, power and prices are fixed once the plant runs.");
    }
    if (JSON.stringify(next.customers) !== JSON.stringify(config.customers)) {
      refuse("Prices and fees of customers are fixed once the plant runs.");
    }
    if (next.shifts.length !== shifts.length) {
      refuse("The number of lines is fixed once the plant runs.");
    }
    const before = new Map(orders.map((line) => [line.id, line]));
    const after = new Map(next.orders.map((line) => [line.id, line]));
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
      (id) => !before.has(id) || !after.has(id) || lineKey(before.get(id)) !== lineKey(after.get(id)),
    );
    const name = (line) => ELEMENT_NAMES[line.type] + " " + line.id;
    for (const id of changed) {
      const was = before.get(id);
      const line = after.get(id);
      for (const version of [was, line]) {
        if (version && version.d < (version.type < 3 ? firstDay : today)) {
          refuse(name(version) + " is due on " + dayCode(version.d) + ", which is over.");
        }
      }
      if (was?.type < 3) {
        const entry = [...sales, ...reservations].find((candidate) => candidate.id === id);
        const used = entry ? minus(entry.q, entry.left) : 0;
        if (used > EPS && (!line || line.type !== was.type || line.m !== was.m || line.q < used - EPS)) {
          const what = site && was.type === 0 ? "been picked: " : "used ";
          refuse(name(was) + " has already " + what + formatNumber(used) + " " + UNITS[was.m] + ".");
        }
      } else {
        const record = find(id);
        if (record && !was && record.placed != null) {
          refuse("Order " + id + " is already placed.");
        }
        const order = record?.order;
        if (order && (order.unloaded || order.start != null || order.finish != null || order.staged)) {
          refuse(name(was ?? line) + " has already started or arrived.");
        }
      }
    }
    mats.splice(0, mats.length, ...next.mats);
    ({ orders, shifts, manual, plant, quality, site } = next);
    reserveLineNumbers();
    for (const id of changed) {
      const was = before.get(id);
      const line = after.get(id);
      for (const list of [sales, reservations]) {
        const index = list.findIndex((entry) => entry.id === id);
        const keep = index >= 0 && line && line.type === (list === sales ? 0 : 2);
        if (keep) {
          const entry = list[index];
          Object.assign(entry, line, { left: round6(entry.left + line.q - entry.q) });
          if (entry.left > EPS) {
            delete entry.finished;
          }
        } else if (index >= 0) {
          list.splice(index, 1);
        }
        if (!keep && line && line.type === (list === sales ? 0 : 2)) {
          list.push({ ...line, left: line.q });
        }
      }
      if (was?.type >= 3 || line?.type >= 3) {
        const record = find(id);
        if (record) {
          drop(record, "Changed");
        }
      }
    }
    sales.sort((a, b) => a.d - b.d);
    reservations.sort((a, b) => a.d - b.d);
    for (let line = 0; line < capacity.length; line++) {
      for (let day = today + 1; day < 28; day++) {
        capacity[line][day] = openHours(line, day);
      }
    }
    return changed.map((id) => after.get(id)).filter((line) => line && line.type >= 3 && line.locked);
  }
  /**
   * Customer orders that come in now; a replan has to follow. They are not in the planning data, so no
   * replan can delete or copy them.
   */
  function hear(list) {
    for (const { t, ...sale } of list) {
      sales.push({ type: 0, locked: true, ...sale, left: sale.q, known: t });
    }
    sales.sort((a, b) => a.d - b.d);
  }
  /** The share of a job whose components are issued. What was rejected has to be made again. */
  const issuedShare = (job) => (job.step === 0 ? ((job.issued || 0) - (job.rejected || 0)) / job.q : 1);
  /** Ends an order at the quantity it has: the rest of the need is open again. */
  function close(order, qty) {
    order.closedFrom ??= order.q;
    order.closedAt ??= clock;
    order.bom.forEach((item) => (item.q *= qty / order.q));
    order.q = qty;
  }
  let start = { day: 0, stock: mats.map((mat) => mat.stock) };
  function projectOne(material, balance, from) {
    for (let day = from; day < 28; day++) {
      balance = round6(balance + supply[material][day] - gross[material][day]);
      projected[material][day] = balance;
    }
  }
  /** Planned balance: from the last plan's starting stock, with all needs and supplies since. */
  function project() {
    mats.forEach((_, material) => projectOne(material, start.stock[material], start.day));
  }
  /**
   * Plans again from now. Kept: everything placed, everything fixed, stock on hand and work in
   * progress. Other proposals are dropped and proposed again where a need is still open.
   * onHand: free stock now, per material, including opening stock still staged at the dock.
   * shipped: today's deliveries have left, so new demand starts tomorrow.
   */
  function replan({ next = null, onHand, shipped, forgetRejected = false, why }) {
    const firstDay = shipped ? today + 1 : today;
    hoursFixedTo = today;
    const reorderDay = []; // per material, the first day of the reorder proposals to renew
    // Reorder level and buffer look at the level once a day, so their proposals stay as they are
    // unless the player changed the material, its receipts, or wants a rejected one back.
    const receiptsOf = (lines, m) => lines.filter((line) => line.m === m && line.type >= 3).map(lineKey);
    const unchanged = mats.map(
      (mat, m) =>
        !next ||
        (JSON.stringify(mat) === JSON.stringify(next.mats[m]) &&
          receiptsOf(orders, m).join() === receiptsOf(next.orders, m).join() &&
          !declined.some((entry) => entry.m === m)),
    );
    const renew = ({ m, d }) => (reorderDay[m] = Math.min(reorderDay[m] ?? today, d));
    for (const record of book) {
      if (record.dropped == null && record.placed == null && !record.order.fixed) {
        const { m, d, invalid, planning } = record.order;
        // The planning segment follows the forecast, so no time fence keeps what is in it.
        if (!invalid && !planning && d >= today && d < fenceEnd((next ?? { mats }).mats[m], today)) {
          continue; // the time fence protects it
        }
        if (byLevel(mats[record.order.m])) {
          if (unchanged[record.order.m]) {
            continue;
          }
          renew(record.order);
        }
        drop(record, "Replanned");
      }
    }
    project();
    const added = next ? adopt(next, firstDay) : [];
    if (forgetRejected) {
      for (const entry of declined.splice(0)) {
        taken.delete(entry.no);
        renew(entry);
      }
    }
    issues.length = 0;
    origin = today;
    start = { day: today, stock: onHand };
    for (const table of [gross, supply, load]) {
      table.forEach((row) => row.fill(0, today));
    }
    const history = requirements.filter((need) => need.d < today);
    requirements.splice(0, requirements.length, ...history);
    // The daily tables count overdue needs and supplies today. Overdue needs also remember their
    // own day, so an order that is still needed keeps its number.
    const lateNeed = mats.map(() => times(today));
    const owe = (material, day, qty, reason, ref) => {
      const late = day < today;
      addRequirement(material, day, qty, reason + (late ? " due " + dayCode(day) : ""), ref);
      if (late) {
        lateNeed[material][day] = round6(lateNeed[material][day] + qty);
      }
    };
    for (const sale of sales) {
      if (sale.left > EPS) {
        owe(sale.m, sale.d, sale.left, "Sales order");
      }
    }
    for (const entry of reservations) {
      if (entry.left > EPS) {
        addRequirement(entry.m, today, entry.left, "Reservation", dayCode(entry.d) + " issue");
      }
    }
    for (const order of plan) {
      const qty = openQty(order);
      if (qty > EPS) {
        const bucket = Math.max(today, order.d);
        supply[order.m][bucket] = round6(supply[order.m][bucket] + qty);
      }
    }
    for (const job of jobs) {
      const share = 1 - issuedShare(job);
      if (share > EPS && job.finish == null) {
        for (const item of job.bom) {
          owe(item.m, job.release, round6(stillNeeded(job, item, share)), "Dependent req.", label(job));
        }
      }
      if (job.step < job.ops.length) {
        const left = job.ops.slice(job.step).map((op, k) => ({
          ...op,
          hrs: k
            ? op.hrs
            : (job.begun ? 0 : op.setup) + (job.q + (job.rejected || 0) - (job.processed || 0)) / op.rate,
        }));
        addLoad(Math.max(today, job.ready), left);
      }
    }
    for (const line of added) {
      addFixed(line, today);
    }
    addForecast(firstDay);
    sequence.forEach((material) => {
      const mat = mats[material];
      if (byLevel(mat)) {
        if (reorderDay[material] != null) {
          if (mat.mrp === "DD") {
            refill(material, onHand[material]);
          } else {
            reorder(material, onHand[material], reorderDay[material]);
          }
        }
        return;
      }
      if (byWeeks(material)) {
        coverWeeks(material, today);
        return;
      }
      if (isToOrder(mat)) {
        coverSales(material, today);
        if (isPlannedAhead(mat)) {
          coverForecast(material, firstDay);
        }
        return;
      }
      const fence = fenceEnd(mat, today);
      const needs = neededBy(material);
      const skipped = times(28);
      for (const [entry, qty] of declinedParts(material)) {
        skipped[entry.d] += qty;
      }
      // What is due by today serves the overdue needs first, in order of their own day.
      let counted = supply[material][today]; // of what the daily tables have on today
      let balance = onHand[material] + counted;
      for (let day = 0; day < 28; day++) {
        const bucket = Math.max(today, day);
        balance += skipped[day];
        if (day < today) {
          balance -= lateNeed[material][day];
          counted -= lateNeed[material][day];
        } else {
          balance += supply[material][day] - needs[day] - (day === today ? counted : 0);
        }
        balance = round6(balance);
        const floor = day < today ? 0 : mat.ss; // safety stock is refilled from today on
        if (balance < floor - 1e-7 && (day >= fence || fence === today)) {
          const before = supply[material][bucket];
          const text = "Net need " + formatNumber(floor - balance) + " on " + dayCode(day);
          const short =
            day < today
              ? floor - balance
              : shortInPeriod(mat, day, floor - balance, (k) => supply[material][k] - needs[k] + skipped[k]);
          coverShortage(material, day, short, today, text);
          const added = round6(supply[material][bucket] - before);
          balance = round6(balance + added);
          if (day < today) {
            counted += added;
          }
        }
      }
    });
    saveVersion(why);
    link(onHand, firstDay);
  }
  function saveVersion(why) {
    if (numbered) {
      // What only plans parts will never be made, so it is no part of the plan to be measured against.
      const lines = plan
        .filter((order) => !order.planning)
        .map((order) => ({
          no: recordOf(order).no,
          m: order.m,
          d: order.d,
          q: order.q,
          kind: order.kind,
        }));
      versions.push({ t: clock, why, lines });
    }
  }
  /** Links every open order to its demand; see links.js. */
  function link(onHand, firstDay = today) {
    if (!numbered) {
      return;
    }
    const needs = [];
    mats.forEach((mat, material) => {
      if (!byLevel(mat) && !isToOrder(mat)) {
        needs.push({ m: material, d: today, q: mat.ss, kind: "Safety stock" });
      }
      const seg = isPlannedAhead(mat) ? "planning" : undefined;
      for (const line of forecastLines(orders, sales, material, mat, firstDay)) {
        needs.push({ m: material, ...line, kind: "Forecast", seg });
      }
    });
    for (const sale of sales) {
      const seg = isToOrder(mats[sale.m]) ? sale.id : undefined;
      needs.push({ m: sale.m, d: sale.d, q: sale.left, kind: "Sales order", id: sale.id, seg });
    }
    for (const entry of reservations) {
      needs.push({ m: entry.m, d: entry.d, q: entry.left, kind: "Reservation", id: entry.id });
    }
    for (const job of jobs) {
      const share = issuedShare(job);
      if (job.finish == null && share < 1) {
        for (const item of job.bom) {
          const open = stillNeeded(job, item, 1 - share);
          needs.push({
            m: item.m,
            d: job.release,
            q: open,
            kind: "Order",
            id: recordOf(job).no,
            parent: job,
            done: item.q * share * allowance(job) + stagedQty(job, item.m),
            per: (item.q * allowance(job)) / job.q,
          });
        }
      }
    }
    const supplies = mats.map((_, material) => ({ m: material, d: 0, q: onHand[material], order: null }));
    mats.forEach((mat, material) => {
      if (!isToOrder(mat)) {
        return;
      }
      for (const sale of sales) {
        const q = sale.m === material ? ownedBy(sale.id, material) : 0;
        if (q > EPS) {
          supplies.push({ m: material, d: 0, q, order: null, seg: sale.id });
          supplies[material].q = Math.max(0, minus(supplies[material].q, q));
        }
      }
    });
    for (const order of plan) {
      const seg = order.planning ? "planning" : isToOrder(mats[order.m]) ? order.sale : undefined;
      supplies.push({ m: order.m, d: order.d, q: openQty(order), order, done: order.posted || 0, seg });
    }
    const spare = (material) => ({ VB: "Reorder level", DD: "Buffer" })[mats[material].mrp] ?? "Extra stock";
    for (const [order, { done, covers, feeds, spare: left }] of linkSupply(
      sequence,
      needs,
      supplies,
      spare,
    )) {
      const received = done > EPS ? [{ kind: "Already received", id: null, d: null, q: round6(done) }] : [];
      Object.assign(recordOf(order), { covers: [...received, ...covers], feeds, spare: left });
    }
  }
  saveVersion("Opening plan");
  link(start.stock, 0);
  return {
    ownedStock: (read) => (ownedBy = read),
    retryInvalid,
    mats,
    sequence,
    openHours,
    opensAt,
    coverShortage,
    allowance,
    close,
    at,
    placeDue,
    place,
    move,
    reject,
    replan,
    hear,
    project,
    link,
    label,
    recordOf,
    isPlaced,
    declinedQty,
    reorder,
    refill,
    /** The planning data in force, for the fingerprint. */
    settings: () => ({
      mats,
      orders,
      shifts,
      manual,
      capacity,
      declined,
      ...(plant && { plant }),
      ...(quality && { quality }),
      ...(site && { site }),
    }),
    /** The site in force. The event loop asks for it all the time, so it does not go through settings(). */
    site: () => site,
    /** What the player does by hand, in force now. */
    manual: () => manual,
    book,
    versions,
    plan,
    jobs,
    receipts,
    requirements,
    issues,
    sales,
    reservations,
    gross,
    supply,
    projected,
    load,
    capacity,
    lastOrder: () => lastOrder,
    spend: () => sum(receipts, (receipt) => (isPlaced(receipt) ? recordOf(receipt).value : 0)),
  };
}
