// A way through the plant, drawn over it as arcs of dots: the plan of an order, what the player suspects, or how a
// gap travelled. See src/enquete. The places are the same for every way.

/** Over each store, where its pin goes and where an arc begins or ends. */
export const STORE_SPOTS = [
  [-0.8, 2.75, -3.6],
  [1.8, 1.4, -0.73],
  [-5.25, 3.3, -0.95],
  [-6.6, 1.2, -3.67],
  [-1.6, 1.2, -1.3],
  [-7.09, 1.3, 2.4],
  [1.8, 2.75, -3.6],
  [4.2, 1.4, -0.73],
  [-6.34, 2.6, 0.88],
  [-4.2, 1.2, -3.67],
  [-7.09, 1.3, 2.4],
];
/** Where the goods leave: the road. */
export const CUSTOMER_SPOT = [9.6, 0.5, -1.75];

const STEP = 0.36;

/** Arcs from each spot to the next: [{ x, y, z, turn }]. The last of each has a `turn`: it is the tip. */
export function arcs(spots) {
  return spots.slice(1).flatMap((to, k) => {
    const from = spots[k];
    if (to === from) {
      return []; // it begins where it is felt
    }
    const far = Math.hypot(to[0] - from[0], to[2] - from[2]);
    const rise = 0.5 + far * 0.14;
    const at = (t) => {
      const [x, y, z] = from.map((value, axis) => value + (to[axis] - value) * t);
      return [x, y + 4 * rise * t * (1 - t), z];
    };
    const count = Math.max(4, Math.min(20, Math.round((far + rise) / STEP)));
    return Array.from({ length: count }, (_, n) => {
      const t = (n + 1) / (count + 1);
      const [x, y, z] = at(t);
      if (n < count - 1) {
        return { x, y, z, turn: null };
      }
      const [dx, dy, dz] = at(t + 0.02).map((value, axis) => value - [x, y, z][axis]);
      return { x, y, z, turn: [Math.atan2(dx, dz), Math.acos(dy / Math.hypot(dx, dy, dz)), 0] };
    });
  });
}
