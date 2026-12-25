// Why a customer order is late: which job was to fill it, and what held up that job's line.
import { CUSTOMER_NAMES, LINE_NAMES, MATERIALS, MATERIAL_NAMES } from "../engine/catalog.js";
import { arrivalAfter } from "../engine/site.js";
import { dayCode, sum } from "../engine/util.js";
import { truckName } from "./dock.js";
import { DAY, oneDecimal } from "./format.js";

/** The order that covers the last part of a sale, null if there is none. */
export function makerOf(sale, run) {
  const makers = run.orders.filter(
    (order) =>
      order.m === sale.m && order.dropped == null && order.covers?.some((piece) => piece.id === sale.id),
  );
  const end = (order) => order.finishAt ?? Infinity;
  return makers.reduce((last, order) => (!last || end(order) >= end(last) ? order : last), null);
}

const LOST = {
  Blocked: (name, hours, m, site) => {
    const { finished, store, medicine } = MATERIALS[m];
    const rack = site ? medicine.toLowerCase() + " rack" : "warehouse";
    return `${name} blocked ${hours} h, ${finished ? rack : store.toLowerCase()} full`;
  },
  Starved: (name, hours, m) => `${name} waited ${hours} h for ${MATERIAL_NAMES[m]}`,
  Cleaning: (name, hours) => `Cleaning for ${name.toLowerCase()}, ${hours} h`,
  "No crew": (name, hours) => `No crew for ${name.toLowerCase()}, ${hours} h`,
  "No cleaner": (name, hours) => `No cleaning unit for ${name.toLowerCase()}, ${hours} h`,
  Repair: (name, hours) => `${name} under repair ${hours} h`,
  Service: (name, hours) => `${name} in service ${hours} h`,
  "No technician": (name, hours) => `${name} waited ${hours} h for a technician`,
  "No power": (name, hours) => `No power for ${name.toLowerCase()}, ${hours} h`,
};

/** With a site: the last truck that could still bring an order in time, or null. */
const lastChance = (sale, { config, des }) =>
  des.pickups.findLast(({ leave }) => arrivalAfter(leave, config.site.delivery) < (sale.d + 1) * DAY) ?? null;

/** The customer who got most of the packs instead, because its turn is earlier though its order is due later. */
function servedFirst(sale, truck, { config, des, rules, sales }) {
  const { rank } = rules.findLast(({ t }) => t <= truck.leave).config.site;
  if (!config.customers || !rank) {
    return null;
  }
  const buyer = new Map(sales.map((other) => [other.id, other]));
  const got = config.customers.map(() => 0);
  for (const { kind, t, items } of des.trucks) {
    for (const { m, q, sale: id } of kind === "Outbound" && t <= truck.leave ? items : []) {
      const { c = 0, d } = buyer.get(id) ?? sale;
      if (m === sale.m && d >= sale.d && rank[c] < rank[sale.c ?? 0]) {
        got[c] += q;
      }
    }
  }
  const most = got.indexOf(Math.max(...got));
  return sum(got, (q) => q) >= sale.late / 2 ? "The packs went to " + CUSTOMER_NAMES[most] + " first" : null;
}

/** What that truck did wrong, if most of the late packs were on the site when it left; else null. */
function leftBehind(sale, truck, run) {
  const { des, sales } = run;
  const { dock, lifts } = des.siteAt(truck.leave);
  const here =
    des.stockAt(sale.m, truck.leave) +
    sum([...dock, ...lifts.filter((move) => move?.to === "Dock")], ({ m, q }) => (m === sale.m ? q : 0));
  const taken = sum(des.trucks, ({ kind, t, items }) =>
    kind === "Outbound" && t <= truck.leave ? sum(items, ({ m, q }) => (m === sale.m ? q : 0)) : 0,
  );
  const upTo = sales.slice(0, sales.indexOf(sale) + 1).filter(({ m }) => m === sale.m);
  const open = sum(upTo, ({ q }) => q) - taken; // orders due first are served first
  if (open - here > sale.late / 2) {
    return null;
  }
  const did =
    truck.state === "Missed"
      ? "did not come"
      : truck.load.length >= run.config.site.pickup.room
        ? "was full"
        : "left before it was loaded";
  return `${truckName(truck)} ${did}`;
}

/**
 * What took the most time on the last line of `order`, from its release to the departure of the truck. With
 * a site first the truck itself, if the packs were ready for it.
 */
export function lateReason(sale, order, run) {
  const truck = run.config.site ? lastChance(sale, run) : null;
  const left = truck && (servedFirst(sale, truck, run) ?? leftBehind(sale, truck, run));
  if (left) {
    return left;
  }
  if (!order) {
    return "No order covers it";
  }
  if (order.placed == null) {
    return order.ops ? "Its order is not released" : "Its purchase is not placed";
  }
  if (!order.ops) {
    return "The delivery arrives on " + dayCode(order.arrival);
  }
  const { line } = order.ops.at(-1);
  const from = Math.max(0, order.release ?? 0) * DAY;
  const to = truck?.leave ?? sale.d * DAY + 17 * 3600;
  const lost = run.des.periods[line].filter(
    (period) => LOST[period.state] && period.b > from && period.a < to,
  );
  const hours = (list) => sum(list, ({ a, b }) => Math.min(b, to) - Math.max(a, from)) / 3600;
  const largest = (key, list) =>
    [...new Set(list.map((period) => period[key]))]
      .map((value) => list.filter((period) => period[key] === value))
      .sort((a, b) => hours(b) - hours(a))[0] ?? [];
  const main = largest("state", lost);
  if (hours(main) < 2) {
    return LINE_NAMES[line] + " was busy with other orders";
  }
  const { m } = largest("m", main)[0];
  return LOST[main[0].state](LINE_NAMES[line], oneDecimal(hours(main)), m, run.config.site);
}
