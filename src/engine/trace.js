import { MATERIALS } from "./catalog.js";
import { round6 } from "./util.js";

const EPS = 1e-6;

/** Remembers pieces of lots as [lot, from, to], to ask whether an input took any of them. */
function pieceSet() {
  const byLot = new Map();
  return {
    add(lot, from, to) {
      if (!byLot.has(lot)) {
        byLot.set(lot, []);
      }
      byLot.get(lot).push([from, to]);
    },
    /** How much of an input { lot, index, q } comes from the pieces. */
    share({ lot, index, q }) {
      let qty = 0;
      for (const [from, to] of byLot.get(lot) ?? []) {
        qty += Math.max(0, Math.min(to, index + q) - Math.max(from, index));
      }
      return qty;
    },
  };
}

/** The customer order that packs came back from. The same packs can have been sold twice. */
function lastBuyer(trucks, { m, lot, index, t }) {
  const holds = (item) =>
    item.m === m && item.src.some((piece) => piece.lot === lot && Math.abs(piece.index - index) < EPS);
  const truck = trucks.findLast(
    (other) => other.kind === "Outbound" && other.t < t && other.items.some(holds),
  );
  return truck.items.find(holds).sale;
}

/**
 * Where a batch of blend went, up to `time`: the bottles filled from it, the packs that hold one
 * of those bottles, and the customer orders those packs were shipped for.
 *
 * run: a result of runFactory. id: the batch, as the id of its order.
 * Returns { filled, rejected, bottles, packs, sales, inStock }:
 *   bottles, packs: [{ no, q }], per order, how many units hold something of the batch
 *   sales: [{ id, m, d, q, t }], per customer order, packs shipped and the first shipment. With a site also
 *     road, those of them that have not arrived, and arrive, when the last truck is at the customer
 *   inStock: packs with this blend that have not left yet
 *   returned: with a site, packs that customers sent back and that are in the rack again. They count
 *     as stock, not as sold, until they leave once more.
 */
export function traceBatch(run, id, time = Infinity) {
  const { units, trucks } = run.des;
  const batch = run.orders[id - 1];
  const follow = (material, pieces) => {
    const found = pieceSet();
    const perOrder = new Map();
    let rejected = 0;
    for (const unit of units[material]) {
      if (unit.done > time || !unit.inputs.some((input) => pieces(input))) {
        continue;
      }
      if (unit.rejected) {
        rejected += unit.q;
        continue;
      }
      found.add(unit.j.id, unit.index, unit.index + unit.q);
      perOrder.set(unit.j.no, round6((perOrder.get(unit.j.no) ?? 0) + unit.q));
    }
    return { found, rejected, list: [...perOrder].map(([no, q]) => ({ no, q })) };
  };
  const { flavour } = MATERIALS[batch.m];
  const made = (level) =>
    run.des.units.findIndex((_, m) => MATERIALS[m].level === level && MATERIALS[m].flavour === flavour);
  const [bottle, pack] = [made(1), made(0)];
  const bottles = follow(bottle, (input) => input.m === batch.m && input.lot === id);
  const packs = follow(pack, (input) => input.m === bottle && bottles.found.share(input) > EPS);
  const sales = new Map();
  for (const truck of trucks) {
    if (truck.kind !== "Outbound" || truck.t > time) {
      continue;
    }
    for (const item of truck.items) {
      const qty = item.m === pack ? item.src.reduce((sum, input) => sum + packs.found.share(input), 0) : 0;
      if (qty > EPS) {
        const known = sales.get(item.sale) ?? { id: item.sale, m: pack, d: item.d, q: 0, t: truck.t };
        known.q = round6(known.q + qty);
        if (truck.arrive != null) {
          known.arrive = truck.arrive;
          known.road = round6((known.road ?? 0) + (truck.arrive > time ? qty : 0));
        }
        sales.set(item.sale, known);
      }
    }
  }
  let returned = 0;
  for (const back of run.des.events) {
    if (back.why === "Returned" && back.m === pack && back.t <= time) {
      const qty = packs.found.share(back);
      if (qty > EPS) {
        const sale = sales.get(lastBuyer(trucks, back));
        sale.q = round6(sale.q - qty);
        returned = round6(returned + qty);
      }
    }
  }
  const total = (list) => round6(list.reduce((sum, { q }) => sum + q, 0));
  return {
    filled: total(bottles.list),
    rejected: bottles.rejected,
    bottles: bottles.list,
    packs: packs.list,
    sales: [...sales.values()].filter(({ q }) => q > EPS),
    inStock: round6(total(packs.list) - total([...sales.values()])),
    ...(run.des.moves && { returned }),
  };
}
