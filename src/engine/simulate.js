import { ELEMENT_NAMES, LINE_NAMES, MATERIAL_NAMES, UNITS } from "./catalog.js";
import { dayCode, formatNumber, round6, sum, times } from "./util.js";

/**
 * Runs one 28-day plan and its execution, always from day 1. Pure: same config, same result.
 *
 * Two steps. First MRP: explode demand into requirements, then cover shortages with
 * purchase and production orders. Then a discrete-event run, second by second, on three
 * lines with finite stores and belts; it also replans each morning.
 *
 * Short field names used throughout: m material, d day, q quantity, t time in seconds,
 * a/b start/end of a period, l line. Lines: 0 blending, 1 filling, 2 packing.
 *
 * Known limits: every proposal is released automatically, there is no checkpoint, and
 * order ids are plain counters, so any change to demand can renumber later orders.
 */
export function simulate(config) {
  const { mats, orders, shifts } = config;
  const openHours = (line, day) => {
    const shift = shifts[line];
    return (shift.weekend || ((day % 7) + 7) % 7 < 5) &&
      !(shift.out >= 0 && day >= shift.out && day < shift.out + shift.span)
      ? shift.hours
      : 0;
  };
  const workdaysBefore = (day, count) => {
    let date = day;
    for (; count > 0;) {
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
  // ---- Planning (MRP) ----
  const stock = mats.map((mat) => mat.stock);
  const inspection = mats.map((mat) => mat.quality);
  const held = mats.map(() => 0);
  const plan = [];
  const jobs = [];
  const receipts = [];
  const requirements = [];
  const movements = [];
  const snapshots = [];
  const issues = [];
  let lastOrder = 0;
  let spend = 0;
  const reservations = [];
  const sales = [];
  const gross = mats.map(() => times(28));
  const supply = mats.map(() => times(28));
  const projected = mats.map(() => times(28));
  const load = LINE_NAMES.map(() => times(28));
  const usage = LINE_NAMES.map(() => times(28));
  const capacity = LINE_NAMES.map((_, line) => times(28, (day) => openHours(line, day)));
  let today = 0;
  function addRequirement(material, day, qty, why, ref = "") {
    day = Math.max(0, day);
    if (day < 28) {
      gross[material][day] = round6(gross[material][day] + qty);
      requirements.push({ m: material, d: day, q: qty, why, ref });
    }
  }
  function addSupply(material, day, qty, kind, fixed, extra = {}) {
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
    if (day < 28) {
      supply[material][day] = round6(supply[material][day] + order.q);
    }
    return order;
  }
  function addReceipt(material, day, qty, kind, fixed, extra = {}) {
    const receipt = addSupply(material, day, qty, kind, fixed, { arrival: day, release: null, ...extra });
    receipts.push(receipt);
    if (receipt.price != null) {
      spend += qty * receipt.price;
    }
    return receipt;
  }
  const minus = (a, b) => round6(a - b);
  function planPurchase(material, day, qty, earliest, why) {
    const mat = mats[material];
    const vendors = mat.vendors
      .map((vendor, index) => ({ i: index, ...vendor, lt: mat.usePIR ? vendor.lead : mat.lead }))
      .filter((vendor) => vendor.allowed && day >= vendor.from && day <= vendor.to);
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
      ? material === 2 || material === 3
        ? round6((qty * mat.quota) / 100)
        : Math.round((qty * mat.quota) / 100)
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
  function planJob(material, day, qty, kind, fixed, earliest, why) {
    const mat = mats[material];
    const version = mat.versions[mat.version];
    if (!(day >= version.from && day <= version.to && qty >= version.min && qty <= version.max) && !fixed) {
      issues.push({
        m: material,
        d: day,
        msg:
          "Version " +
          (mat.version ? "B" : "A") +
          " excludes " +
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
        ready = startFromFinish(ready - ops[k].wait / 8, ops[k]);
      }
    }
    ready = Math.max(earliest, ready);
    const release = Math.floor(ready + 1e-8);
    const bom = version.bom
      .map((item) => ({ m: item.m, q: round6(qty * item.q) }))
      .filter((item) => item.q > 0);
    const job = addSupply(material, day, qty, kind, fixed, {
      release,
      ready,
      bom,
      ops,
      step: 0,
      left: ops[0].hrs,
      why,
    });
    for (const item of bom) {
      addRequirement(item.m, release, item.q, "Dependent req.", "Order " + job.id);
    }
    jobs.push(job);
    let cursor = ready;
    for (const op of ops) {
      let hours = op.hrs;
      for (; hours > 1e-8 && cursor < 28;) {
        const onDay = Math.floor(cursor);
        const open = openHours(op.line, onDay);
        const worked = Math.min(hours, open * (1 + onDay - cursor));
        load[op.line][onDay] += worked;
        hours -= worked;
        cursor = hours > 1e-8 || !open ? onDay + 1 : cursor + worked / open;
      }
      cursor += op.wait / 8;
    }
    return job;
  }
  function coverShortage(material, day, qty, earliest, why) {
    const mat = mats[material];
    const lots = mat.lot === "FX" ? Math.max(1, Math.ceil(qty / mat.size - 1e-10)) : 1;
    if (plan.length + lots > 2500) {
      throw Error("Over 2,500 proposals. Increase the fixed lot or reduce demand.");
    }
    for (let k = 0; k < lots; k++) {
      const lotQty = mat.lot === "FX" ? mat.size : round6(qty);
      if (mat.source === "F" || (mat.source === "X" && mat.buy)) {
        planPurchase(material, day, lotQty, earliest, why);
      } else {
        planJob(material, day, lotQty, "Planned order", false, earliest, why);
      }
    }
  }
  mats.forEach((mat, material) => {
    if (mat.quality && mat.release >= 0 && mat.release < 28) {
      addReceipt(material, mat.release, mat.quality, "Quality release", true);
    }
  });
  orders.forEach((order) => {
    const { m: material, d: day, q: qty, type } = order;
    if (type === 0) {
      sales.push({ ...order, left: qty });
      addRequirement(material, day, qty, ELEMENT_NAMES[type]);
    } else if (type === 2) {
      reservations.push({ ...order, left: qty });
      addRequirement(material, 0, qty, "Reservation", dayCode(day) + " issue");
    } else if (type >= 3 && order.locked) {
      if (type < 7) {
        addReceipt(material, day, qty, ELEMENT_NAMES[type], true, {
          price: type === 5 ? 0 : (order.price ?? mats[material].vendors[0].price),
          vendor: order.vendor,
        });
      } else {
        planJob(material, day, qty, ELEMENT_NAMES[type], true, 0, "Firm receipt");
      }
    }
  });
  mats.forEach((_, material) =>
    times(28, (day) => {
      const net =
        sum(orders, (order) => (order.type === 1 && order.m === material && order.d === day ? order.q : 0)) -
        sum(sales, (sale) => (sale.m === material && sale.d === day ? sale.q : 0));
      if (net > 0) {
        addRequirement(material, day, net, "Net forecast");
      }
    }),
  );
  sales.sort((a, b) => a.d - b.d);
  reservations.sort((a, b) => a.d - b.d);
  mats.forEach((mat, material) => {
    let balance = mat.stock;
    for (let day = 0; day < 28; day++) {
      balance = round6(balance + supply[material][day] - gross[material][day]);
      if (mat.mrp === "PD" && balance < mat.ss - 1e-7) {
        const before = supply[material][day];
        coverShortage(
          material,
          day,
          mat.ss - balance,
          0,
          "Net need " + formatNumber(mat.ss - balance) + " on " + dayCode(day),
        );
        balance = round6(balance + supply[material][day] - before);
      }
      projected[material][day] = balance;
    }
  });
  // ---- Execution (discrete events) ----
  const limits = config.limits || [320, 720, 640];
  const EPS = 1e-6;
  const DAY = 86400;
  const HOUR = 3600;
  const HORIZON = 28 * DAY;
  const belts = [
    { slots: 4, pitch: 18, m: 0 },
    { slots: 12, pitch: 7, m: 1 },
  ].map((belt) => ({ ...belt, queue: [], all: [], last: -1e8, entry: -1e8 }));
  const series = mats.map(() => []);
  const periods = LINE_NAMES.map(() => []);
  const trucks = [];
  const blocks = [];
  const starvations = [];
  const units = mats.map(() => []);
  const lots = mats.map(() => []);
  const lotHead = mats.map(() => 0);
  const machines = LINE_NAMES.map(() => ({ job: null, part: null, remaining: 0, phase: "Idle" }));
  const staging = [];
  const resting = [];
  let now = 0;
  let lateQty = 0;
  let onTimeQty = 0;
  let delivered = 0;
  let backlog = 0;
  let packed = 0;
  let steps = 0;
  let lastUnit = 0;
  const freeSpace = (material) =>
    material < 3 ? Math.max(0, round6(limits[material] - stock[material])) : Infinity;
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
    if (stock[material] < -EPS || (material < 3 && stock[material] > limits[material] + EPS)) {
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
  function fillReservations() {
    for (const reservation of reservations) {
      const qty = Math.min(stock[reservation.m], reservation.left);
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
        moveStock(entry.m, qty, entry.why, entry.lot ? "Order " + entry.lot : "", entry.lot, entry.index);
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
  function receiveTrucks() {
    const items = [];
    for (const receipt of receipts) {
      if (!receipt.unloaded && receipt.arrival <= today) {
        receipt.unloaded = true;
        receipt.docked = now;
        if (receipt.kind === "Quality release") {
          inspection[receipt.m] = 0;
        } else {
          items.push({ m: receipt.m, id: receipt.id, q: receipt.q });
        }
        staging.push({
          m: receipt.m,
          lot: receipt.id,
          r: receipt,
          q: receipt.q,
          why: receipt.kind,
          index: 0,
        });
      }
    }
    if (items.length) {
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
    const lastPlanned = lastOrder;
    mats.forEach((mat, material) => {
      const openSupply = sum(plan, (order) =>
        order.m === material && !order.invalid && order.finish == null ? order.q - (order.posted || 0) : 0,
      );
      const position =
        stock[material] +
        openSupply +
        sum(staging, (entry) => (!entry.lot && entry.m === material ? entry.q : 0));
      if (mat.mrp === "VB") {
        if (position < mat.rop - EPS) {
          coverShortage(
            material,
            today,
            mat.rop - position,
            today,
            "Position " + formatNumber(position) + " below " + formatNumber(mat.rop),
          );
        }
      } else if (jobs.some((job) => job.id > lastPlanned && job.bom.some((item) => item.m === material))) {
        const demand = sum(jobs, (job) =>
          job.step === 0
            ? sum(job.bom, (item) => (item.m === material ? item.q * (1 - (job.issued || 0) / job.q) : 0))
            : 0,
        );
        const short = round6(demand + mat.ss - position);
        if (short > EPS) {
          coverShortage(material, today, short, today, "New component demand");
        }
      }
    });
    receiveTrucks();
  }
  function shipOrders() {
    const items = [];
    for (const sale of sales) {
      if (sale.d > today || sale.left <= EPS) {
        continue;
      }
      const qty = Math.min(stock[sale.m], sale.left);
      if (qty) {
        const movement = moveStock(sale.m, -qty, "Shipped", "Due " + dayCode(sale.d));
        items.push({ m: sale.m, q: qty, d: sale.d, src: movement });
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
  const shiftStart = (line, day) => day * DAY + Math.min(6, 24 - openHours(line, day)) * HOUR;
  const shiftEnd = (line, day) => shiftStart(line, day) + openHours(line, day) * HOUR;
  const cycleQty = (job) =>
    Math.min(
      job.m === 2 ? 10 : job.m < 2 ? 1 : Math.max(1, Math.min(25, job.q)),
      minus(job.q, job.processed),
    );
  const componentNeed = (job, item, qty) =>
    round6(((job.processed + qty) * item.q) / job.q) - round6((job.processed * item.q) / job.q);
  function missingComponent(job, qty) {
    if (job.step !== 0) {
      return null;
    }
    for (const item of job.bom) {
      const short = minus(componentNeed(job, item, qty), stock[item.m]);
      if (short > EPS) {
        return { m: item.m, q: short, id: job.id };
      }
    }
    return null;
  }
  function receiveUnit(unit, qty) {
    const job = unit.j;
    moveStock(job.m, qty, job.kind, "Order " + job.id, job.id, round6(unit.index + unit.q - unit.left));
    unit.left = minus(unit.left, qty);
    job.posted = round6(job.posted + qty);
    if (job.m === 0) {
      packed += qty;
    }
    if (unit.left <= EPS) {
      unit.out = now;
    }
    if (job.posted >= job.q - EPS) {
      job.finish = today;
      job.finishAt = now;
    }
    fillReservations();
  }
  const beltExitTime = (belt) =>
    belt.queue.length ? Math.max(belt.queue[0].arrive, belt.last + belt.pitch) : Infinity;
  function leaveMachine(unit) {
    const job = unit.j;
    const material = job.m;
    const belt = belts[material];
    if (!belt) {
      const qty = Math.min(freeSpace(material), unit.left);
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
  function runBelts() {
    for (const belt of belts) {
      if (beltExitTime(belt) <= now + EPS && freeSpace(belt.m) >= belt.queue[0].left - EPS) {
        const unit = belt.queue.shift();
        belt.last = now;
        receiveUnit(unit, unit.left);
      }
    }
    unloadStaging();
  }
  function startJob(job, line) {
    const machine = machines[line];
    const op = job.ops[job.step];
    machine.job = job;
    machine.remaining = op.setup * HOUR;
    machine.phase = "Setup";
    machine.part = null;
    if (job.start == null) {
      job.start = today;
      job.startAt = now;
    }
    job.begun = true;
  }
  function finishOperation(machine) {
    const job = machine.job;
    const op = job.ops[job.step];
    job.step++;
    job.begun = false;
    job.processed = 0;
    job.at = now + op.wait * HOUR;
    machine.phase = "Idle";
    machine.job = null;
    machine.part = null;
    machine.remaining = 0;
  }
  function finishStep(machine) {
    if (!machine.job || machine.remaining > EPS) {
      return;
    }
    const job = machine.job;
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
    if (job.step < job.ops.length - 1) {
      machine.part = null;
      machine.phase = "Ready";
      if (job.processed >= job.q - EPS) {
        finishOperation(machine);
      }
      return;
    }
    units[job.m].push(unit);
    if (job.ops[job.step].wait > 0) {
      unit.due = now + job.ops[job.step].wait * HOUR;
      resting.push(unit);
      machine.part = null;
      machine.phase = "Ready";
      if (job.processed >= job.q - EPS) {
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
    if (job.processed >= job.q - EPS) {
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
          inputs.push(
            ...moveStock(item.m, -need, "Component issue", "Order " + job.id, job.id, job.processed),
          );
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
  let queue = [];
  for (today = 0; today < 28; today++) {
    const releaseJobs = function () {
      for (const job of jobs) {
        if (job.release <= day && job.at == null) {
          const line = job.ops[0].line;
          const offset = job.ready - Math.floor(job.ready);
          job.at = opens[line] + offset * openHours(line, day) * HOUR;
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
    const opens = LINE_NAMES.map((_, line) => shiftStart(line, day));
    const closes = LINE_NAMES.map((_, line) => shiftEnd(line, day));
    const morning = Math.min(dayStart + 6 * HOUR, ...opens);
    const shipping = Math.min(dayEnd - 0.01, Math.max(dayStart + 17 * HOUR, ...closes));
    let received = false;
    let shipped = false;
    const lineStats = LINE_NAMES.map((_, line) => ({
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
    }));
    const byUrgency = (a, b) => a.d - b.d || Number(b.fixed) - Number(a.fixed) || a.id - b.id;
    for (releaseJobs(); now < dayEnd - EPS;) {
      if (++steps > 285000) {
        throw Error("This run exceeds 285,000 events. Reduce order quantities or line rates.");
      }
      if (now >= morning - EPS && !received) {
        morningReplan();
        releaseJobs();
        received = true;
      }
      for (let line = 0; line < 3; line++) {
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
        runBelts();
        for (let k = 0; k < resting.length;) {
          if (resting[k].due <= now + EPS && leaveMachine(resting[k])) {
            resting.splice(k, 1);
          } else {
            k++;
          }
        }
        for (const machine of machines) {
          tryTransfer(machine);
        }
        for (const line of [2, 1, 0]) {
          if (!onShift[line]) {
            continue;
          }
          const machine = machines[line];
          if (!machine.job) {
            const next = queue.find(
              (job) =>
                !job.begun &&
                job.at <= now + EPS &&
                job.ops[job.step]?.line === line &&
                !missingComponent(job, cycleQty(job)),
            );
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
      let nextTime = dayEnd;
      const consider = (time) => {
        if (time > now + EPS && time < nextTime) {
          nextTime = time;
        }
      };
      if (!received) {
        consider(morning);
      }
      if (!shipped) {
        consider(shipping);
      }
      for (let line = 0; line < 3; line++) {
        consider(opens[line]);
        consider(closes[line]);
        const machine = machines[line];
        if (onShift[line] && machine.remaining > EPS) {
          consider(now + machine.remaining);
        }
      }
      for (const job of queue) {
        if (!job.begun) {
          consider(job.at);
        }
      }
      for (const belt of belts) {
        consider(beltExitTime(belt));
        consider(belt.entry + belt.pitch);
      }
      for (const unit of resting) {
        consider(unit.due);
      }
      const elapsed = nextTime - now;
      if (elapsed <= 0) {
        throw Error("Event clock stalled");
      }
      for (let line = 0; line < 3; line++) {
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
              (candidate) =>
                !candidate.begun && candidate.at <= now + EPS && candidate.ops[candidate.step]?.line === line,
            );
          }
          if (job && !stats.jobs.includes(job.id)) {
            stats.jobs.push(job.id);
          }
          if (state === "Setup" || state === "Running") {
            stats.used += elapsed / HOUR;
            usage[line][day] += elapsed / HOUR;
            if (state === "Setup") {
              stats.setup += elapsed / HOUR;
            }
          } else if (state === "Transfer") {
            const belt = belts[job.m];
            state = belt && belt.queue.length < belt.slots ? "Indexing" : "Blocked";
            material = job.m;
            qty = machine.part.left;
            if (state === "Blocked") {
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
        if (onShift[line] && machine.remaining > 0) {
          machine.remaining = Math.max(0, machine.remaining - elapsed);
        }
      }
      now = nextTime;
    }
    snapshots.push({
      stock: [...stock],
      quality: [...inspection],
      held: [...held],
      lines: lineStats,
      packed,
      ontime: onTimeQty,
      late: lateQty,
      delivered,
      backlog,
      wip: belts.map((belt) => belt.queue.length),
      staged: staging.map((entry) => ({ m: entry.m, q: entry.q })),
    });
  }
  for (const job of jobs) {
    if (job.finish == null && job.step < job.ops.length) {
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
                    ((period.part.q / period.part.j.ops[period.step].rate) * HOUR),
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
    const truck = trucks.find((visit) => time >= visit.in && time < visit.out);
    return {
      t: time,
      stations,
      conveyors,
      stock: mats.map((_, material) => stockAt(material, time)),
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
    limit: limits,
    iterations: steps,
    slots: belts.map((belt) => belt.slots),
    events: movements,
  };
  const totalSales = sum(sales, (sale) => sale.q);
  const service = totalSales ? round6((100 * onTimeQty) / totalSales) : null;
  const avgStock = sum(snapshots, (snap) => snap.stock[0]) / 28;
  mats.forEach((mat, material) => {
    let balance = mat.stock;
    for (let day = 0; day < 28; day++) {
      balance = round6(balance + supply[material][day] - gross[material][day]);
      projected[material][day] = balance;
    }
  });
  const starvedHours = sum(snapshots, (snap) => sum(snap.lines, (line) => line.starved));
  const kpi = {
    blocked: blockedHours,
    starved: starvedHours,
    service,
    packed,
    backlog,
    cost: spend,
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
    LINE_NAMES.map((_, line) => line),
    (line) =>
      sum(
        times(28, (day) => Math.max(0, load[line][day] - capacity[line][day])),
        (hours) => hours,
      ),
  );
  return {
    des,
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
}
