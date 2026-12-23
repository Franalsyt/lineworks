import { ELEMENT_NAMES, LINE_NAMES, MATERIALS, UNITS } from "./catalog.js";
import { dayCode, formatNumber, minus, round6, sum, times } from "./util.js";

/**
 * MRP: explodes demand into requirements, then covers shortages with purchase and production
 * orders. Execution keeps the returned planner and calls it again when new needs appear.
 */
export function createPlanner(config) {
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
  const plan = [];
  const jobs = [];
  const receipts = [];
  const requirements = [];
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
  return {
    openHours,
    coverShortage,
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
    spend: () => spend,
  };
}
