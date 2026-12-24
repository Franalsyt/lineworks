// Ways over the floor: lines and curves that forklifts, trucks and people follow, and their timing.
export const mix = (a, b, share) => a + (b - a) * share;
export const clamp = (value) => Math.max(0, Math.min(1, value));
export const ease = (share) => share * share * (3 - 2 * share);

/** Headings: a turn around the y axis, 0 along x. */
export const [EAST, NORTH, WEST, SOUTH] = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

/** How many entries of a list sorted by time have happened. */
export function count(list, time, key) {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (list[mid][key] <= time) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

/** One piece of a way. `at` gives the place for a share of its length. */
function pieceOf(from, to) {
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  if (to.sway) {
    // To a lane beside this one: the heading leaves the lane and comes back to it.
    const isAlongX = Math.abs(Math.cos(from.turn)) > 0.7;
    const swing = (share) => 6 * share * (1 - share);
    return {
      length: Math.hypot(dx, dz),
      at: (share) => ({
        x: from.x + dx * (isAlongX ? share : ease(share)),
        z: from.z + dz * (isAlongX ? ease(share) : share),
        turn: from.turn + Math.atan(isAlongX ? (-swing(share) * dz) / dx : (swing(share) * dx) / dz),
      }),
    };
  }
  if (to.turn === from.turn) {
    return {
      length: Math.hypot(dx, dz),
      at: (share) => ({ x: from.x + dx * share, z: from.z + dz * share, turn: from.turn }),
    };
  }
  // A quarter of an ellipse: it begins along the old heading and ends along the new one.
  const alongX = Math.abs(Math.cos(from.turn)) > 0.7;
  return {
    length: 1.11 * Math.hypot(dx, dz),
    at(share) {
      const [first, second] = [Math.sin((share * Math.PI) / 2), 1 - Math.cos((share * Math.PI) / 2)];
      return {
        x: from.x + dx * (alongX ? first : second),
        z: from.z + dz * (alongX ? second : first),
        turn: mix(from.turn, to.turn, share),
      };
    },
  };
}

/**
 * A way without a stop. Each node is { x?, z?, turn?, sway? }; what is left out stays. A node with
 * another heading is reached in a curve. `at` takes a share of the whole length.
 */
export function wayOf(start, nodes) {
  const pieces = [];
  let last = { x: start.x, z: start.z, turn: start.turn };
  let length = 0;
  for (const node of nodes) {
    const next = { ...last, sway: false, ...node };
    const piece = pieceOf(last, next);
    if (piece.length > 1e-9) {
      pieces.push({ ...piece, from: length });
      length += piece.length;
    }
    last = { x: next.x, z: next.z, turn: next.turn };
  }
  return {
    length,
    end: last,
    at(share) {
      const piece = pieces[Math.max(0, count(pieces, share * length, "from") - 1)];
      return piece && share < 1 ? piece.at(clamp((share * length - piece.from) / piece.length)) : { ...last };
    },
  };
}
