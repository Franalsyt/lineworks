// Where a number comes from: the figure, what calculates it, and the settings at the top that you control.
import { MATERIALS } from "../engine/catalog.js";
import { formatNumber, sum } from "../engine/util.js";
import { money, percent, signedMoney } from "./format.js";

const bought = (run) =>
  run.plan.filter((order) => !order.ops && !order.invalid && order.kind !== "Quality release");
const jobs = (run) => run.plan.filter((order) => order.ops && !order.planning);
const packs = (n) => formatNumber(Math.round(n)) + " packs";
const orders = (n) => formatNumber(n) + (n === 1 ? " order" : " orders");
const entered = (config, type) => sum(config.orders, (line) => (line.type === type ? line.q : 0));

/**
 * id → { kind: "You set" | "Worked out" | "Result", name, value, from, text, go }. `value` and `from` take
 * { config, run }. `go` is the press that leads to where it is set or shown. `only` leaves it out of a plant
 * that does not have it.
 */
export const NODES = {
  sales: {
    kind: "You set",
    name: "Customer orders",
    value: ({ run }) => packs(run.kpi.total),
    text: "What customers ordered. Each sales order has a product, a quantity and a due date.",
    go: "tab:1",
  },
  forecast: {
    kind: "You set",
    name: "Forecast",
    value: ({ config }) => packs(entered(config, 1)),
    text: "What you expect to sell. A sales order uses up the forecast near its date.",
    go: "tab:1",
  },
  stock: {
    kind: "You set",
    name: "Opening stock",
    value: ({ config }) => formatNumber(config.mats.filter((mat) => mat.stock > 0).length) + " materials",
    text: "What is on the shelves on day 1. MRP takes it off what is needed.",
    go: "tab:0",
  },
  rules: {
    kind: "You set",
    name: "Planning settings",
    value: ({ config }) => formatNumber(config.mats.length) + " materials",
    text: "MRP type, lot size, safety stock, safety time and time fence of each material.",
    go: "tab:0",
  },
  recipes: {
    kind: "You set",
    name: "Recipes",
    value: ({ config }) =>
      formatNumber(config.mats.filter((mat) => mat.source !== "F" && mat.versions.length).length) +
      " made here",
    text: "The bill of material and the master recipe of each product made here, with two production versions.",
    go: "wikiShow:bom",
  },
  lines: {
    kind: "You set",
    name: "Line hours and rates",
    value: ({ config }) => formatNumber(config.shifts.length) + " lines",
    text: "The capacity of each resource. MRP ignores it; the plant does not.",
    go: "tab:2",
  },
  suppliers: {
    kind: "You set",
    name: "Suppliers",
    value: () => "price, lead time",
    text: "Who delivers each bought material, at what price and how fast.",
    go: "choose:4",
  },
  site: {
    kind: "You set",
    name: "Dock, trucks, prices",
    only: ({ config }) => config.site,
    value: ({ config }) =>
      formatNumber(config.site.forklifts) + (config.site.forklifts === 1 ? " forklift" : " forklifts"),
    text: "Forklifts, truck times, wages, power and the other rates of the site.",
    go: "tab:2",
  },
  customers: {
    kind: "You set",
    name: "Prices and turn",
    only: ({ config }) => config.customers,
    value: ({ config }) => formatNumber(config.customers.length) + " customers",
    text: "What each customer pays, the fee for a late pack, and who gets packs first.",
    go: "tab:2",
  },
  demand: {
    kind: "Worked out",
    name: "Demand to cover",
    from: () => ["sales", "forecast"],
    value: ({ config, run }) =>
      packs(sum(config.mats, (_, m) => (MATERIALS[m].finished ? sum(run.gross[m], (q) => q) : 0))),
    text: "Sales orders, plus the forecast that no sales order has used up.",
    go: "view:2",
  },
  mrp: {
    kind: "Worked out",
    name: "MRP run",
    from: () => ["demand", "stock", "rules", "recipes"],
    value: ({ run }) => orders(run.plan.length),
    text: "Demand less stock, level by level down the bill of material, gives the proposals.",
    go: "wikiShow:mrp",
  },
  purchases: {
    kind: "Worked out",
    name: "Purchase orders",
    from: () => ["mrp", "suppliers"],
    value: ({ run }) => orders(bought(run).length),
    text: "What MRP proposes to buy, from the supplier and at the lead time you chose.",
    go: "ledger:4",
  },
  jobs: {
    kind: "Worked out",
    name: "Process orders",
    from: () => ["mrp", "lines"],
    value: ({ run }) => orders(jobs(run).length),
    text: "What MRP proposes to make, put on the lines by their dates.",
    go: "view:1",
  },
  receipts: {
    kind: "Worked out",
    name: "Goods receipts",
    from: () => ["purchases"],
    value: ({ run }) => orders(bought(run).filter((order) => order.finish != null).length),
    text: "Purchases that have arrived and are booked into stock.",
    go: "view:2",
  },
  made: {
    kind: "Result",
    name: "Packs made",
    from: () => ["jobs", "receipts", "lines"],
    value: ({ run }) => packs(run.kpi.packed),
    expr: "What the lines finished in 28 days.",
    text: "A line makes a pack only with a released process order, parts in stock and open hours.",
    go: "view:0",
  },
  delivered: {
    kind: "Worked out",
    name: "Packs on time",
    from: ({ config }) => ["made", "stock", "sales", ...(config.site ? ["site"] : [])],
    value: ({ run }) => packs(run.kpi.total - run.kpi.late),
    text: "Ordered packs that left by the due date, or with a dock, arrived by it.",
    go: "view:1",
  },
  service: {
    kind: "Result",
    name: "On-time delivery",
    from: () => ["delivered", "sales"],
    value: ({ run }) => percent(run.kpi.service),
    expr: "packs on time ÷ packs ordered",
    text: "The share of ordered packs that came when the customer asked.",
    go: "view:3",
  },
  spend: {
    kind: "Result",
    name: "Purchase spend",
    from: () => ["purchases"],
    value: ({ run }) => money(run.kpi.cost),
    expr: "quantity bought × price, over all purchases",
    text: "What was bought, at the price of the supplier. It is not the same as what was used.",
    go: "view:3",
  },
  cost: {
    kind: "Result",
    name: "Total cost",
    only: ({ config }) => config.site,
    from: () => ["made", "receipts", "lines", "site", "delivered"],
    value: ({ run }) => money(run.kpi.siteCost),
    expr: "materials used + people + energy + site + fees for late packs",
    text: "Everything the 28 days cost.",
    go: "view:1",
  },
  margin: {
    kind: "Result",
    name: "Margin",
    only: ({ config }) => config.customers,
    from: () => ["cost", "delivered", "customers"],
    value: ({ run }) => signedMoney(run.kpi.margin),
    expr: "sales of packs that arrived − total cost",
    text: "What is left of the sales.",
    go: "view:1",
  },
};

const FIGURES = ["service", "made", "spend", "cost", "margin"];

/** The figures of this plant. */
export const figures = (plant) => FIGURES.filter((id) => !NODES[id].only || NODES[id].only(plant));

const inputs = (id, plant) =>
  (NODES[id].from?.(plant) ?? []).filter((from) => !NODES[from].only || NODES[from].only(plant));

export const WIDTH = 140;
const HEIGHT = 52;
const ACROSS = 12;
const DOWN = 30;
const LANE = 8; // the room a long pipe keeps for itself where it passes a row of cards

/** What a card is made of, and what it goes into: { up, down } directly, and `path`: all of both. */
export function links(plant, shown, id) {
  const up = inputs(id, plant);
  const down = shown.filter((other) => inputs(other, plant).includes(id));
  const behind = (one) => [one, ...inputs(one, plant).flatMap(behind)];
  const ahead = (one) => [one, ...shown.filter((other) => inputs(other, plant).includes(one)).flatMap(ahead)];
  return { up, down, path: new Set([...behind(id), ...ahead(id)]) };
}

/**
 * The graph of one figure: the `steps` cards nearest to it, and those behind the cards in `open`. The settings
 * stand at the top, the figure at the bottom. Returns { cards, pipes, width, height, total }.
 */
export function layout(plant, figure, steps, open = []) {
  const near = [figure];
  for (let k = 0; k < near.length; k++) {
    for (const from of inputs(near[k], plant)) {
      if (!near.includes(from)) {
        near.push(from);
      }
    }
  }
  const shown = new Set(near.slice(0, steps));
  for (const id of open) {
    if (shown.has(id)) {
      inputs(id, plant).forEach((from) => shown.add(from));
    }
  }
  const feeds = (id) => [...shown].filter((other) => inputs(other, plant).includes(id));
  const depth = new Map();
  const deep = (id) => {
    if (!depth.has(id)) {
      depth.set(id, Math.max(-1, ...feeds(id).map(deep)) + 1);
    }
    return depth.get(id);
  };
  const most = Math.max(...[...shown].map(deep));
  const level = (id) => most - deep(id);
  const rows = Array.from({ length: most + 1 }, (_, k) => [...shown].filter((id) => level(id) === k));
  // A pipe that another way already covers is left out. The others get a lane in every row that they pass.
  const behind = (id) => inputs(id, plant).flatMap((from) => [from, ...behind(from)]);
  const above = new Map();
  const below = new Map();
  const add = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);
  const wires = [...shown].flatMap((to) => {
    const all = inputs(to, plant).filter((id) => shown.has(id));
    const from = all.filter((id) => !all.some((other) => other !== id && behind(other).includes(id)));
    return from.map((id) => {
      const stops = [id];
      for (let k = level(id) + 1; k < level(to); k++) {
        const lane = id + ">" + to + "@" + k;
        rows[k].push(lane);
        stops.push(lane);
      }
      stops.push(to);
      stops.slice(1).forEach((stop, k) => {
        add(below, stops[k], stop);
        add(above, stop, stops[k]);
      });
      return { from: id, to, stops, inlet: from.indexOf(id) - (from.length - 1) / 2 };
    });
  });
  const size = (id) => (shown.has(id) ? WIDTH : LANE);
  const span = (row) => sum(row, size) + (row.length - 1) * ACROSS;
  const centre = new Map(); // across, from the middle of the graph
  const spread = () =>
    rows.forEach((row) => {
      let left = -span(row) / 2;
      for (const id of row) {
        centre.set(id, left + size(id) / 2);
        left += size(id) + ACROSS;
      }
    });
  const toward = (id, others) =>
    others ? sum(others, (other) => centre.get(other)) / others.length : centre.get(id);
  spread();
  for (let pass = 0; pass < 6; pass++) {
    for (const row of rows.slice(1)) {
      row.sort((a, b) => toward(a, above.get(a)) - toward(b, above.get(b)));
      spread();
    }
    for (const row of rows.slice(0, -1).reverse()) {
      row.sort((a, b) => toward(a, below.get(a)) - toward(b, below.get(b)));
      spread();
    }
  }
  const width = Math.max(...rows.map(span)) + 16;
  const top = (k) => 24 + k * (HEIGHT + DOWN);
  const cards = [...shown].map((id) => ({
    id,
    x: width / 2 + centre.get(id) - WIDTH / 2,
    y: top(level(id)),
    level: level(id),
    hidden: inputs(id, plant).filter((from) => !shown.has(from)).length,
  }));
  const curve = (x1, y1, x2, y2) => `C${x1} ${y1 + DOWN / 2} ${x2} ${y2 - DOWN / 2} ${x2} ${y2}`;
  const pipes = wires.map(({ from, to, stops, inlet }) => {
    let [x, y] = [width / 2 + centre.get(from), top(level(from)) + HEIGHT];
    let d = `M${x} ${y}`;
    for (const lane of stops.slice(1, -1)) {
      const across = width / 2 + centre.get(lane);
      const down = Number(lane.split("@")[1]);
      d += curve(x, y, across, top(down)) + `L${across} ${top(down) + HEIGHT}`;
      [x, y] = [across, top(down) + HEIGHT];
    }
    d += curve(x, y, width / 2 + centre.get(to) + inlet * 12, top(level(to)));
    return { from, to, d, level: level(from) };
  });
  return { cards, pipes, width, height: top(most) + HEIGHT + 12, total: near.length };
}
