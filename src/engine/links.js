import { round6 } from "./util.js";

const EPS = 1e-6;
const RANK = ["Safety stock", "Sales order", "Reservation", "Order", "Forecast"];

/**
 * Pegging: says which demand each open supply is for.
 *
 * Within a material, the earliest supply covers the earliest need; stock on hand goes first and
 * safety stock is kept before anything else. Components follow the order they go into, up to
 * the customer demand at the top. This is the plan's intention: which lot is really consumed
 * is recorded by the movements.
 *
 * sequence: the materials, whatever uses a material before it
 * needs: { m, d, q, kind, id } or, for components, { m, d, q, kind: "Order", parent, done, per }
 *   where `done` is the component quantity already issued and `per` the quantity per parent unit
 * supplies: { m, d, q, order, done } where `done` is the quantity already received; order is
 *   null for stock on hand
 * Needs and supplies with a `seg` only meet those with the same one.
 * Returns a Map from order to { covers, feeds, spare }, in the order's own unit. `covers` always
 * adds up to the open quantity; `spare` is the part no demand asks for.
 */
export function linkSupply(sequence, needs, supplies, spareKind) {
  const links = new Map();
  // A material made to order has a segment for each customer order: what is made for one covers no other.
  const segments = sequence.flatMap((material) =>
    [...new Set([...needs, ...supplies].filter(({ m }) => m === material).map(({ seg }) => seg))].map(
      (seg) => [material, seg],
    ),
  );
  for (const [material, segment] of segments) {
    const open = needs
      .map((need, seq) => ({ ...need, seq, used: 0 }))
      .filter((need) => need.m === material && need.seg === segment && need.q > EPS)
      .sort(
        (a, b) =>
          (b.kind === RANK[0]) - (a.kind === RANK[0]) ||
          a.d - b.d ||
          RANK.indexOf(a.kind) - RANK.indexOf(b.kind) ||
          a.seq - b.seq,
      );
    const sources = supplies
      .filter((supply) => supply.m === material && supply.seg === segment && supply.q > EPS)
      .sort((a, b) => !!a.order - !!b.order || a.d - b.d || (a.order?.id ?? 0) - (b.order?.id ?? 0));
    let k = 0;
    for (const { order, q, done } of sources) {
      const covers = [];
      const feeds = [];
      let left = q;
      while (left > EPS && k < open.length) {
        const need = open[k];
        const part = Math.min(left, need.q - need.used);
        if (need.parent) {
          add(feeds, { kind: "Order", id: need.id, d: need.d, q: part });
          for (const piece of slice(links.get(need.parent), need.done + need.used, part, need.per)) {
            add(covers, piece);
          }
        } else {
          add(covers, { kind: need.kind, id: need.id ?? null, d: need.d, q: part });
        }
        need.used += part;
        left -= part;
        if (need.q - need.used <= EPS) {
          k++;
        }
      }
      if (left > EPS) {
        add(covers, { kind: spareKind(material), id: null, d: null, q: left });
      }
      if (order) {
        links.set(order, { done, covers: tidy(covers), feeds: tidy(feeds), spare: round6(left) });
      }
    }
  }
  return links;
}

/** The parent's demand behind `qty` component units starting at `from`, in component units. */
function slice(parent, from, qty, per) {
  const pieces = [];
  if (!parent) {
    return pieces;
  }
  let start = parent.done * per;
  for (const cover of parent.covers) {
    const end = start + cover.q * per;
    const part = Math.min(end, from + qty) - Math.max(start, from);
    if (part > EPS) {
      pieces.push({ ...cover, q: part });
    }
    start = end;
  }
  return pieces;
}

function add(list, piece) {
  const same = list.find(
    (entry) => entry.kind === piece.kind && entry.id === piece.id && entry.d === piece.d,
  );
  if (same) {
    same.q += piece.q;
  } else {
    list.push(piece);
  }
}

const tidy = (list) =>
  list.map((piece) => ({ ...piece, q: round6(piece.q) })).filter((piece) => piece.q > EPS);
