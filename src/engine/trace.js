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
 * Where a batch went, up to `time`, followed piece by piece: the vials that hold something of it, the packs
 * with one of those vials, and the customer orders those packs were shipped for.
 *
 * run: a result of runFactory. id: the batch, as the id of the order that made or brought it, or 0 for the
 * opening stock of material m.
 * Returns { filled, rejected, vials, packs, sales, inStock }:
 *   vials, packs: [{ no, q }], per order, how many units hold something of the batch
 *   sales: [{ id, m, d, q, t }], per customer order, packs shipped and the first shipment. With a site also
 *     road, those of them that have not arrived, and arrive, when the last truck is at the customer
 *   inStock: packs with something of the batch that have not left yet
 *   returned: with a site, packs that customers sent back and that are in the rack again. They count
 *     as stock, not as sold, until they leave once more.
 */
export function traceBatch(run, id, time = Infinity, m = run.orders[id - 1].m) {
  const { units, trucks } = run.des;
  const found = units.map(() => null); // per material the pieces that hold something of the batch
  found[m] = pieceSet();
  found[m].add(id, 0, Infinity);
  const holds = (input) => found[input.m]?.share(input) > EPS;
  const made = [[], [], []]; // per level of the recipe: [{ no, q }]
  let rejected = 0;
  const follow = (material) => {
    const perOrder = new Map();
    const pieces = pieceSet();
    for (const unit of units[material]) {
      if (unit.done > time || !(material === m ? unit.j.id === id : unit.inputs.some(holds))) {
        continue;
      }
      if (unit.rejected) {
        rejected += unit.q;
        continue;
      }
      pieces.add(unit.j.id, unit.index, unit.index + unit.q);
      perOrder.set(unit.j.no, round6((perOrder.get(unit.j.no) ?? 0) + unit.q));
    }
    found[material] = pieces;
    return [...perOrder].map(([no, q]) => ({ no, q }));
  };
  for (let level = Math.min(2, MATERIALS[m].level); level >= 0; level--) {
    units.forEach((_, material) => {
      if (MATERIALS[material].level === level && (id || material !== m)) {
        made[level].push(...follow(material));
      }
    });
  }
  const [packs, vials] = made;
  if (!id && MATERIALS[m].finished) {
    packs.push({ no: null, q: run.config.mats[m].stock });
  }
  const sales = new Map();
  for (const truck of trucks) {
    if (truck.kind !== "Outbound" || truck.t > time) {
      continue;
    }
    for (const item of truck.items) {
      const pieces = found[item.m];
      const qty = pieces ? item.src.reduce((sum, input) => sum + pieces.share(input), 0) : 0;
      if (qty > EPS) {
        const known = sales.get(item.sale) ?? { id: item.sale, m: item.m, d: item.d, q: 0, t: truck.t };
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
    if (back.why === "Returned" && found[back.m] && back.t <= time) {
      const qty = found[back.m].share(back);
      if (qty > EPS) {
        const sale = sales.get(lastBuyer(trucks, back));
        sale.q = round6(sale.q - qty);
        returned = round6(returned + qty);
      }
    }
  }
  const total = (list) => round6(list.reduce((sum, { q }) => sum + q, 0));
  return {
    filled: total(vials),
    rejected,
    vials,
    packs,
    sales: [...sales.values()].filter(({ q }) => q > EPS),
    inStock: round6(total(packs) - total([...sales.values()])),
    ...(run.des.moves && { returned }),
  };
}
