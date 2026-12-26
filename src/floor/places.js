// Where everything in the plant stands. Goods come in at the left and leave at the right, along the aisle at the
// back; the clean rooms are in the middle; people come from the corridor in front.

/** z of the line from the washer to the last pack, and of the aisle of the forklift. */
export const LINE = 0.85;
export const AISLE = -3.3;
export const FORKS = 1.42; // from the middle of the forklift to the middle of its load
export const REACH = 0.29; // so far the forklift leaves the aisle to set something down
/** z of what stands in the racks behind the aisle, and of what it fetches on the other side. */
export const RACK_Z = AISLE - REACH - FORKS;
export const FRONT_Z = AISLE + REACH + FORKS;

/** The floor of the building, and z of its back wall. */
export const FLOOR = { x0: -9.7, x1: 10.1, z0: -6.2, z1: 5.1 };
export const WALL = -6.05;
/** x of the doors in the back wall. With a dock, every truck uses the one on the right. */
export const [DOOR_IN, DOOR_OUT] = [-8.8, 8.92];
/** With a dock: z where its floor ends, at the gate, and x where the other forklifts rest. */
export const DOOR_SILL = -12.9;
export const PARKING = 12.2;

/** The racks: x of their bays, the width of one, and the height of a level. */
export const BAY = 1.6;
export const LEVEL = 1.3;
export const RACK = {
  arrived: -6.2, // bought goods in their test
  bought: [-4.6, -3, -1.4], // broth behind the tanks, vials behind the washer, cartons towards packing
  rejected: 0,
  waiting: 1.4, // packs in their test
  packs: [6.2, 4.6, 3], // the bay next to the door fills first
};
/** A pallet on the lowest level, and what lies on that pallet. */
export const RACK_FLOOR = 0.15;
export const ON_PALLET = RACK_FLOOR + 0.19;

/** The vial store between inspection and packing: x of its shelves, and where the trays begin. */
export const VIALS = [2.55, 4, 5.45];
export const TRAY = { y: 0.23, high: 0.513 };

/** Steel vessels: the two big ones, and the small one, which holds the vitamin where there is one. */
export const TANKS = [
  { x: -8.4, z: -1.15, radius: 0.8, high: 1.4 },
  { x: -6.4, z: -1.15, radius: 0.8, high: 1.4 },
];
export const SMALL_TANK = { x: -4.45, z: -0.85, radius: 0.56, high: 0.95 };
/** The window in a vessel that shows how much is in it: its lower end, its height, and z of its front. */
export const windowOf = ({ z, radius, high }) => ({
  y: 0.62 + 0.1 * high,
  high: 0.8 * high,
  z: z + radius + 0.06,
});
export const COLUMNS = [
  { x: -8.9, z: 0.75 },
  { x: -8.2, z: 0.75 },
];
export const [COLUMN_FOOT, COLUMN_TOP] = [0.32, 1.45];

/** The machines along the line, by the x of their middle. */
export const MACHINES = { washer: -2.15, tunnel: -1.02, filler: 0.5, capper: 2.2, booth: 3.4, packer: 5.35 };
/** The way of a vial: below the needles, and then on the belt up to the end of the inspection. */
export const [FILL_FROM, FILL_TO, VIALS_FROM, VIALS_TO] = [-0.28, 0.75, 0.98, 4.2];
export const VIAL_Y = 0.82;
/** Walls between the rooms: x of each, from the bulk to the packing. */
export const ROOMS = [-3.15, -0.95, 1.6, 4.75];
/** z of the back and the front wall of the rooms. */
export const [ROOM_BACK, ROOM_FRONT] = [-2.45, 2.9];
/** x of the door to the corridor, per line. */
export const DOORS = [-4.4, 0.05, 6.4, 9.4];
export const CORRIDOR = 3.45; // z of the way of the people

/** The order boards. */
export const BOARD_X = [-3.9, -1.95, 0, 1.95, 3.9];
export const BOARD_Z = 4.55;

const BESIDE = Math.PI / 2;
/**
 * The bays of the bought goods. A load is `wide` on a level beside others and `deep` on top of each other; the
 * second medicine has the upper level, and without it the first one has both.
 */
export const GOODS = {
  3: { x: RACK.bought[0], wide: 2, deep: 1, high: 0.945, y: RACK_FLOOR, level: 0, turn: BESIDE },
  9: { x: RACK.bought[0], wide: 2, deep: 1, high: 0.945, y: RACK_FLOOR, level: 1, turn: BESIDE },
  5: { x: RACK.bought[2], wide: 1, deep: 2, high: 0.49, y: RACK_FLOOR, level: 0, turn: 0 },
  10: { x: RACK.bought[2], wide: 1, deep: 2, high: 0.49, y: RACK_FLOOR, level: 1, turn: 0 },
  4: { x: RACK.bought[1], wide: 1, deep: 4, high: 0.255, y: ON_PALLET, level: 0, turn: 0 },
};
/** The most loads the bays show of a bought material; `mixed` with both medicines. */
export const mostLoads = (m, mixed) => GOODS[m].wide * GOODS[m].deep * (m === 4 || !mixed ? 2 : 1);
/** Where the k-th load of a bought material stands. */
export function goodsSpot(m, k) {
  const { x, wide, deep, high, y, level } = GOODS[m];
  const each = wide * deep;
  const on = k % each;
  return {
    x: x + (wide - 1) * ((on % wide) - 0.5) * 0.72,
    y: y + LEVEL * (level + Math.floor(k / each)) + Math.floor(on / wide) * high,
    z: RACK_Z,
  };
}

/** Over each store, by material: where its pin goes and where an arc begins or ends. */
export const STORE_SPOTS = [
  [RACK.packs[1], 2.9, RACK_Z],
  [VIALS[0], 1.5, FRONT_Z],
  [-7.4, 2.7, TANKS[0].z],
  [RACK.bought[0], 1.5, RACK_Z + 0.7],
  [RACK.bought[1], 1.9, RACK_Z + 0.7],
  [RACK.bought[2], 1.5, RACK_Z + 0.7],
  [RACK.packs[1], 2.9, RACK_Z],
  [VIALS[2], 1.5, FRONT_Z],
  [SMALL_TANK.x, 2.1, SMALL_TANK.z],
  [RACK.bought[0], 2.9, RACK_Z],
  [RACK.bought[2], 2.9, RACK_Z],
];
/** Where the goods leave. */
export const CUSTOMER_SPOT = [DOOR_OUT, 1.2, WALL - 0.6];
