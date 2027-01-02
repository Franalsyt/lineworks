import { DISPATCH_RULES, LINE_NAMES, MATERIALS, MATERIAL_NAMES, MEDICINES } from "./catalog.js";
import { costs, customerBill } from "./costs.js";
import { canCount } from "./drift.js";
import { createPlanner, fenceEnd } from "./planning.js";
import { openIssues } from "./prepare.js";
import { createSite } from "./site.js";
import { dayCode, formatNumber, hashText, isToOrder, minus, round6, sum, times } from "./util.js";

/**
 * Runs one 28-day plan and its execution. Pure: same input, same result.
 *
 * Two steps. First MRP (planning.js): explode demand into requirements, then cover shortages
 * with purchase and production orders. Then a discrete-event run, second by second, on three
 * lines with finite stores and belts; it also replans each morning.
 *
 * Two medicines share the lines, the belts and the empty vials. Each has its own place in the
 * stores. A line that has waited PATIENCE for a component puts its job aside when it can work on
 * the other medicine; coming back costs the setup again. Without this, a belt whose first vial
 * has no room could keep the vials behind it, and the line waiting for them, stuck for good.
 *
 * Short field names used throughout: m material, d day, q quantity, t time in seconds,
 * a/b start/end of a period, l line. Lines: 0 purification, 1 filling, 2 packing.
 *
 * With `config.site` goods do not enter or leave the stores by themselves: site.js keeps the trucks,
 * the dock and the forklifts. Of a customer order, `left` is then what is still to be picked from the
 * rack, `arrived` what the customer has, `onTime` the part of it that came by the due day, and `late`
 * the rest, set at the end of that day. Without a site nothing of that exists.
 *
 * With `config.world` things also happen that nobody planned: orders come in, suppliers stop, lines break
 * down (see world.js). The run only reads those lists, so it is as repeatable as any other.
 *
 * There are two ways in:
 * - simulate(config): fully automatic, exactly the results of the original app.
 * - runFactory(opening, { decisions }): the same engine with the player in charge.
 */
export const simulate = (config) => run(config).result;

/**
 * Runs opening data plus the player's decisions. Replanning at 10:00 is one more decision at
 * 10:00, so whatever happened before cannot change.
 *
 * opening: a config from prepareConfig() (every demand line and fixed receipt has an id).
 *   `manual: { buy, make }` says which orders wait for the player.
 * decisions, in time order, each { t, type, ... }:
 *   place  { orders: [no] }   place purchases, release jobs
 *   move   { order: no, d, q } change a proposal and fix it
 *   reject { orders: [no] }   leave the need open until the next replan
 *   replan { config }         plan again from the actual state, with new data if given
 *   dispatch { rule }         how a free line chooses its next job, see DISPATCH_RULES
 *   sequence { line, orders: [no] } these jobs first on this line, in this order. A job without
 *     components is skipped until they are there. Work under way is not interrupted.
 *   count { m }               with config.hidden.countHours: somebody counts this material, see drift.js
 *   close { order }           end a job at what it has made; the rest is planned again
 *   batch { order, action }   hold, release, rework or scrap a batch of bulk
 *   With a site also, none of which plans again:
 *   truck { d }               a second customer truck comes on day d
 *   storage { m, q }          from now on q rented places in total for this product, 0 for none
 *   service { line }          a service as soon as the line is between two units
 * capture: times at which to record the whole factory state and its fingerprint.
 *
 * With MRP type DD on a material the result has `buffers`: { d, m, onHand, open, demand, flow, red, yellow,
 * green } for every morning, see refill() in planning.js.
 *
 * On top of simulate(): `orders` (every order ever proposed, by id, with its number, life and
 * demand links), `orderNo` (id to number), `versions` (each plan as made), `captured` and planningData(),
 * which gives [{ t, config }]: the planning data and from when on each was in force. With a site also
 * `rules`, the same list, and the total of costs.js as `kpi.siteCost`.
 */
export function runFactory(opening, { decisions = [], capture = [] } = {}) {
  decisions.forEach((decision, k) => {
    if (!(decision.t >= (k ? decisions[k - 1].t : 0) && decision.t < 28 * 86400)) {
      throw Error("Decisions must be in time order, within the 28 days.");
    }
  });
  const { result, planner, captured } = run(opening, { decisions, capture, numbered: true });
  const orders = planner.book.map(({ order, value, ...life }) => Object.assign(order, life));
  const config = decisions.findLast((decision) => decision.config)?.config ?? opening; // now in force
  const orderNo = (id) => orders[id - 1].no;
  const replans = decisions.filter((decision) => decision.config);
  const rules = [
    { t: 0, config: opening },
    ...replans.map((replan) => ({ t: replan.t, config: replan.config })),
  ];
  const planningData = () => rules;
  const { versions } = planner;
  const factory = { ...result, config, orders, orderNo, versions, captured, planningData };
  if (opening.site) {
    factory.rules = rules;
    factory.kpi.siteCost = costs(factory).total;
    if (opening.customers) {
      factory.kpi.revenue = sum(customerBill(factory), ({ revenue }) => revenue);
      factory.kpi.margin = round6(factory.kpi.revenue - factory.kpi.siteCost);
    }
  }
  return factory;
}

function run(config, { decisions = [], capture = [], numbered = false } = {}) {
  const planner = createPlanner(config, { numbered });
  const LINES = LINE_NAMES.slice(0, config.shifts.length);
  const FLOW = [2, 3, 1, 0].filter((line) => LINES[line]); // the line nearest to the customer first
  /** Cleaning, crew and the cleaning unit, in force now. Without it the lines share nothing. */
  const plantNow = () => planner.settings().plant;
  /** Batches, inspection and rejects, in force now. Without it everything made is usable at once. */
  const qualityNow = () => planner.settings().quality;
  const { mats, openHours, opensAt, coverShortage, plan, jobs, receipts, requirements, issues } = planner;
  const { sales, reservations, gross, supply, projected, load, capacity } = planner;
  const stock = mats.map((mat) => mat.stock);
  const quarantine = mats.map(() => 0); // bulk in the tanks that may not be used yet
  const batches = []; // see "Bulk batches"
  const inspection = mats.map((mat) => mat.quality);
  const held = mats.map(() => 0);
  const unconfirmed = mats.map(() => 0); // made, and in its store, but not booked: the player confirms it
  const movements = [];
  const snapshots = [];
  const usage = LINES.map(() => times(28));
  const buffers = []; // each morning, per material with a buffer, what planner.refill() decided on
  let today = 0;
  // ---- Execution (discrete events) ----
  const limits = config.limits || [320, 720, 640];
  const EPS = 1e-6;
  const DAY = 86400;
  const HOUR = 3600;
  const HORIZON = 28 * DAY;
  const PATIENCE = 0.5 * HOUR;
  const inUse = MATERIALS.slice(0, mats.length);
  const mixed = new Set(inUse.map(({ medicine }) => medicine).filter(Boolean)).size > 1;
  const belts = [];
  inUse.forEach(({ belt }, m) => {
    if (belt) {
      belts[belt.id] ??= { ...belt, m, queue: [], all: [], last: -1e8, entry: -1e8 };
    }
  });
  const beltFor = (material) => belts[MATERIALS[material].belt?.id];
  const series = mats.map(() => []);
  const periods = LINES.map(() => []);
  const trucks = [];
  const blocks = [];
  const starvations = [];
  const units = mats.map(() => []);
  const lots = mats.map(() => []);
  const lotHead = mats.map(() => 0);
  const machines = LINES.map(() => ({
    job: null,
    part: null,
    remaining: 0,
    phase: "Idle",
    ...(config.site && { worn: 0, down: null, service: false, dark: false }), // see "Repairs"
    ...(config.world && { broken: false }),
  }));
  const staging = [];
  // ---- What happens on the floor and in no record: see hidden.js. Planning then goes by what is booked. ----
  const { hidden } = config;
  const unseen = mats.map(() => 0); // booked, and not there
  const gaps = []; // { t, m, q }: how much that is from t on
  const slips = (hidden?.losses ?? []).toSorted((a, b) => a.t - b.t); // still to come
  let isFound = false;
  const miss = (m, qty) => {
    unseen[m] = round6(unseen[m] + qty);
    gaps.push({ t: now, m, q: unseen[m] });
  };
  /** By how much a line departs from its recipe or its speed now: 1 if it does not. */
  const habit = (kind, line, m) =>
    isFound
      ? 1
      : (hidden?.[kind]?.find((one) => one.line === line && one.m === m && now >= one.from)?.factor ?? 1);
  /** The part of a delivery that is really in it. */
  const share = (m) =>
    isFound ? 1 : (hidden.shorts?.find((one) => one.m === m && now >= one.from)?.factor ?? 1);
  /** Somebody counted: from now on the records say what is there, and the floor works by the book. */
  function findOut() {
    isFound = true;
    slips.length = 0;
    unseen.forEach((qty, m) => qty && miss(m, -qty));
  }
  const recounted = new Set(); // records put right since the last MRP run, which looks at these again
  const counts = []; // { t, m, a, b, booked, real }: ordered at t, the store is closed from a to b
  const isCounted = (m) => counts.some((count) => count.m === m && count.a <= now + EPS && now < count.b - EPS);
  /** When a count ordered now can begin: as soon as the line that uses the material has people there. */
  function countStart(m) {
    const users = new Set(
      mats.flatMap(({ versions, version }) => {
        const { bom, ops } = versions[version];
        return bom.some((item) => item.m === m) ? [ops[0].line] : [];
      }),
    );
    for (let day = today; day < 28; day++) {
      const starts = [...users]
        .filter((line) => openHours(line, day) > 0 && now < shiftEnd(line, day) - EPS)
        .map((line) => Math.max(now, shiftStart(line, day)));
      if (starts.length) {
        return Math.min(...starts);
      }
    }
    throw Error("No working day is left to count in.");
  }
  /** Somebody counts one store. Nothing leaves it meanwhile; then its record is right again. */
  function orderCount(m) {
    if (!hidden?.countHours || !canCount(m)) {
      throw Error("There is nothing to count here.");
    }
    if (counts.some((count) => count.m === m && now < count.b)) {
      throw Error("A count of " + MATERIAL_NAMES[m] + " is on its way already.");
    }
    const a = countStart(m);
    counts.push({ t: now, m, a, b: a + hidden.countHours * HOUR });
  }
  const incoming = mats.map(() => 0); // on a forklift, with its place in the store kept free
  const rented = mats.map(() => 0); // places on top of the store's own
  const resting = []; // { unit, turn }: waiting after the last operation
  const rested = new Map(); // those whose wait is over, per way out
  let turns = 0;
  let now = 0;
  let lateQty = 0;
  let onTimeQty = 0;
  let delivered = 0;
  let backlog = 0;
  let packed = 0;
  let steps = 0;
  let lastUnit = 0;
  const capOf = (material) => (limits[material] ?? Infinity) + rented[material];
  const freeSpace = (material) =>
    limits[material] == null
      ? Infinity
      : Math.max(
          0,
          round6(
            capOf(material) -
              stock[material] -
              quarantine[material] -
              incoming[material] -
              unconfirmed[material],
          ),
        );
  const rents = []; // { t, m, q }: places rented from t on
  /** Places in rented racks. They are there at once, and can be given back when they are empty. */
  function rent(material, places) {
    if (!MATERIALS[material]?.finished) {
      throw Error("Extra storage is for finished packs.");
    }
    if (!Number.isInteger(places) || places < 0 || places > 400) {
      throw Error("Rent between 0 and 400 places.");
    }
    const inside = stock[material] + quarantine[material] + incoming[material] + unconfirmed[material];
    if (inside > limits[material] + places + EPS) {
      const packs = formatNumber(inside) + " packs are stored there now.";
      throw Error(packs + " Ship them before you give places back.");
    }
    rented[material] = places;
    rents.push({ t: now, m: material, q: places });
  }
  const addLot = (material, qty, lot, index = 0) => {
    if (qty > EPS) {
      lots[material].push({ lot, q: qty, index });
    }
  };
  function takeLots(material, qty) {
    const taken = [];
    let head = lotHead[material];
    for (; qty > EPS;) {
      const lot = lots[material][head];
      if (!lot) {
        throw Error("Missing input in " + MATERIAL_NAMES[material]);
      }
      const part = Math.min(qty, lot.q);
      const last = taken.at(-1);
      if (last && last.lot === lot.lot && Math.abs(last.index + last.q - lot.index) < EPS) {
        last.q = round6(last.q + part);
      } else {
        taken.push({ m: material, lot: lot.lot, index: lot.index, q: part });
      }
      qty = minus(qty, part);
      lot.q = minus(lot.q, part);
      lot.index = round6(lot.index + part);
      if (lot.q <= EPS) {
        head++;
      }
    }
    lotHead[material] = head;
    return taken;
  }
  mats.forEach((mat, material) => {
    stock[material] = Math.min(mat.stock, limits[material] ?? Infinity);
    addLot(material, stock[material], 0);
    series[material].push({
      t: 0,
      after: stock[material],
      q: stock[material],
      m: material,
      lot: 0,
      why: "Opening stock",
    });
    if (mat.stock > stock[material]) {
      staging.push({
        m: material,
        q: mat.stock - stock[material],
        lot: 0,
        why: "Staged opening",
        index: stock[material],
      });
    }
  });
  const moveStock = (material, qty, why, ref = "", lot = 0, index = 0) => {
    const inputs = qty < 0 ? takeLots(material, -qty) : [];
    if (qty > 0) {
      addLot(material, qty, lot, index);
    }
    stock[material] = round6(stock[material] + qty);
    if (stock[material] < -EPS || stock[material] > capOf(material) + EPS) {
      throw Error("Inventory outside limits for " + MATERIAL_NAMES[material]);
    }
    const movement = {
      d: today,
      t: now,
      m: material,
      q: round6(qty),
      why,
      ref,
      after: stock[material],
      lot,
      index,
    };
    if (qty < 0) {
      movement.inputs = inputs;
    }
    movements.push(movement);
    series[material].push(movement);
    return inputs;
  };
  // ---- Stock that belongs to a customer order: the lots of the orders that were made for it ----
  const ownerOf = (lot) => planner.book[lot - 1]?.order.sale;
  const ownStock = (sale, m) =>
    round6(sum(lots[m].slice(lotHead[m]), (piece) => (ownerOf(piece.lot) === sale ? piece.q : 0)));
  planner.ownedStock(ownStock);
  /** Puts the lots of one customer order first, or those of none, so that the next movement takes them. */
  function bringForward(m, sale) {
    const rest = lots[m].slice(lotHead[m]).filter((piece) => piece.q > EPS);
    const own = rest.filter((piece) => ownerOf(piece.lot) === sale);
    lots[m] = [...own, ...rest.filter((piece) => ownerOf(piece.lot) !== sale)];
    lotHead[m] = 0;
    return round6(sum(own, (piece) => piece.q));
  }
  /** What may be taken from stock for a customer order, or for none. */
  const freeFor = (m, sale) => (isToOrder(mats[m]) ? bringForward(m, sale) : stock[m]);
  function fillReservations() {
    for (const reservation of reservations) {
      const qty = Math.min(freeFor(reservation.m), reservation.left);
      if (qty > EPS) {
        moveStock(reservation.m, -qty, "Reserved", dayCode(reservation.d));
        held[reservation.m] += qty;
        reservation.left = minus(reservation.left, qty);
      }
      if (reservation.d <= today && reservation.q - reservation.left > (reservation.issued || 0) + EPS) {
        const issued = reservation.q - reservation.left - (reservation.issued || 0);
        reservation.issued = (reservation.issued || 0) + issued;
        held[reservation.m] = minus(held[reservation.m], issued);
        moveStock(reservation.m, 0, "Issued " + formatNumber(issued) + " reserved");
      }
    }
  }
  function unloadStaging() {
    for (let k = 0; k < staging.length;) {
      const entry = staging[k];
      const qty = Math.min(entry.q, freeSpace(entry.m));
      if (qty > EPS) {
        moveStock(entry.m, qty, entry.why, entry.r ? planner.label(entry.r) : "", entry.lot, entry.index);
        if (entry.order) {
          Object.assign(movements.at(-1), { order: entry.order });
        }
        const lack = entry.r && hidden ? Math.round(qty * (1 - share(entry.m))) : 0;
        if (lack) {
          moveStock(entry.m, -lack, "Unseen");
          miss(entry.m, lack);
        }
        entry.q = minus(entry.q, qty);
        entry.index = round6(entry.index + qty);
        fillReservations();
      }
      if (entry.q <= EPS) {
        if (entry.r) {
          entry.r.finish = today;
          entry.r.finishAt = now;
          entry.r.posted = entry.r.q;
        }
        staging.splice(k, 1);
      } else {
        if (entry.r) {
          entry.r.posted = entry.index;
        }
        k++;
      }
    }
  }
  const staff = []; // with a site, how many people and forklifts are paid from when on
  function noteStaff() {
    const { forklifts, repair } = planner.site();
    const entry = { t: now, crew: plantNow().crew, forklifts, teams: repair.teams };
    const last = staff.at(-1);
    if (["crew", "forklifts", "teams"].some((key) => last?.[key] !== entry[key])) {
      staff.push(entry);
    }
  }
  if (config.site) {
    noteStaff();
  }
  const site =
    config.site &&
    createSite({
      settings: planner.site,
      now: () => now,
      sales,
      trucks,
      stock,
      limits,
      freeSpace,
      rented,
      incoming,
      openDay: (day) => day % 7 < 5 || LINES.some((_, line) => openHours(line, day) > 0),
      moveStock,
      postReceipt,
      postReturn,
      // Made to order: a customer order gets only its own packs, and waits for at least `least` of them.
      ready(sale, least) {
        const own = isToOrder(mats[sale.m]) ? ownStock(sale.id, sale.m) : Infinity;
        return own >= Math.min(least, sale.left) - EPS ? own : 0;
      },
      reserveFor: (sale) => freeFor(sale.m, sale.id),
    });
  /** A pallet of a delivery is in its store: only now it is stock. */
  function postReceipt(entry, qty, done) {
    const receipt = entry.r;
    moveStock(entry.m, qty, entry.why, planner.label(receipt), entry.lot, entry.index);
    entry.index = round6(entry.index + qty);
    receipt.posted = done ? receipt.q : entry.index;
    if (done) {
      receipt.finish = today;
      receipt.finishAt = now;
    }
    fillReservations();
  }
  /** A pallet that a customer sent back is in the rack again, with the lots it was made of. */
  function postReturn({ m, src }, no) {
    for (const { lot, index, q } of src) {
      moveStock(m, q, "Returned", no, lot, index);
    }
    fillReservations();
  }
  /** A supplier who delivers nothing today. The planner is not told: the order just does not come. */
  const isInGap = ({ m, kind, vendor = 0 }) =>
    kind !== "Quality release" && // that is in the building already
    !!config.world?.gaps.some(
      (gap) => gap.m === m && gap.v === vendor && today >= gap.d && today < gap.d + gap.days,
    );
  function receiveTrucks() {
    const items = [];
    const pallets = []; // with a site, what stays on the truck until a forklift takes it
    planner.at(now, today, false);
    planner.placeDue();
    for (const receipt of receipts) {
      const isDue = planner.isPlaced(receipt) && !receipt.unloaded && receipt.arrival <= today;
      if (isDue && !isInGap(receipt)) {
        receipt.unloaded = true;
        receipt.docked = now;
        if (receipt.kind === "Quality release") {
          inspection[receipt.m] = 0;
        } else {
          items.push({ m: receipt.m, id: receipt.id, q: receipt.q });
        }
        const inside = !site || receipt.kind === "Quality release";
        (inside ? staging : pallets).push({
          m: receipt.m,
          lot: receipt.id,
          r: receipt,
          q: receipt.q,
          why: receipt.kind,
          index: 0,
        });
      }
    }
    if (site && items.length) {
      site.arrive("Inbound", pallets, items);
    } else if (items.length) {
      const truck = trucks.at(-1);
      if (truck?.t === now && truck.kind === "Inbound") {
        truck.items.push(...items);
      } else {
        trucks.push({ kind: "Inbound", items, t: now, in: now - 900, out: now + 600 });
      }
    }
    unloadStaging();
    fillReservations();
  }
  function morningReplan() {
    receiveTrucks();
    const lastPlanned = planner.lastOrder();
    if (qualityNow()) {
      planner.retryInvalid(today);
    }
    planner.sequence.forEach((material) => {
      const mat = mats[material];
      if (mat.mrp === "VB") {
        planner.reorder(material, onHand()[material], today);
        return;
      }
      if (mat.mrp === "DD") {
        buffers.push(planner.refill(material, onHand()[material]));
        return;
      }
      if (mat.mrp === "M0") {
        return; // the player decides how much to make
      }
      if (isToOrder(mat)) {
        return; // each customer order is planned on its own, when it comes in
      }
      const openSupply = sum(plan, (order) =>
        // An invalid proposal brings nothing, but it already shows this need to the player.
        order.m === material && (!order.invalid || qualityNow()) && order.finish == null
          ? order.q - (order.posted || 0)
          : 0,
      );
      const position =
        stock[material] +
        unseen[material] +
        quarantine[material] +
        openSupply +
        (site ? site.returning(material) : 0) +
        planner.declinedQty(material) +
        sum(staging, (entry) => (!entry.lot && entry.m === material ? entry.q : 0));
      if (
        qualityNow() ||
        recounted.delete(material) ||
        jobs.some((job) => job.id > lastPlanned && job.bom.some((item) => item.m === material))
      ) {
        const demand = sum(jobs, (job) =>
          // A day of the planning segment that is over asks for no parts any more.
          job.step === 0 && !(job.planning && job.d < today)
            ? sum(job.bom, (item) =>
                item.m === material
                  ? Math.max(
                      0,
                      item.q *
                        planner.allowance(job) *
                        (1 - ((job.issued || 0) - (job.rejected || 0)) / job.q) -
                        stagedQty(job, item.m),
                    )
                  : 0,
              )
            : 0,
        );
        const short = round6(demand + mat.ss - position);
        if (short > EPS) {
          const day = Math.min(27, fenceEnd(mat, today)); // not inside its time fence
          coverShortage(material, day, short, today, "New component demand");
        }
      }
    });
    if (planner.lastOrder() > lastPlanned) {
      planner.link(onHand()); // before the trucks, which can bring some of these orders at once
    }
    receiveTrucks();
  }
  /** Free stock now, including opening stock still staged at the dock and packs that came back. */
  const onHand = () =>
    mats.map((_, material) =>
      round6(
        stock[material] +
          unseen[material] +
          quarantine[material] +
          (site ? site.returning(material) : 0) +
          sum(staging, (entry) => (!entry.lot && entry.m === material ? entry.q : 0)),
      ),
    );
  function shipOrders() {
    const items = [];
    for (const sale of sales) {
      if (sale.d > today || sale.left <= EPS) {
        continue;
      }
      const qty = Math.min(freeFor(sale.m, sale.id), sale.left);
      if (qty) {
        const movement = moveStock(sale.m, -qty, "Shipped", "Due " + dayCode(sale.d));
        items.push({ m: sale.m, q: qty, d: sale.d, src: movement, ...(numbered && { sale: sale.id }) });
        delivered += qty;
        sale.left = minus(sale.left, qty);
        if (sale.d === today) {
          onTimeQty += qty;
        }
      }
      if (sale.d === today) {
        lateQty += sale.left;
        sale.late = sale.left;
      }
      if (!sale.left) {
        sale.finished = today;
      }
    }
    if (items.length) {
      trucks.push({ kind: "Outbound", items, t: now, in: now - 900, out: now + 600 });
    }
    backlog = sum(sales, (sale) => (sale.d <= today ? sale.left : 0));
    unloadStaging();
  }
  /** With a site, what counts for a customer is what has arrived, not what has left. */
  function closeDay() {
    for (const sale of sales) {
      const open = minus(sale.q, sale.arrived ?? 0);
      if (sale.d === today) {
        sale.late = open;
        lateQty += open;
      }
      if (open <= EPS) {
        // It all arrived, today or before the player cut the order to what had.
        const last = trucks.findLast(
          ({ items, arrive }) => arrive < now && items.some((item) => item.sale === sale.id),
        );
        sale.finished ??= Math.min(today, Math.floor((last?.arrive ?? now) / DAY));
      }
    }
    ({ onTime: onTimeQty, delivered } = site.totals);
    backlog = sum(sales, (sale) => (sale.d <= today ? minus(sale.q, sale.arrived ?? 0) : 0));
  }
  const shiftStart = (line, day) => day * DAY + opensAt(line, day) * HOUR;
  const shiftEnd = (line, day) => shiftStart(line, day) + openHours(line, day) * HOUR;
  const cycleQty = (job) =>
    Math.min(
      MATERIALS[job.m].cycle ?? Math.max(1, Math.min(25, job.q)),
      minus(job.q + (job.rejected ?? 0), job.processed),
    );
  const recipeNeed = (job, item, qty) =>
    round6(((job.processed + qty) * item.q) / job.q) - round6((job.processed * item.q) / job.q);
  const componentNeed = (job, item, qty) =>
    recipeNeed(job, item, qty) * habit("doses", job.ops[0].line, item.m);
  // ---- Goods issue and confirmation by hand ----
  // With `manual.issue` a job gets its components only when the player posts them; they wait at its line in
  // `job.staged`. With `manual.confirm` what it makes is in its store but is no stock until it is confirmed.
  const byHand = () => planner.manual() ?? {};
  const stagedQty = (job, m) => sum(job.staged?.[m] ?? [], (piece) => piece.q);
  const outputQty = (job) => sum(job.output ?? [], (piece) => piece.q);
  /** Takes components for a unit: first what was issued by hand, else from stock. */
  function draw(job, m, need) {
    const pool = job.staged?.[m];
    const taken = [];
    let qty = need;
    while (pool?.length && qty > EPS) {
      const [piece] = pool;
      const part = Math.min(qty, piece.q);
      taken.push({ m, lot: piece.lot, index: piece.index, q: part });
      piece.q = minus(piece.q, part);
      piece.index = round6(piece.index + part);
      qty = minus(qty, part);
      if (piece.q <= EPS) {
        pool.shift();
      }
    }
    if (qty > EPS) {
      taken.push(...moveStock(m, -qty, "Component issue", planner.label(job), job.id, job.processed));
    }
    return taken;
  }
  /** What an order still has to get. What has left stock for it is used up or waits at its line. */
  function toIssue(job) {
    const taken = (m) =>
      (job.issued ?? 0) * (job.bom.find((item) => item.m === m).q / job.q) + stagedQty(job, m);
    return openIssues(job, job.q, taken, job.rejected ?? 0, { quality: qualityNow() });
  }
  const jobOf = (no) => jobs.find((job) => numberOf(job) === no && job.finish == null);
  /**
   * The player posts the goods issue of these orders: as much of each component as there is, the order that is
   * due first before the others.
   */
  function postIssue(numbers) {
    const wanted = byHand().issue ? numbers.map(jobOf) : [];
    const open = wanted.filter((job) => job && planner.isPlaced(job) && job.step === 0);
    for (const job of open.sort((a, b) => a.d - b.d || a.release - b.release || a.id - b.id)) {
      for (const { m, q } of toIssue(job)) {
        const take = isCounted(m) ? 0 : Math.min(q, stock[m]);
        if (take > EPS) {
          const lots = moveStock(m, -take, "Component issue", planner.label(job), job.id, job.issued ?? 0);
          job.staged ??= {};
          // Copies: the line uses them up, and what was posted stays as it was.
          (job.staged[m] ??= []).push(...lots.map((piece) => ({ ...piece })));
        }
      }
    }
  }
  /** The first operation is done: what was issued and not used goes back to its batch. */
  function returnStaged(job) {
    const pools = Object.entries(job.staged);
    delete job.staged;
    for (const [material, pieces] of pools) {
      const m = Number(material);
      for (const { lot, index, q } of pieces) {
        const why = "Returned from order";
        const fits = Math.min(q, freeSpace(m));
        if (fits > EPS) {
          moveStock(m, fits, why, planner.label(job), lot, index);
          Object.assign(movements.at(-1), { order: job.id });
        }
        if (minus(q, fits) > EPS) {
          staging.push({ m, q: minus(q, fits), lot, why, index: round6(index + fits), order: job.id });
        }
      }
    }
  }
  /** Nothing more is to be issued to this order. */
  function closeIssues(job) {
    if (byHand().issue || job.staged) {
      moveStock(job.m, 0, "Issues complete", planner.label(job), job.id);
      if (job.staged) {
        returnStaged(job);
      }
    }
  }
  function missingComponent(job, qty) {
    if (job.step !== 0) {
      return null;
    }
    for (const item of job.bom) {
      const inStock = byHand().issue || isCounted(item.m) ? 0 : stock[item.m];
      const there = job.staged ? inStock + stagedQty(job, item.m) : inStock;
      const short = minus(componentNeed(job, item, qty), there);
      if (short > EPS) {
        return { m: item.m, q: short, id: job.id };
      }
    }
    return null;
  }
  const claimed = mats.map(() => 0); // booked as made and not there, not yet a whole piece
  function dropClaimed({ m, ops }, qty) {
    claimed[m] += qty * (1 - habit("claims", ops[0].line, m));
    const gone = Math.min(Math.floor(claimed[m] + EPS), stock[m]);
    if (gone > EPS) {
      claimed[m] -= gone;
      moveStock(m, -gone, "Unseen");
      miss(m, gone);
    }
  }
  /** Books output of a job: the goods receipt, or for managed bulk the filling of its batch. */
  function book(job, qty, index) {
    if (qualityNow() && MATERIALS[job.m].level === 2) {
      fillBatch(job, qty);
    } else {
      moveStock(job.m, qty, job.kind, planner.label(job), job.id, index);
      if (hidden?.claims) {
        dropClaimed(job, qty);
      }
    }
    job.posted = round6(job.posted + qty);
  }
  /** Output that waits for its confirmation: it takes its space in the store, and is no stock yet. */
  function hold(job, qty, index) {
    const last = job.output?.at(-1);
    if (last && Math.abs(last.index + last.q - index) < EPS) {
      last.q = round6(last.q + qty);
    } else {
      (job.output ??= []).push({ index, q: qty });
    }
    unconfirmed[job.m] = round6(unconfirmed[job.m] + qty);
    moveStock(job.m, 0, "Output", planner.label(job), job.id);
    Object.assign(movements.at(-1), { output: qty });
  }
  /** The player confirms what these orders have made: only now is it received. */
  function postConfirm(numbers) {
    for (const no of numbers) {
      const job = jobOf(no);
      if (!job?.output) {
        continue;
      }
      const pieces = job.output;
      const total = sum(pieces, (piece) => piece.q);
      delete job.output;
      unconfirmed[job.m] = minus(unconfirmed[job.m], total);
      moveStock(job.m, 0, "Confirmed", planner.label(job), job.id);
      Object.assign(movements.at(-1), { confirmed: total });
      for (const { index, q } of pieces) {
        book(job, q, index);
      }
      checkFinished(job);
      fillReservations();
    }
  }
  function receiveUnit(unit, qty) {
    const job = unit.j;
    const index = round6(unit.index + unit.q - unit.left);
    if (byHand().confirm) {
      hold(job, qty, index);
    } else {
      book(job, qty, index);
    }
    unit.left = minus(unit.left, qty);
    if (MATERIALS[job.m].finished) {
      packed += qty;
    }
    if (unit.left <= EPS) {
      unit.out = now;
    }
    checkFinished(job);
    fillReservations();
  }
  function checkFinished(job) {
    if (job.finish == null && job.posted >= job.q - EPS) {
      job.finish = today;
      job.finishAt = now;
      const batch = batchOf(job);
      if (batch) {
        const { hours, failEvery } = qualityNow() ?? { hours: 0, failEvery: 0 };
        batch.due = now + hours * HOUR;
        batch.count = batches.filter((other) => other.due != null).length;
        batch.bad = failEvery > 0 && batch.count % failEvery === 0;
        setBatch(batch, batch.held ? "Held" : "Testing");
      }
    }
  }
  // ---- Bulk batches ----
  // A batch fills a tank under quarantine: it takes up space, but nothing can use it. When it is
  // complete the test starts. A good batch is released to stock; a bad one is reworked, scrapped
  // or waits for the player. `log` holds every state with its time.
  const batchOf = (job) => batches.find((batch) => batch.id === job.id);
  function setBatch(batch, state) {
    batch.state = state;
    batch.log.push({ t: now, state });
  }
  /** Quarantine is not stock, so its movements have quantity 0 and tell the amount apart. */
  function moveQuarantine(batch, qty, why) {
    quarantine[batch.m] = round6(quarantine[batch.m] + qty);
    batch.q = round6(batch.q + qty);
    moveStock(batch.m, 0, why, planner.label(jobs.find((job) => job.id === batch.id)), batch.id);
    Object.assign(movements.at(-1), { quarantined: qty, inTest: quarantine[batch.m] });
  }
  function fillBatch(job, qty) {
    let batch = batchOf(job);
    if (!batch) {
      batch = { id: job.id, no: planner.recordOf(job).no, m: job.m, q: 0, made: 0, held: false, log: [] };
      batches.push(batch);
      setBatch(batch, "Filling");
      job.batch = batch;
    }
    batch.made = round6(batch.made + qty);
    moveQuarantine(batch, qty, "Into quarantine");
  }
  function release(batch) {
    const qty = batch.q;
    const pieces = batch.pieces ?? [{ index: 0, q: qty }];
    delete batch.pieces;
    moveQuarantine(batch, -qty, "Out of quarantine");
    for (const piece of pieces) {
      const job = jobs.find(({ id }) => id === batch.id);
      moveStock(batch.m, piece.q, "Batch released", planner.label(job), batch.id, piece.index);
    }
    setBatch(batch, "Released");
    fillReservations();
  }
  function scrap(batch) {
    batch.scrapped = batch.q;
    moveQuarantine(batch, -batch.q, "Scrapped");
    delete batch.pieces;
    setBatch(batch, "Scrapped");
  }
  function rework(batch) {
    batch.bad = false;
    batch.reworked = true;
    batch.due = now + (qualityNow()?.reworkHours ?? 0) * HOUR;
    setBatch(batch, "Rework");
  }
  /** Tests and reworks that are over. */
  function runBatches() {
    for (const batch of batches) {
      if (!["Testing", "Rework"].includes(batch.state) || batch.due > now + EPS) {
        continue;
      }
      if (!batch.bad) {
        release(batch);
        continue;
      }
      setBatch(batch, "Failed");
      const { onFail } = qualityNow() ?? {};
      if (onFail === "Rework") {
        rework(batch);
        if (batch.due <= now + EPS) {
          release(batch); // a rework of 0 hours is over at once, not at the next event
        }
      } else if (onFail === "Scrap") {
        scrap(batch);
      }
    }
  }
  /** The player's decision on a batch. */
  function decideBatch(no, action) {
    const batch = batches.find((candidate) => candidate.no === no && candidate.state !== "Scrapped");
    const refuse = (why) => {
      throw Error("Batch " + no + " " + why);
    };
    if (!batch) {
      refuse("is not in a tank.");
    }
    if (action === "hold") {
      if (batch.held) {
        refuse("is already on hold.");
      }
      if (batch.state === "Released") {
        recall(batch) || refuse("has been used up.");
      }
      batch.held = true;
      if (batch.state !== "Filling") {
        batch.before = batch.state;
        setBatch(batch, "Held");
      }
    } else if (action === "release") {
      if (!batch.held) {
        refuse(batch.state === "Failed" ? "failed its test: rework or scrap it." : "is not on hold.");
      }
      batch.held = false;
      if (batch.state === "Held") {
        // The rest of the test, or of the rework, still has to be done.
        const before = batch.before ?? "Testing";
        delete batch.before;
        if (before === "Released") {
          release(batch);
        } else {
          setBatch(batch, before);
        }
      }
    } else if (action === "rework" || action === "scrap") {
      const open = action === "scrap" ? ["Failed", "Held"] : ["Failed"];
      if (!open.includes(batch.state)) {
        refuse(
          action === "scrap"
            ? "must be on hold, or have failed its test, to be scrapped."
            : "did not fail its test.",
        );
      }
      batch.held = false;
      delete batch.before;
      (action === "scrap" ? scrap : rework)(batch);
    } else {
      throw Error("Unknown action " + action);
    }
  }
  /** Puts what is left of a released batch back under quarantine. False if nothing is left. */
  function recall(batch) {
    const list = lots[batch.m];
    const pieces = list.slice(lotHead[batch.m]).filter((piece) => piece.lot === batch.id && piece.q > EPS);
    const qty = round6(sum(pieces, (piece) => piece.q));
    if (qty <= EPS) {
      return false;
    }
    const others = list.slice(lotHead[batch.m]).filter((piece) => piece.lot !== batch.id);
    lots[batch.m] = [...pieces, ...others]; // so that the movement takes exactly these
    lotHead[batch.m] = 0;
    batch.pieces = pieces.map(({ index, q }) => ({ index, q }));
    const label = planner.label(jobs.find((job) => job.id === batch.id));
    moveStock(batch.m, -qty, "Back to quarantine", label, batch.id);
    moveQuarantine(batch, qty, "Into quarantine");
    return true;
  }
  /** Ends a job at what it has made, the unit on the machine included. */
  function closeJob(no) {
    const job = jobs.find((candidate) => numberOf(candidate) === no && candidate.finish == null);
    if (!job || !(job.processed > 0) || job.step > 0) {
      throw Error("Order " + no + " has made nothing yet, or is already finished.");
    }
    if (job.ops.length > 1) {
      throw Error("Order " + no + " has several operations and cannot be closed early.");
    }
    const machine = machines.find((candidate) => candidate.job === job);
    const inWork = machine?.phase === "Running" ? machine.part.q : 0;
    const qty = round6(job.processed + inWork - (job.rejected ?? 0));
    if (qty >= job.q - EPS) {
      throw Error("Order " + no + " is on its last unit.");
    }
    if (qty <= EPS) {
      throw Error("Order " + no + " has made nothing good yet.");
    }
    planner.close(job, qty);
    if (!inWork && machine?.phase !== "Transfer") {
      if (machine) {
        finishOperation(machine);
      } else {
        job.step++;
        closeIssues(job);
      }
    }
    checkFinished(job);
  }
  const beltExitTime = (belt) =>
    belt.queue.length ? Math.max(belt.queue[0].arrive, belt.last + belt.pitch) : Infinity;
  /** Tank room kept for batches of the same bulk that started earlier, so that they can finish. */
  function owedRoom(job) {
    return qualityNow() && MATERIALS[job.m].level === 2
      ? sum(jobs, (other) =>
          other.m === job.m &&
          other.finish == null &&
          (isHalfMade(other) || other.step >= other.ops.length) &&
          other.startAt < job.startAt
            ? minus(other.q, (other.posted || 0) + outputQty(other))
            : 0,
        )
      : 0;
  }
  /** Its last operation has made something, but has more to make. */
  const isHalfMade = (job) => job.step === job.ops.length - 1 && job.processed > 0;
  function leaveMachine(unit) {
    const job = unit.j;
    const material = job.m;
    const belt = beltFor(material);
    if (!belt) {
      const qty = Math.min(freeSpace(material) - owedRoom(job), unit.left);
      if (qty > EPS) {
        receiveUnit(unit, qty);
      }
      return unit.left < EPS;
    }
    if (belt.queue.length >= belt.slots || belt.entry + belt.pitch > now + EPS) {
      return false;
    }
    belt.entry = now;
    unit.enter = now;
    unit.arrive = now + belt.slots * belt.pitch;
    unit.prior = belt.last;
    belt.all.push(unit);
    belt.queue.push(unit);
    return true;
  }
  /**
   * Rested units go on, in the order they began to rest. Where one finds no room, those behind it
   * do not either, so only the first of each way out is tried: thousands can be waiting.
   */
  function leaveRest() {
    let kept = 0;
    for (const entry of resting) {
      if (entry.unit.due > now + EPS) {
        resting[kept++] = entry;
        continue;
      }
      const { m, id } = entry.unit.j;
      // Each batch of bulk has its own turn: an earlier one may enter where a later one may not.
      const way = MATERIALS[m].belt?.id ?? (MATERIALS[m].level === 2 && qualityNow() ? "b" + id : "m" + m);
      if (!rested.has(way)) {
        rested.set(way, []);
      }
      const line = rested.get(way);
      const place = line.findLastIndex(({ turn }) => turn < entry.turn);
      line.splice(place + 1, 0, entry);
    }
    resting.length = kept;
    const open = [...rested.values()].filter((line) => line.length);
    while (open.length) {
      const next = open.reduce((first, line) => (line[0].turn < first[0].turn ? line : first));
      const left = leaveMachine(next[0].unit);
      if (left) {
        next.shift();
      }
      if (!left || !next.length) {
        open.splice(open.indexOf(next), 1);
      }
    }
  }
  /** Every unit that finished its work but has not left yet. */
  const restingUnits = () =>
    [...resting, ...[...rested.values()].flat()].sort((a, b) => a.turn - b.turn).map(({ unit }) => unit);
  function runBelts() {
    for (const belt of belts) {
      if (beltExitTime(belt) <= now + EPS && freeSpace(belt.queue[0].j.m) >= belt.queue[0].left - EPS) {
        const unit = belt.queue.shift();
        belt.last = now;
        receiveUnit(unit, unit.left);
      }
    }
    unloadStaging();
  }
  // ---- What the player decides about the order of work ----
  let rule = "due";
  const sequences = LINES.map(() => []); // per line, order numbers
  const lineOf = new Map(); // order number to the line the player chose
  const numberOf = (job) => planner.recordOf(job).no;
  /** Can this line do the next operation of the job, and is it meant to? */
  function fits(job, line) {
    const op = job.ops[job.step];
    if (!op || (op.line !== line && op.alt?.line !== line)) {
      return false;
    }
    const chosen = op.alt && lineOf.get(numberOf(job));
    return chosen == null || chosen === line;
  }
  function setSequence(line, numbers) {
    if (!LINES[line]) {
      throw Error("There is no such line.");
    }
    for (const no of numbers) {
      const job = jobs.find((candidate) => numberOf(candidate) === no && candidate.finish == null);
      const op = job?.ops[job.step];
      if (!op) {
        throw Error("Order " + no + " has no work left to schedule.");
      }
      if (op.line !== line && op.alt?.line !== line) {
        throw Error(LINES[line] + " cannot make order " + no + ".");
      }
      if (machines.some((machine, k) => machine.job === job && k !== line)) {
        throw Error("Order " + no + " is already on a machine.");
      }
    }
    sequences.forEach((list, k) => (sequences[k] = list.filter((no) => !numbers.includes(no))));
    sequences[line] = [...numbers];
    numbers.forEach((no) => lineOf.set(no, line));
    for (const no of [...lineOf.keys()]) {
      if (!sequences.some((list) => list.includes(no))) {
        lineOf.delete(no); // taken out of the sequence, so any line may do it again
      }
    }
  }
  const hoursLeft = (job) => sum(job.ops.slice(job.step), (op) => op.setup + job.q / op.rate);
  /** The job a free line takes from those it can do now: the player's sequence, then the rule. */
  function choose(candidates, line) {
    if (candidates.length < 2) {
      return candidates[0];
    }
    const rank = (job) => {
      const place = sequences[line].indexOf(numberOf(job));
      return place < 0 ? Infinity : place;
    };
    const planned = candidates.filter((job) => rank(job) < Infinity).sort((a, b) => rank(a) - rank(b));
    if (planned.length || rule === "due") {
      return planned[0] ?? candidates[0];
    }
    const medicine = (job) => MATERIALS[job.m].medicine;
    if (rule === "short") {
      return candidates.reduce((best, job) => (hoursLeft(job) < hoursLeft(best) - EPS ? job : best));
    }
    if (rule === "campaign") {
      const same = candidates.find((job) => medicine(job) === machines[line].last);
      return same && same.d <= candidates[0].d + 4 ? same : candidates[0]; // but not for ever
    }
    const wanted = rule === "antibiotic" ? MEDICINES[0] : MEDICINES[1];
    return candidates.find((job) => medicine(job) === wanted) ?? candidates[0];
  }
  // ---- Crew and cleaning unit ----
  const wantsPeople = (machine) => ["Cleaning", "Setup", "Running"].includes(machine.phase);
  /**
   * Gives the crew and the cleaning unit to the lines that can use them now. A line keeps its
   * people while it works and frees them when it is stuck, idle or closed. A cleaning that has
   * begun keeps the cleaning unit until it is done. With a site a line also needs power, all or
   * nothing like the people, and is `dark` while there is not enough.
   */
  function allocate(plant, onShift) {
    const power = site && planner.site().power;
    const kw = (line) => Math.min(power.needs[line], power.limit);
    const need = (line) => Math.min(plant.needs[line], plant.crew);
    machines.forEach((machine, line) => {
      machine.cleaner &&= machine.phase === "Cleaning";
      // A line that goes straight from its last unit into cleaning queues for the cleaning unit.
      const ready = machine.phase !== "Cleaning" || machine.cleaner;
      machine.crewed &&= onShift[line] && wantsPeople(machine) && ready;
    });
    let free = plant.crew - sum(machines, (machine, line) => (machine.crewed ? need(line) : 0));
    let units = plant.cleaners - machines.filter((machine) => machine.cleaner).length;
    // After a cut in people or cleaning units, the lines furthest from the customer stop first.
    for (const line of [...FLOW].reverse()) {
      const machine = machines[line];
      if (machine.crewed && (free < 0 || (units < 0 && machine.cleaner))) {
        machine.crewed = false;
        free += need(line);
      }
      if (units < 0 && machine.cleaner) {
        machine.cleaner = false;
        units++;
      }
    }
    let current = power ? power.limit - sum(machines, (machine, line) => (machine.crewed ? kw(line) : 0)) : 0;
    for (const line of FLOW) {
      const machine = machines[line];
      if (power) {
        machine.dark = false;
      }
      if (machine.crewed || !onShift[line] || !wantsPeople(machine) || need(line) > free) {
        continue;
      }
      if (power && kw(line) > current) {
        machine.dark = true;
        continue;
      }
      if (machine.phase === "Cleaning" && !machine.cleaner) {
        if (units < 1) {
          continue;
        }
        units--;
        machine.cleaner = true;
      }
      free -= need(line);
      current -= power ? kw(line) : 0;
      machine.crewed = true;
    }
  }
  // ---- Repairs ----
  // With a site a line stops for repair after so many running hours (`worn`) or when the world says so
  // (`broken`), and for a service that the player planned. All begin between two units, so no unit is
  // lost, and the job stays on the line. `down` is the entry of `repairs` that lasts: a the stop, start
  // when a technician came, b the end. The line asks for no people and no power meanwhile.
  const repairs = [];
  const isRepaired = ({ down }) => down?.start != null;
  const isTeamFree = () => site.isOpen() && machines.filter(isRepaired).length < planner.site().repair.teams;
  /** Asked again each time: a replan can open or close a day in between. */
  const repairEnd = ({ kind, start }) => {
    const { hours, service } = planner.site().repair;
    return site.workUntil(start, kind === "Repair" ? hours : service);
  };
  /** Ends what is done, then sends free technicians to the line that waits longest. */
  function sendTeams() {
    for (const machine of machines.filter(isRepaired)) {
      if (repairEnd(machine.down) <= now + EPS) {
        machine.down.b = now;
        Object.assign(machine, { down: null, worn: 0 });
        if (machine.broken) {
          machine.broken = false; // also what broke while it was down already
        }
      }
    }
    const waiting = FLOW.flatMap((line) => machines[line].down ?? []).filter(({ start }) => start == null);
    for (const down of waiting.sort((x, y) => x.a - y.a)) {
      if (isTeamFree()) {
        down.start = now;
      }
    }
  }
  /** Stops the line if it is due for a repair, or for a service that can begin. True while it is down. */
  function isDown(machine, line) {
    if (machine.down || !["Ready", "Idle"].includes(machine.phase)) {
      return !!machine.down;
    }
    const after = planner.site().repair.after[line];
    const breaks = machine.broken || (after > 0 && machine.worn >= after - EPS);
    if (breaks || (machine.service && isTeamFree())) {
      machine.down = { line, kind: breaks ? "Repair" : "Service", a: now, start: null, b: null };
      machine.service = false;
      repairs.push(machine.down);
      sendTeams();
    }
    return !!machine.down;
  }
  function planService(line) {
    const refuse = (why) => {
      throw Error(why);
    };
    const { after, teams } = planner.site().repair;
    if (!LINES[line]) {
      refuse("There is no such line.");
    }
    if (machines[line].down) {
      refuse(LINES[line] + " is already being repaired.");
    }
    if (!after[line]) {
      refuse(LINES[line] + " never needs a service.");
    }
    if (!teams) {
      refuse("There is no technician.");
    }
    machines[line].service = true;
  }
  function startJob(job, line) {
    const machine = machines[line];
    let op = job.ops[job.step];
    if (op.line !== line) {
      const { alt, hrs, ...main } = op; // on the other line this time
      const back = { line: main.line, rate: main.rate, setup: main.setup };
      op = { ...main, ...alt, alt: back, hrs: alt.setup + job.q / alt.rate };
      job.ops[job.step] = op;
    }
    const { medicine } = MATERIALS[job.m];
    const plant = plantNow();
    const clean = plant && machine.last ? MEDICINES.indexOf(machine.last) : -1;
    const hours = clean < 0 ? 0 : plant.clean[line][clean][MEDICINES.indexOf(medicine)];
    if (plant && !hours) {
      machine.last = medicine;
    }
    machine.job = job;
    machine.remaining = (hours || op.setup) * HOUR;
    machine.phase = hours ? "Cleaning" : "Setup";
    machine.part = null;
    if (job.start == null) {
      job.start = today;
      job.startAt = now;
    }
    job.begun = true;
    const pause = job.aside?.at(-1);
    if (pause && pause.to == null) {
      pause.to = now;
    }
  }
  /** One batch per medicine at a time: two half-filled ones could fill the tank and never finish. */
  const waitsForBatch = (job) =>
    qualityNow() &&
    MATERIALS[job.m].level === 2 &&
    jobs.some((other) => other.m === job.m && other !== job && isHalfMade(other));
  /** The first job a free line can work on now. */
  const nextJob = (line, suits = () => true) =>
    choose(
      queue.filter(
        (job) =>
          !job.begun &&
          job.at <= now + EPS &&
          fits(job, line) &&
          !missingComponent(job, cycleQty(job)) &&
          !waitsForBatch(job) &&
          suits(job),
      ),
      line,
    );
  /** Two medicines only: a line that waits too long changes to the other one. */
  function changeMedicine(machine, line) {
    if (machine.phase !== "Ready" || !missingComponent(machine.job, cycleQty(machine.job))) {
      machine.waitSince = null;
      return;
    }
    machine.waitSince ??= now;
    if (now < machine.waitSince + PATIENCE - EPS) {
      return;
    }
    const { medicine } = MATERIALS[machine.job.m];
    const other = nextJob(line, (job) => MATERIALS[job.m].medicine !== medicine);
    if (other) {
      machine.job.begun = false; // back in the queue with what it has made so far
      (machine.job.aside ??= []).push({ from: now, to: null });
      machine.waitSince = null;
      startJob(other, line);
    }
  }
  function finishOperation(machine) {
    const job = machine.job;
    const op = job.ops[job.step];
    job.step++;
    if (job.step === 1) {
      closeIssues(job);
    }
    job.begun = false;
    job.processed = 0;
    job.at = now + op.wait * HOUR;
    machine.phase = "Idle";
    machine.job = null;
    machine.part = null;
    machine.remaining = 0;
  }
  let rejected = 0;
  let inspected = 0;
  /** Every so many vials, one fails the check behind the filler. */
  function isReject(job) {
    const every = qualityNow()?.rejectEvery;
    if (!every || MATERIALS[job.m].level !== 1 || job.ops.length > 1) {
      return false;
    }
    inspected++;
    return inspected % every === 0;
  }
  const complete = (job) => job.processed >= job.q + (job.rejected ?? 0) - EPS;
  function finishStep(machine) {
    if (!machine.job || machine.remaining > EPS) {
      return;
    }
    const job = machine.job;
    if (machine.phase === "Cleaning") {
      machine.last = MATERIALS[job.m].medicine; // only now: a cleaning cut short does not count
      machine.phase = "Setup";
      machine.remaining = job.ops[job.step].setup * HOUR;
      return;
    }
    if (machine.phase === "Setup") {
      machine.phase = "Ready";
      return;
    }
    if (machine.phase !== "Running") {
      return;
    }
    const unit = machine.part;
    job.processed = round6(job.processed + unit.q);
    unit.done = now;
    if (site) {
      machine.worn += unit.q / job.ops[job.step].rate;
    }
    if (isReject(job)) {
      // It has used components and line time, and is made again.
      unit.rejected = true;
      job.rejected = round6((job.rejected ?? 0) + unit.q);
      rejected += unit.q;
      units[job.m].push(unit);
      moveStock(job.m, 0, "Rejected at inspection", planner.label(job), job.id, unit.index);
      Object.assign(movements.at(-1), { rejected: unit.q });
      machine.part = null;
      machine.phase = "Ready";
      return;
    }
    if (job.step < job.ops.length - 1) {
      machine.part = null;
      machine.phase = "Ready";
      if (complete(job)) {
        finishOperation(machine);
      }
      return;
    }
    units[job.m].push(unit);
    if (job.ops[job.step].wait > 0) {
      unit.due = now + job.ops[job.step].wait * HOUR;
      resting.push({ unit, turn: turns++ });
      machine.part = null;
      machine.phase = "Ready";
      if (complete(job)) {
        finishOperation(machine);
      }
    } else {
      machine.phase = "Transfer";
    }
  }
  function tryTransfer(machine) {
    if (machine.phase !== "Transfer" || !leaveMachine(machine.part)) {
      return;
    }
    const job = machine.job;
    machine.part = null;
    machine.phase = "Ready";
    if (complete(job)) {
      finishOperation(machine);
    }
  }
  function startCycle(machine) {
    const job = machine.job;
    const qty = cycleQty(job);
    const op = job.ops[job.step];
    let inputs = [];
    if (job.step === 0) {
      for (const item of job.bom) {
        const need = round6(componentNeed(job, item, qty));
        if (need > EPS) {
          inputs.push(...draw(job, item.m, need));
          const extra = hidden ? round6(need - recipeNeed(job, item, qty)) : 0;
          if (extra > EPS) {
            miss(item.m, extra);
          }
        }
      }
      job.issued = round6(job.issued + qty);
      if (job.ops.length > 1) {
        job.origin ??= {};
        job.origin[job.processed] = inputs;
      }
    } else {
      inputs = job.origin?.[job.processed] || [];
    }
    machine.part = {
      id: ++lastUnit,
      j: job,
      q: qty,
      left: qty,
      index: job.processed,
      inputs,
      begin: now,
      line: op.line,
    };
    machine.remaining = (qty / op.rate) * HOUR;
    const pace = hidden ? habit("paces", op.line) : 1;
    if (pace !== 1) {
      machine.remaining /= pace;
      machine.part.pace = pace;
    }
    machine.phase = "Running";
  }
  function logPeriod(line, from, to, state, job, unit, material, qty, left) {
    const list = periods[line];
    const last = list.at(-1);
    if (
      last &&
      last.state === state &&
      last.job === (job?.id || 0) &&
      last.part === unit &&
      last.m === material &&
      last.q === qty &&
      last.b === from &&
      last.d === today
    ) {
      last.b = to;
      return;
    }
    const period = {
      a: from,
      b: to,
      d: today,
      l: line,
      state,
      job: job?.id || 0,
      part: unit,
      m: material,
      q: qty,
      left,
      step: job?.step,
    };
    list.push(period);
    if (state === "Blocked") {
      blocks.push(period);
    }
    if (state === "Starved") {
      starvations.push(period);
    }
  }
  const waiting = [...decisions];
  const news = [...(config.world?.sales ?? [])]; // customer orders still to come in
  const stops = [...(config.world?.stops ?? [])]; // breakdowns still to come
  const checkpoints = [...new Set(capture)].sort((a, b) => a - b);
  const captured = [];
  let lineStats;
  let queue = [];
  /**
   * Everything that decides what happens next, plus a digest of what already happened. Two runs
   * with the same fingerprint are in the same state.
   */
  function factoryState() {
    const orderNo = (order) => planner.recordOf(order).no;
    const plain = (unit) => unit && { ...unit, j: orderNo(unit.j) };
    const state = structuredClone({
      today,
      stock,
      held,
      inspection,
      ...(hidden && { unseen, counts }),
      lots: lots.map((list, material) => list.slice(lotHead[material])),
      belts: belts.map(({ m, queue: units, last, entry }) => ({ m, last, entry, units: units.map(plain) })),
      ...(qualityNow() && { quarantine, batches, inspected }),
      ...(byHand().confirm && { unconfirmed }),
      machines: machines.map(({ job, part, remaining, phase, waitSince = null, ...shared }) => ({
        job: job && orderNo(job),
        part: plain(part),
        remaining,
        phase,
        ...(mixed && { waitSince }),
        ...(plantNow() && shared),
      })),
      ...((rule !== "due" || lineOf.size) && { rule, sequences, lineOf: [...lineOf] }),
      resting: restingUnits().map(plain),
      staging: staging.map(({ r, ...entry }) => ({ ...entry, order: r ? orderNo(r) : null })),
      ...(site && { site: site.state() }),
      queue: queue.map(orderNo),
      sales,
      reservations,
      // Without the version, whose bill of material and operations are there, and without the hour of closing.
      orders: planner.book.map(({ order: { version, closedAt, ...order }, ...life }) => ({ ...life, order })),
      requirements,
      settings: { ...planner.settings(), limits, ...(config.world && { world: config.world }) },
      totals: { packed, delivered, onTimeQty, lateQty, backlog, lastUnit },
      lines: lineStats,
      usage,
    });
    let history = "";
    for (const list of [movements, ...periods, ...(site ? [site.moves, site.waits, rents] : [])]) {
      history = hashText(
        history + JSON.stringify(list, (key, value) => (key === "part" ? value?.id : value)),
      );
    }
    state.history = history;
    return { state, fingerprint: hashText(JSON.stringify(state)) };
  }
  for (today = 0; today < 28; today++) {
    const releaseJobs = function () {
      planner.at(now, today, received);
      planner.placeDue();
      for (const job of jobs) {
        if (planner.isPlaced(job) && job.release <= day && job.at == null) {
          const line = job.ops[0].line;
          const offset = job.ready - Math.floor(job.ready);
          job.at = opens[line] + offset * openHours(line, day) * HOUR;
          if (planner.recordOf(job).byHand) {
            job.at = job.release < day ? now : Math.max(now, job.at); // never before the decision
          }
          job.processed = 0;
          job.posted = 0;
          job.issued = 0;
          queue.push(job);
        }
      }
      queue.sort(byUrgency);
    };
    const day = today;
    const dayStart = day * DAY;
    const dayEnd = dayStart + DAY;
    now = dayStart;
    const opens = LINES.map((_, line) => shiftStart(line, day));
    const closes = LINES.map((_, line) => shiftEnd(line, day));
    const morning = Math.min(dayStart + 6 * HOUR, ...opens);
    const shipping = Math.min(dayEnd - 0.01, Math.max(dayStart + 17 * HOUR, ...closes));
    let received = false;
    let shipped = !!site; // with a site, trucks take the packs at their own hours
    lineStats = LINES.map((_, line) => ({
      jobs: [],
      wait: [],
      starved: 0,
      idleCause: {},
      blocked: 0,
      blockedBy: {},
      cap: openHours(line, day),
      used: 0,
      done: 0,
      setup: 0,
      ...(plantNow() && { clean: 0, noCrew: 0, noCleaner: 0 }),
      ...(site && { down: 0, noPower: 0 }),
    }));
    // On the same day the antibiotic goes first; ids alone would change that with every replan.
    const byUrgency = (a, b) =>
      a.d - b.d || Number(b.fixed) - Number(a.fixed) || (mixed ? a.m - b.m : 0) || a.id - b.id;
    const replan = (options) =>
      planner.replan({ onHand: onHand(), shipped: site ? !site.pending() : shipped, ...options });
    /** A new plan can bring jobs and take others away. */
    const updateQueue = () => {
      queue = queue.filter((job) => jobs.includes(job));
      releaseJobs();
    };
    /** Everything in a list of { t } whose time has come, in order. */
    const takeDue = (list) => {
      const due = [];
      while (list.length && list[0].t <= now) {
        due.push(list.shift());
      }
      return due;
    };
    const decide = ({ type, orders: numbers, order, d, m, q, config: next, line, rule: wanted, action }) => {
      planner.at(now, today, received);
      if (type === "place") {
        numbers.forEach(planner.place);
      } else if (type === "move") {
        planner.move(order, d, q);
        replan({ why: "Moved " + order });
      } else if (type === "reject") {
        numbers.forEach(planner.reject);
        replan({ why: "Rejected " + numbers.join(", ") });
      } else if (type === "replan") {
        replan({ next, forgetRejected: true, why: "Replanned" });
        if (site) {
          noteStaff();
        }
      } else if (type === "close") {
        closeJob(order);
        replan({ why: "Closed " + order });
      } else if (type === "batch") {
        decideBatch(order, action);
      } else if (type === "issue") {
        postIssue(numbers);
      } else if (type === "confirm") {
        postConfirm(numbers);
      } else if (type === "count") {
        orderCount(m);
      } else if (type === "sequence") {
        setSequence(line, numbers);
      } else if (type === "dispatch") {
        if (!Object.hasOwn(DISPATCH_RULES, wanted)) {
          throw Error("Unknown rule " + wanted);
        }
        rule = wanted;
      } else if (["truck", "storage", "service"].includes(type)) {
        if (!site) {
          throw Error("This scenario has no dock to plan.");
        }
        if (type === "truck") {
          site.book(d);
        } else if (type === "storage") {
          rent(m, q);
        } else {
          planService(line);
        }
      } else {
        throw Error("Unknown decision " + type);
      }
      // Confirmation by hand may just have been switched off: then nothing waits any longer.
      if (!byHand().confirm) {
        postConfirm(jobs.filter((job) => job.output).map(numberOf));
      }
      updateQueue();
    };
    for (releaseJobs(); now < dayEnd - EPS;) {
      if (++steps > 285000) {
        throw Error("This run exceeds 285,000 events. Reduce order quantities or line rates.");
      }
      if (now >= morning - EPS && !received) {
        morningReplan();
        releaseJobs();
        received = true;
        // Strategy 50: a forecast day that passed is no need any more. As SAP's nightly MRP would, plan again,
        // so that the parts made for it are netted and nothing more is made for it.
        if (planner.jobs.some((job) => job.planning && job.d < today)) {
          planner.at(now, today, received);
          replan({ why: "Forecast day over" });
          updateQueue();
        }
      }
      for (let line = 0; line < LINES.length; line++) {
        const machine = machines[line];
        if (machine.phase === "Running" && machine.remaining <= EPS) {
          lineStats[line].done += machine.part.q;
        }
        finishStep(machine);
      }
      runBelts();
      if (now >= shipping - EPS && !shipped) {
        shipOrders();
        shipped = true;
        runBelts();
      }
      const onShift = opens.map((open, line) => now >= open - EPS && now < closes[line] - EPS);
      for (let pass = 0; pass < 14; pass++) {
        const unitsBefore = lastUnit;
        const movesBefore = movements.length;
        runBatches();
        if (site) {
          sendTeams();
          site.step();
        }
        runBelts();
        leaveRest();
        for (const machine of machines) {
          tryTransfer(machine);
        }
        for (const line of FLOW) {
          const machine = machines[line];
          const stopped = site && isDown(machine, line); // also asked at night, when a service is no loss
          if (!onShift[line] || stopped) {
            machine.waitSince = null;
            continue;
          }
          if (mixed) {
            changeMedicine(machine, line);
          }
          if (!machine.job) {
            const next = nextJob(line);
            if (next) {
              startJob(next, line);
            }
          }
          if (machine.phase === "Setup" && machine.remaining <= EPS) {
            machine.phase = "Ready";
          }
          if (machine.phase === "Ready" && !missingComponent(machine.job, cycleQty(machine.job))) {
            startCycle(machine);
          }
        }
        if (unitsBefore === lastUnit && movesBefore === movements.length) {
          break;
        }
      }
      queue = queue.filter((job) => job.step < job.ops.length);
      const plant = plantNow();
      if (plant) {
        allocate(plant, onShift);
      }
      /** Time counts for a machine: the line is open and has the people and tools it needs. */
      const working = LINES.map((_, line) => onShift[line] && (!plant || machines[line].crewed));
      // The world acts before the player, who then sees the new orders and the line that stands still.
      const broken = takeDue(stops);
      if (broken.length) {
        broken.forEach(({ line }) => (machines[line].broken = true));
        continue;
      }
      const heard = takeDue(news);
      if (heard.length) {
        planner.at(now, today, received);
        planner.hear(heard);
        replan({ why: "New customer orders" });
        updateQueue();
        continue;
      }
      const slipped = takeDue(slips);
      if (slipped.length) {
        for (const { m, q } of slipped) {
          const gone = Math.min(q, stock[m]);
          if (gone > EPS) {
            moveStock(m, -gone, "Unseen");
            miss(m, gone);
          }
        }
        continue;
      }
      if (hidden && !isFound && hidden.found <= now) {
        findOut();
        planner.at(now, today, received);
        replan({ why: "Counted" });
        updateQueue();
        continue;
      }
      const counted = counts.filter(({ b, real }) => real === undefined && b <= now);
      if (counted.length) {
        for (const entry of counted) {
          const { m } = entry;
          Object.assign(entry, { booked: round6(stock[m] + unseen[m]), real: stock[m] });
          if (unseen[m]) {
            miss(m, -unseen[m]);
            recounted.add(m);
          }
        }
        continue; // the next morning's MRP covers what turned out to be missing
      }
      // The player decides on what the screens show: the state after everything due at this time.
      const decided = takeDue(waiting);
      if (decided.length) {
        decided.forEach(decide);
        continue; // let the floor react at the same time
      }
      while (checkpoints.length && checkpoints[0] <= now) {
        captured.push({ t: checkpoints.shift(), ...factoryState() });
      }
      let nextTime = dayEnd;
      const consider = (time) => {
        if (time > now + EPS && time < nextTime) {
          nextTime = time;
        }
      };
      for (const time of [
        waiting[0]?.t,
        checkpoints[0],
        news[0]?.t,
        stops[0]?.t,
        slips[0]?.t,
        ...counts.filter(({ real }) => real === undefined).map(({ b }) => b),
        isFound ? null : hidden?.found,
      ]) {
        // Exact, without the usual tolerance: nothing acts before its time.
        if (time > now && time < nextTime) {
          nextTime = time;
        }
      }
      if (!received) {
        consider(morning);
      }
      if (!shipped) {
        consider(shipping);
      }
      for (let line = 0; line < LINES.length; line++) {
        consider(opens[line]);
        consider(closes[line]);
        const machine = machines[line];
        if (working[line] && machine.remaining > EPS) {
          consider(now + machine.remaining);
        }
        if (onShift[line] && machine.waitSince != null) {
          consider(machine.waitSince + PATIENCE);
        }
      }
      for (const job of queue) {
        if (!job.begun) {
          consider(job.at);
        }
      }
      counts.forEach(({ a }) => consider(a));
      for (const belt of belts) {
        consider(beltExitTime(belt));
        consider(belt.entry + belt.pitch);
      }
      for (const { unit } of resting) {
        consider(unit.due);
      }
      if (site) {
        site.next(consider);
        machines.filter(isRepaired).forEach(({ down }) => consider(repairEnd(down)));
      }
      for (const batch of batches) {
        if (batch.state === "Testing" || batch.state === "Rework") {
          consider(batch.due);
        }
      }
      const elapsed = nextTime - now;
      if (elapsed <= 0) {
        throw Error("Event clock stalled");
      }
      for (let line = 0; line < LINES.length; line++) {
        const machine = machines[line];
        let job = machine.job;
        const stats = lineStats[line];
        let state = machine.phase;
        let material;
        let qty;
        if (!onShift[line]) {
          state = "Off shift";
        } else {
          if (!job) {
            job = queue.find(
              (candidate) => !candidate.begun && candidate.at <= now + EPS && fits(candidate, line),
            );
          }
          if (job && !stats.jobs.includes(job.id)) {
            stats.jobs.push(job.id);
          }
          if (machine.down) {
            state = machine.down.start == null ? "No technician" : machine.down.kind;
            stats.down += elapsed / HOUR;
          } else if (machine.dark) {
            state = "No power";
            stats.noPower += elapsed / HOUR;
          } else if (wantsPeople(machine) && !working[line]) {
            const { crew, needs, cleaners } = plant;
            const busy = sum(machines, (other, k) => (other.crewed ? Math.min(needs[k], crew) : 0));
            const cleaning = machines.filter((other) => other.cleaner).length;
            const people = Math.min(needs[line], crew) > crew - busy;
            const cleaner = state === "Cleaning" && !machine.cleaner && cleaning >= cleaners;
            state = cleaner && !people ? "No cleaner" : "No crew";
            stats[state === "No crew" ? "noCrew" : "noCleaner"] += elapsed / HOUR;
          } else if (state === "Cleaning") {
            stats.clean += elapsed / HOUR;
          } else if (state === "Setup" || state === "Running") {
            stats.used += elapsed / HOUR;
            usage[line][day] += elapsed / HOUR;
            if (state === "Setup") {
              stats.setup += elapsed / HOUR;
            }
          } else if (state === "Transfer") {
            const belt = beltFor(job.m);
            state = belt && belt.queue.length < belt.slots ? "Indexing" : "Blocked";
            material = job.m;
            qty = machine.part.left;
            if (state === "Blocked") {
              // On a shared belt the first unit decides, and it can be the other medicine's.
              material = belt?.queue[0].j.m ?? material;
              stats.blocked += elapsed / HOUR;
              stats.blockedBy[material] = (stats.blockedBy[material] || 0) + elapsed / HOUR;
            }
          } else if (job) {
            const missing = missingComponent(job, cycleQty(job));
            if (missing) {
              state = "Starved";
              material = missing.m;
              qty = missing.q;
              stats.starved += elapsed / HOUR;
              stats.idleCause[material] = (stats.idleCause[material] || 0) + elapsed / HOUR;
              if (!stats.wait.some((entry) => entry.id === job.id && entry.m === material)) {
                stats.wait.push(missing);
              }
              job.shortage ??= { m: material, d: day, q: qty };
            } else {
              state = "Idle";
            }
          }
        }
        logPeriod(line, now, nextTime, state, job, machine.part, material, qty, machine.remaining);
        if (working[line] && machine.remaining > 0) {
          machine.remaining = Math.max(0, machine.remaining - elapsed);
        }
      }
      now = nextTime;
    }
    if (site) {
      closeDay();
    }
    snapshots.push({
      stock: [...stock],
      ...(site && { dock: mats.map((_, material) => site.onDock(material)) }),
      quality: [...inspection],
      ...(qualityNow() && { quarantine: [...quarantine] }),
      held: [...held],
      lines: lineStats,
      packed,
      ontime: onTimeQty,
      late: lateQty,
      delivered,
      backlog,
      ...(config.customers && {
        owed: config.customers.map((_, c) =>
          sum(sales, (sale) =>
            (sale.c ?? 0) === c && sale.d <= today ? minus(sale.q, sale.arrived ?? 0) : 0,
          ),
        ),
      }),
      wip: belts.map((belt) => belt.queue.length),
      staged: staging.map((entry) => ({ m: entry.m, q: entry.q })),
    });
  }
  for (const job of jobs) {
    if (job.at != null && job.finish == null && job.step < job.ops.length) {
      const missing = missingComponent(job, cycleQty(job));
      if (missing) {
        job.block = missing.m;
      }
    }
  }
  // ---- Queries and results ----
  const blockedHours = sum(snapshots, (snap) => sum(snap.lines, (line) => line.blocked));
  function upper(list, value, key) {
    let low = 0;
    let high = list.length;
    for (; low < high;) {
      const mid = (low + high) >> 1;
      if (list[mid][key] <= value) {
        low = mid + 1;
      } else {
        high = mid;
      }
    }
    return low;
  }
  const stockAt = (material, time) => series[material][upper(series[material], time, "t") - 1]?.after || 0;
  function quarantineAt(material, time) {
    let k = qualityNow() ? upper(series[material], time, "t") - 1 : -1;
    while (k >= 0 && series[material][k].inTest == null) {
      k--;
    }
    return series[material][k]?.inTest ?? 0;
  }
  /** The truck to show at the door. With a site others can wait in the yard at the same time. */
  function truckAt(time) {
    const isHere = (visit) => time >= visit.in && time < visit.out;
    if (!site) {
      return trucks.find(isHere);
    }
    const atDoor = site.doors.find(({ a, b }) => a <= time && time < (b ?? Infinity));
    const here = trucks.filter(isHere);
    return here.find(({ no }) => no === atDoor?.no) ?? here.find(({ kind }) => kind === "Outbound");
  }
  /** Places in a store at a time, the rented ones included. */
  const limitAt = (material, time) =>
    rents.reduce(
      (places, { t, m, q }) => (m === material && t <= time ? limits[m] + q : places),
      limits[material],
    );
  function siteAt(time) {
    const { forklifts } = staff.findLast(({ t }) => t <= time);
    const down = LINES.map((_, line) => {
      const log = repairs.find(
        (entry) => entry.line === line && entry.a <= time && time < (entry.b ?? Infinity),
      );
      return log ? (log.start != null && log.start <= time ? log.kind : "No technician") : null;
    });
    return { ...site.at(time, forklifts), down };
  }
  function stateAt(time) {
    time = Math.min(HORIZON - 1e-4, Math.max(0, time));
    const stations = periods.map((list, line) => {
      const period = list[upper(list, time, "a") - 1];
      const progress =
        period.state === "Running"
          ? Math.max(
              0,
              Math.min(
                1,
                1 -
                  (period.left - time + period.a) /
                    ((period.part.q / period.part.j.ops[period.step].rate / (period.part.pace ?? 1)) * HOUR),
              ),
            )
          : 0;
      return { ...period, progress };
    });
    const conveyors = belts.map((belt) => {
      const entered = upper(belt.all, time, "enter");
      const onBelt = [];
      let ahead = Infinity;
      for (let k = Math.max(0, entered - belt.slots); k < entered; k++) {
        const unit = belt.all[k];
        if (unit.out != null && unit.out <= time) {
          continue;
        }
        let pos = Math.min(belt.slots, (time - unit.enter) / belt.pitch, ahead - 1);
        const previous = belt.all[k - 1];
        if (previous?.out != null && previous.out <= time) {
          pos = Math.min(pos, belt.slots - 1 + (time - previous.out) / belt.pitch);
        }
        onBelt.push({ p: unit, pos: Math.max(0, pos / belt.slots) });
        ahead = pos;
      }
      return onBelt;
    });
    const index = upper(movements, time, "t");
    const last = movements[index - 1];
    const truck = truckAt(time);
    return {
      t: time,
      stations,
      conveyors,
      stock: mats.map((_, material) => stockAt(material, time)),
      ...(qualityNow() && { quarantine: mats.map((_, material) => quarantineAt(material, time)) }),
      truck,
      last,
      index,
    };
  }
  const des = {
    series,
    periods,
    trucks,
    units,
    blocks,
    breaks: starvations,
    at: stateAt,
    upper,
    stockAt,
    ...(hidden && {
      /** What the records say is in stock. */
      bookedAt: (m, time) =>
        round6(stockAt(m, time) + (gaps.findLast((gap) => gap.m === m && gap.t <= time)?.q ?? 0)),
    }),
    limit: limits,
    ...(numbered && { limitAt }), // simulate() returns exactly what the original app does
    iterations: steps,
    slots: belts.map((belt) => belt.slots),
    events: movements,
    ...(site && {
      moves: site.moves,
      waits: site.waits,
      doors: site.doors,
      pickups: site.pickups(),
      siteAt,
    }),
  };
  const totalSales = sum(sales, (sale) => sale.q);
  const service = totalSales ? round6((100 * onTimeQty) / totalSales) : null;
  const avgStock =
    sum(snapshots, (snap) => sum(snap.stock, (qty, m) => (MATERIALS[m].finished ? qty : 0))) / 28;
  planner.project();
  const starvedHours = sum(snapshots, (snap) => sum(snap.lines, (line) => line.starved));
  const kpi = {
    blocked: blockedHours,
    starved: starvedHours,
    service,
    packed,
    backlog,
    cost: planner.spend(),
    total: totalSales,
    late: lateQty,
    ontime: onTimeQty,
    delivered,
    avgStock,
    peak: Math.max(...snapshots.map((snap) => snap.backlog)),
    orders: plan.length,
    overload: 0,
  };
  kpi.overload = sum(
    LINES.map((_, line) => line),
    (line) =>
      sum(
        times(28, (day) => Math.max(0, load[line][day] - capacity[line][day])),
        (hours) => hours,
      ),
  );
  if (plantNow()) {
    const hours = (key) => sum(snapshots, (snap) => sum(snap.lines, (line) => line[key]));
    Object.assign(kpi, { clean: hours("clean"), noCrew: hours("noCrew") + hours("noCleaner") });
  }
  if (qualityNow()) {
    Object.assign(kpi, { rejected, scrapped: sum(batches, (batch) => batch.scrapped ?? 0) });
  }
  if (site) {
    const came = trucks.filter(({ kind }) => kind === "Outbound").length;
    const hours = (key) => sum(snapshots, (snap) => sum(snap.lines, (line) => line[key]));
    const [down, noPower] = [hours("down"), hours("noPower")];
    Object.assign(kpi, { down, noPower, returned: site.totals.returned, trucks: came });
  }
  const result = {
    des,
    ...(hidden?.countHours && { counts }),
    ...(qualityNow() && { batches }),
    ...(site && { staff, repairs, rents }),
    ...(buffers.length && { buffers }),
    snap: snapshots,
    plan,
    req: requirements,
    events: movements,
    gross,
    supply,
    projected,
    load,
    capacity,
    usage,
    kpi,
    issues,
    config,
    sales,
  };
  if (waiting.length) {
    throw Error("The 28 days are over.");
  }
  for (const t of checkpoints) {
    captured.push({ t, ...factoryState() }); // the state at the end
  }
  return { result, planner, captured };
}
