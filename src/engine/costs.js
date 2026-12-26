import { LINE_NAMES, MATERIALS } from "./catalog.js";
import { lineCenter } from "./organisation.js";
import { isBought, round6, sum, times } from "./util.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
const WORK = ["Cleaning", "Setup", "Running"];
const LEAVES = ["Component issue", "To the dock"]; // here goods are used up, or sold

const NAMES = {
  materials: "Materials used",
  people: "People",
  energy: "Energy",
  power: "Power connection",
  staff: "Forklifts and technicians",
  repairs: "Repairs and services",
  trucks: "Trucks",
  rooms: "Rented places",
  stock: "Stock",
  late: "Late packs",
  missing: "Not delivered on D28",
  returned: "Returned packs",
};

/** The cost centers that carry what the lines do not. Penalties belong to none. */
const WAREHOUSE = "4700";
const MAINTENANCE = "4800";
const OVERHEAD = "4900";
const CENTERS = {
  power: OVERHEAD,
  repairs: MAINTENANCE,
  trucks: WAREHOUSE,
  rooms: WAREHOUSE,
  stock: WAREHOUSE,
  returned: WAREHOUSE,
  late: null,
  missing: null,
};

const BY_HAND = LINE_NAMES.indexOf("Hand packing");
/** The operation as the recipe has it. In a job that was packed by hand the two lines are swapped. */
const plannedOn = (op) => (op.line === BY_HAND && op.alt ? op.alt : op);

/** What an hour of a line costs: its people, and its energy up to the limit of the connection. */
export const activityPrices = ({ plant, site: { rates, power } }, line) => ({
  labor: Math.min(plant.needs[line], plant.crew) * rates.wage,
  energy: Math.min(power.needs[line], power.limit) * rates.kwh,
});

/** The entry of a list in order of time that is in force at `t`. */
const inForce = (list, t) => list.findLast((entry) => entry.t <= t);

/**
 * What the 28 days cost, counted afterwards from what happened. It never steers the engine. Each cost
 * is counted in one place only: materials when they are used, not when they are bought, so what was
 * spent on purchases is told apart.
 *
 * run: a finished result of runFactory with a site. Returns { lines, days, orders, rest, total, purchases, centers }:
 *   lines: [{ key, name, amount }] and days, one amount per day, both add up to total
 *   orders: per process order that has begun { id, no, m, q, made, materials, people, energy, total,
 *     unit, standard, dearer }. dearer: what its materials cost above the first supplier's price. unit: per good piece, null before the first one. standard: what its whole
 *     quantity should cost, from the bill of material at the first supplier's price and the hours of the recipe.
 *     The order for packs does not contain its vials: those are on their own orders.
 *   rest: what belongs to no order, such as waiting time, the dock, trucks, stock and late packs
 *   centers: the same costs without materials by cost center, [{ key, center, days }]. A line has the people and
 *     the energy of its work; people who are paid and do not work on a line are plant overhead.
 */
export function costs(run) {
  const { site, customers } = run.config; // its prices are fixed for the whole run
  const { rates, power } = site;
  const amounts = Object.fromEntries(Object.keys(NAMES).map((key) => [key, times(28)]));
  const add = (key, day, amount) => (amounts[key][day] += amount);
  const worked = LINE_NAMES.map(() => ({ people: times(28), energy: times(28) }));
  const hired = { forklifts: times(28), teams: times(28) };
  const perOrder = new Map();
  const costOf = (id) => {
    if (!perOrder.has(id)) {
      perOrder.set(id, { materials: 0, people: 0, energy: 0, dearer: 0 });
    }
    return perOrder.get(id);
  };
  const listPrice = (m, t) => inForce(run.rules, t).config.mats[m].vendors[0].price;
  const boughtAt = (m, t) => isBought(inForce(run.rules, t).config.mats[m]);
  /** What a piece of a lot was bought for, 0 if it was made here. */
  function priceOf(m, lot) {
    const order = run.orders[lot - 1];
    if (order?.ops || (!order && MATERIALS[m].level < 3)) {
      return 0;
    }
    return order?.price ?? listPrice(m, 0);
  }
  const wage = (line, t) => activityPrices(inForce(run.rules, t).config, line).labor;
  const openHours = (day) => Math.max(...run.capacity.map((days) => days[day]));
  /** The most of something that was here while the site was open: it is paid for the whole day. */
  const mostOf = (key, day) => {
    const opened = openHours(day);
    const begin = Math.min(6, 24 - opened);
    const dock = inForce(run.rules, (day + 1) * DAY - 1).config.site.hours;
    const from = day * DAY + Math.min(begin, dock[0]) * HOUR;
    const to = day * DAY + Math.max(begin + opened, dock[1]) * HOUR;
    const later = run.staff.filter(({ t }) => t > from && t < to);
    return Math.max(...[inForce(run.staff, from), ...later].map((entry) => entry[key]));
  };
  const energy = (line) => activityPrices(run.config, line).energy;

  for (const { why, d, t, m, lot, q, inputs, order: forOrder } of run.des.events) {
    if (LEAVES.includes(why)) {
      const amount = sum(inputs, (input) => input.q * priceOf(input.m, input.lot));
      add("materials", d, amount);
      if (why === "Component issue") {
        costOf(lot).materials += amount;
        costOf(lot).dearer += sum(
          inputs,
          (input) => input.q * Math.max(0, priceOf(input.m, input.lot) - listPrice(input.m, t)),
        );
      }
    } else if (why === "Returned from order") {
      const amount = q * priceOf(m, lot);
      add("materials", d, -amount);
      costOf(forOrder).materials -= amount;
    } else if (why === "Returned") {
      add("returned", d, q * rates.returned);
      add("materials", d, -q * priceOf(m, lot)); // a pack that was bought is there again
    }
  }
  run.des.periods.forEach((list, line) => {
    for (const { state, a, b, d, job } of list) {
      if (WORK.includes(state)) {
        const hours = (b - a) / HOUR;
        add("energy", d, hours * energy(line));
        costOf(job).energy += hours * energy(line);
        costOf(job).people += hours * wage(line, a);
        worked[line].energy[d] += hours * energy(line);
        worked[line].people[d] += hours * wage(line, a);
      }
    }
  });
  run.snap.forEach(({ stock, dock, backlog, owed }, day) => {
    const hours = openHours(day);
    add("people", day, hours * mostOf("crew", day) * rates.wage); // paid, worked or not
    if (day % 7 < 5 || hours > 0) {
      add("power", day, power.limit * rates.kw);
      hired.forklifts[day] = mostOf("forklifts", day) * rates.forklift;
      hired.teams[day] = mostOf("teams", day) * rates.team;
      add("staff", day, hired.forklifts[day] + hired.teams[day]);
    }
    MATERIALS.slice(0, stock.length).forEach(({ finished }, m) => {
      if (finished) {
        const rent = run.rents.findLast((entry) => entry.m === m && entry.t < (day + 1) * DAY);
        add("rooms", day, (rent?.q ?? 0) * rates.room);
        add("stock", day, (stock[m] + dock[m]) * rates.hold);
      }
    });
    add("late", day, customers ? sum(owed, (q, c) => q * customers[c].late) : backlog * rates.late);
  });
  for (const { kind, start } of run.repairs) {
    if (start != null) {
      add("repairs", Math.floor(start / DAY), kind === "Repair" ? rates.repair : rates.service);
    }
  }
  for (const { d, extra, state } of run.des.pickups) {
    if (state === "Gone") {
      add("trucks", d, extra ? rates.extra : rates.truck);
    }
  }
  add(
    "missing",
    27,
    customers
      ? sum(run.snap.at(-1).owed, (q, c) => q * customers[c].missing)
      : run.kpi.backlog * rates.missing,
  );

  const orders = [...perOrder].map(([id, own]) => {
    const { no, m, q, posted, bom, ops, placed, startAt: started } = run.orders[id - 1];
    const startAt = started ?? placed; // goods can be issued to an order before its line starts
    const total = own.materials + own.people + own.energy;
    const standard =
      sum(bom, (item) => (boughtAt(item.m, startAt) ? item.q * listPrice(item.m, startAt) : 0)) +
      sum(ops, (op) => {
        const { line, setup, rate } = plannedOn(op);
        return (setup + q / rate) * (wage(line, startAt) + energy(line));
      });
    return { id, no, m, q, made: posted, ...own, total, unit: posted > 0 ? total / posted : null, standard };
  });
  const lines = Object.entries(NAMES).map(([key, name]) => ({
    key,
    name,
    amount: sum(amounts[key], (n) => n),
  }));
  const total = round6(sum(lines, ({ amount }) => amount));
  const idle = amounts.people.map((paid, day) => paid - sum(worked, ({ people }) => people[day]));
  const centers = [
    ...worked.flatMap(({ people, energy }, line) => [
      { key: "people", center: lineCenter(line), days: people },
      { key: "energy", center: lineCenter(line), days: energy },
    ]),
    { key: "people", center: OVERHEAD, days: idle },
    { key: "staff", center: WAREHOUSE, days: hired.forklifts },
    { key: "staff", center: MAINTENANCE, days: hired.teams },
    ...Object.entries(CENTERS).map(([key, center]) => ({ key, center, days: amounts[key] })),
  ];
  return {
    lines,
    days: times(28, (day) => sum(Object.values(amounts), (days) => days[day])),
    orders: orders.sort((a, b) => a.id - b.id),
    rest: total - sum(orders, (order) => order.total),
    total,
    purchases: run.kpi.cost,
    centers,
  };
}

/**
 * What each customer brought in a finished run with customers, null without: [{ c, packs, late, arrived,
 * open, revenue, fees }]. revenue: what has arrived by D28 at the price of this customer. fees: for late packs
 * per evening and for packs still open at the end; they are part of costs(), not on top of it.
 */
export function customerBill(run) {
  const { customers } = run.config;
  return (
    customers?.map(({ price, late, missing }, c) => {
      const mine = run.sales.filter((sale) => (sale.c ?? 0) === c);
      const open = run.snap.at(-1).owed[c];
      return {
        c,
        packs: sum(mine, ({ q }) => q),
        late: round6(sum(mine, (sale) => sale.late ?? 0)),
        arrived: round6(sum(mine, (sale) => sale.arrived ?? 0)),
        open,
        revenue: round6(sum(mine, ({ m, arrived = 0 }) => arrived * price[m])),
        fees: round6(sum(run.snap, ({ owed }) => owed[c]) * late + open * missing),
      };
    }) ?? null
  );
}
