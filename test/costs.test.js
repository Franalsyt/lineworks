// What a run costs, and where returned packs went. That lines, days and orders add up to the same total
// is checked for every site run in checks.js, the random games included.
import assert from "node:assert/strict";
import { test } from "node:test";
import { costs } from "../src/engine/costs.js";
import { runFactory } from "../src/engine/simulate.js";
import { traceBatch } from "../src/engine/trace.js";
import { DAY, HOUR, checkRun, past } from "./checks.js";
import { siteOpening } from "./helpers.js";

const play = (change, options) => {
  const run = runFactory(siteOpening(change), options);
  checkRun(run, () => run.config);
  return run;
};
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 0.01, `${text}: ${a} and ${b}`);
const billOf = (run) => Object.fromEntries(costs(run).lines.map(({ key, amount }) => [key, amount]));
const standard = play();
const bill = billOf(standard);

/** Nothing is made: 40 packs in stock go to one customer. */
const quiet = (change = () => {}) =>
  play((config) => {
    config.orders = [{ type: 0, m: 0, d: 4, q: 40, locked: true }];
    config.mats.forEach((mat, m) => Object.assign(mat, { ss: 0, quality: 0, stock: m ? 0 : 40 }));
    config.site.pickup.missed = [];
    change(config);
  });

test("a run in which almost nothing happens has a bill that can be checked by hand", () => {
  const run = quiet();
  assert.equal(run.sales[0].finished, 3);
  const { total, orders, days } = costs(run);
  const expected = {
    people: 20 * 10 * 6 * 28,
    power: 20 * 70 * 4,
    staff: 20 * (120 + 160),
    trucks: 20 * 180,
    stock: 3 * 40 * 0.04, // the evenings of D01 to D03; on D04 they are picked and leave
  };
  Object.entries(billOf(run)).forEach(([key, amount]) => near(amount, expected[key] ?? 0, key));
  near(total, 33600 + 5600 + 5600 + 3600 + 4.8, "total");
  assert.deepEqual(orders, []);
  near(days[5], 0, "a Saturday on which nobody works");
});

test("what is bought and not used is told apart from the total", () => {
  const more = quiet(({ orders }) => orders.push({ type: 3, m: 3, d: 10, q: 200, price: 9, locked: true }));
  assert.equal(costs(more).purchases, 1800);
  near(costs(more).total, costs(quiet()).total, "total");
});

test("each cost is counted once: a rate that doubles, doubles its own line and nothing else", () => {
  const run = play(({ site }) => (site.pickup.missed = [9]), {
    decisions: [
      { t: 9 * DAY, type: "truck", d: 10 },
      { t: 9 * DAY, type: "storage", m: 6, q: 80 },
      { t: 9 * DAY + 8 * HOUR, type: "service", line: 1 },
      { t: 19 * DAY, type: "storage", m: 6, q: 40 },
    ],
  });
  const before = billOf(run);
  const own = { trucks: ["truck", "extra"], repairs: ["repair", "service"], staff: ["forklift", "team"] };
  const lines = {
    ...own,
    people: ["wage"],
    energy: ["kwh"],
    power: ["kw"],
    rooms: ["room"],
    stock: ["hold"],
    late: ["late"],
    missing: ["missing"],
    returned: ["returned"],
  };
  const { rates } = run.config.site;
  assert.deepEqual(Object.values(lines).flat().sort(), Object.keys(rates).sort(), "every rate is used");
  for (const [line, keys] of Object.entries(lines)) {
    const site = structuredClone(run.config.site);
    keys.forEach((key) => (site.rates[key] *= 2));
    const after = billOf({ ...run, config: { ...run.config, site } });
    assert.ok(before[line] > 0 || line === "missing", line + " costs nothing here");
    for (const key of Object.keys(before)) {
      near(after[key], before[key] * (key === line ? 2 : 1), `${keys} on ${key}`);
    }
  }
  near(before.trucks, 19 * 180 + 260, "a truck that did not come is not paid");
  near(before.rooms, (10 * 80 + 9 * 40) * 0.12, "80 places from D10 to D19, then 40");
  const done = (kind) => run.repairs.filter((log) => log.kind === kind && log.start != null).length;
  assert.equal(done("Service"), 1);
  near(before.repairs, 350 * done("Repair") + 90, "repairs");
});

test("late, missing and returned packs are counted in packs", () => {
  const { kpi, snap } = standard;
  near(bill.late, 1.5 * snap.reduce((all, { backlog }) => all + backlog, 0), "late");
  assert.ok(kpi.backlog > 0 && kpi.returned > 0);
  near(bill.missing, 8 * kpi.backlog, "missing");
  near(bill.returned, 4 * kpi.returned, "returned");
});

test("a line that waits for a technician who never comes costs no repair", () => {
  const run = play(({ site }) => (site.repair.teams = 0));
  assert.ok(run.repairs.length);
  assert.equal(billOf(run).repairs, 0);
});

test("prices never steer the factory", () => {
  const free = play(({ site }) => Object.keys(site.rates).forEach((key) => (site.rates[key] = 0)));
  assert.equal(past(free, 28 * DAY), past(standard, 28 * DAY));
  near(costs(free).total, bill.materials, "only the materials are left");
});

test("materials cost what their lot was bought for, and the opening stock its list price", () => {
  const { events } = standard.des;
  const used = (from) =>
    events
      .filter(({ why, m }) => why === "Component issue" && m === 5)
      .flatMap(({ inputs }) => inputs)
      .filter(({ lot }) => from(lot && standard.orders[lot - 1]))
      .reduce((all, { q }) => all + q, 0);
  const dearer = play(({ orders }) => {
    orders.filter(({ type, m }) => type >= 3 && m === 5).forEach((order) => (order.price = 1.32));
  });
  const fixed = used((order) => order?.fixed);
  assert.ok(fixed > 0 && used((order) => !order) > 0);
  near(billOf(dearer).materials - bill.materials, fixed, "one euro more per carton of that purchase");
});

test("an order costs its standard, plus cleaning, a second setup, hand packing and rejects", () => {
  const { orders } = costs(standard);
  const { needs } = standard.config.plant;
  const { site } = standard.config;
  let plain = 0;
  let rejects = 0;
  for (const cost of orders) {
    const order = standard.orders[cost.id - 1];
    const [op] = order.ops;
    const hourly = needs[op.line] * site.rates.wage + site.power.needs[op.line] * site.rates.kwh;
    if (order.rejected && order.finish != null) {
      rejects++;
      assert.ok(cost.total > cost.standard + order.rejected * (hourly / op.rate), cost.no + " has rejects");
    }
    if (
      order.finish == null ||
      order.rejected ||
      order.aside?.length ||
      op.line === 3 ||
      order.q !== cost.made
    ) {
      continue;
    }
    plain++;
    const hours = standard.des.periods[op.line]
      .filter(({ job, state }) => job === cost.id && state === "Cleaning")
      .reduce((all, { a, b }) => all + (b - a) / HOUR, 0);
    const work = (op.setup + order.q / op.rate + hours) * hourly;
    near(cost.people + cost.energy, work, cost.no);
    near(cost.unit, cost.total / order.q, cost.no + " per piece");
  }
  assert.ok(plain > 20 && rejects > 5, `${plain} plain orders, ${rejects} with rejects`);
});

test("by hand the same packs take more hours, so they cost more than the standard", () => {
  const hand = costs(standard).orders.filter(({ id }) => standard.orders[id - 1].ops[0].line === 3);
  assert.ok(hand.length > 3);
  for (const { id, q, standard: planned, no } of hand) {
    // Two people on the packing line, one by hand; 24 or 36 packs an hour, and half an hour of setup.
    const { m, bom } = standard.orders[id - 1];
    const cartons = bom.find((item) => item.m === 5 || item.m === 10).q * (m ? 0.27 : 0.32);
    near(planned, cartons + (0.5 + q / (m ? 36 : 24)) * (2 * 28 + 15 * 0.25), no);
  }
});

test("packs that are bought are paid when they are sold, and come back with their price", () => {
  const run = play(({ mats, site }) => {
    Object.assign(mats[6], { source: "X", buy: true });
    site.returns.every = 3;
  });
  const isBought = ({ lot }) => lot && !run.orders[lot - 1].ops;
  const { price } = run.orders.find(({ m, ops }) => m === 6 && !ops);
  const packs = (reason) =>
    run.des.events
      .filter(({ why, m }) => why === reason && m === 6)
      .flatMap((event) => event.inputs ?? [event])
      .filter(isBought)
      .reduce((all, { q }) => all + q, 0);
  assert.ok(packs("To the dock") > 200 && packs("Returned") > 0);
  const { orders } = costs(run);
  const onOrders = orders.reduce((all, { materials }) => all + materials, 0);
  near(billOf(run).materials - onOrders, price * (packs("To the dock") - packs("Returned")), "bought packs");
});

test("a replan with other people and prices leaves the costs of the days before as they were", () => {
  const t = 10 * DAY + 10 * HOUR;
  const config = siteOpening(({ mats, plant, site }) => {
    plant.crew = 4;
    plant.needs = [2, 2, 1, 1];
    mats.forEach(({ vendors }) => vendors.forEach((vendor) => (vendor.price *= 3)));
    site.forklifts = 2;
  });
  const replanned = runFactory(siteOpening(), { decisions: [{ t, type: "replan", config }] });
  checkRun(replanned, (time) => (time < t ? replanned.rules[0].config : config));
  const [before, after] = [costs(standard), costs(replanned)];
  assert.deepEqual(after.days.slice(0, 10), before.days.slice(0, 10));
  // Who is there for a part of the day is paid for all of it: the second forklift from D11 on, 12 working days.
  near(billOf(replanned).staff - bill.staff, 12 * 120, "forklifts");
  near(billOf(replanned).people - bill.people, -11 * 10 * 2 * 28, "two people fewer");
  const done = before.orders.filter(({ id }) => standard.orders[id - 1].finishAt < t);
  assert.ok(done.length > 15);
  for (const order of done) {
    assert.deepEqual(
      after.orders.find(({ no }) => no === order.no),
      order,
    );
  }
});

test("packs that came back count as stock again, not as sold", () => {
  const run = play(({ site }) => (site.returns.every = 2));
  // By hand, pack by pack: what is in the plant at the end.
  const here = new Set();
  const names = ({ lot, index, q }) => Array.from({ length: q }, (_, k) => lot + "/" + (index + k));
  const loaded = new Set(run.des.moves.filter(({ from }) => from === "Dock").map(({ pno }) => pno));
  assert.ok(
    run.des.moves.every(({ to, pno }) => to !== "Dock" || loaded.has(pno)),
    "the dock is empty",
  );
  for (const event of run.des.series[0].concat(run.des.series[6])) {
    names({ ...event, q: Math.max(0, event.q) }).forEach((name) => here.add(event.m + ":" + name));
    (event.inputs ?? []).flatMap(names).forEach((name) => here.delete(event.m + ":" + name));
  }
  // And which customer has the others.
  const owner = new Map();
  const visits = run.des.trucks
    .filter(({ kind }) => kind === "Outbound")
    .map(({ t, items }) => ({ t, items }));
  const returns = run.des.events.filter(({ why }) => why === "Returned");
  for (const { items, m, ...event } of [...visits, ...returns].sort((a, b) => a.t - b.t)) {
    if (items) {
      items.forEach((item) =>
        item.src.flatMap(names).forEach((name) => owner.set(item.m + ":" + name, item.sale)),
      );
    } else {
      names(event).forEach((name) => owner.delete(m + ":" + name));
    }
  }
  let back = 0;
  for (const batch of run.batches) {
    const trace = traceBatch(run, batch.id);
    const pack = batch.m === 2 ? 0 : 6;
    const packs = new Set();
    const bottles = new Set();
    for (const unit of run.des.units[pack ? 7 : 1]) {
      if (!unit.rejected && unit.inputs.some(({ m, lot }) => m === batch.m && lot === batch.id)) {
        names({ lot: unit.j.id, index: unit.index, q: unit.q }).forEach((name) => bottles.add(name));
      }
    }
    for (const unit of run.des.units[pack]) {
      const own = unit.inputs.filter(({ m }) => m === (pack ? 7 : 1)).flatMap(names);
      if (own.some((name) => bottles.has(name))) {
        names({ lot: unit.j.id, index: unit.index, q: unit.q }).forEach((name) => {
          packs.add(name);
          if (unit.out == null) {
            here.add(pack + ":" + name); // on the belt, or on the machine that is blocked
          }
        });
      }
    }
    const inStock = [...packs].filter((name) => here.has(pack + ":" + name)).length;
    assert.equal(trace.inStock, inStock, batch.no + " in stock");
    const sold = {};
    for (const sale of [...packs].map((name) => owner.get(pack + ":" + name)).filter(Boolean)) {
      sold[sale] = (sold[sale] ?? 0) + 1;
    }
    assert.deepEqual(Object.fromEntries(trace.sales.map(({ id, q }) => [id, q])), sold, batch.no);
    back += trace.returned;
  }
  assert.ok(back > 100, back + " packs of a traced batch came back");
});

test("a forklift hired in the morning and sent away in the evening is paid for the day", () => {
  const more = (forklifts, t) => ({
    t,
    type: "replan",
    config: siteOpening(({ site }) => (site.forklifts = forklifts)),
  });
  const staffWith = (decisions) => billOf(runFactory(siteOpening(), { decisions })).staff;
  const day = 10 * DAY;
  near(staffWith([more(2, day + 6.02 * HOUR), more(1, day + 23 * HOUR)]) - bill.staff, 120, "one day");
  near(staffWith([more(2, day + 22 * HOUR), more(1, day + 23 * HOUR)]) - bill.staff, 0, "after hours");
});

test("materials from a dearer supplier are told apart from the standard", () => {
  assert.ok(costs(standard).orders.every(({ dearer }) => dearer === 0));
  const run = play(({ mats }) => [3, 4, 5, 9, 10].forEach((m) => (mats[m].allocation = "B")));
  const { orders } = costs(run);
  assert.ok(orders.filter(({ dearer }) => dearer > 1).length > 20);
  assert.ok(orders.every(({ dearer, materials }) => dearer >= 0 && dearer <= materials));
});
