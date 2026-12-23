import { dayCode, minus, round6 } from "./util.js";

const EPS = 1e-6;
const HOUR = 3600;
const DAY = 24 * HOUR;

/**
 * The site around the lines. Trucks with deliveries wait in the yard, one at a time stands at the
 * door, and forklifts bring its pallets to the store. This file owns the vehicles, the moves and the
 * record of what waited; simulate.js owns stock, orders and machines.
 *
 * A move starts only when a forklift, the door and the place in the store are all free, and it takes
 * all three at once (the place through `incoming`). So nothing waits while it holds something that
 * another move needs, and a line cannot fill the place a forklift is driving to.
 *
 * env: settings() the site in force · now() · trucks, the list of all visits · limits, freeSpace(m) ·
 *   incoming, per material what is on its way to the store · openDay(day) ·
 *   postReceipt(entry, q, done) puts a delivered quantity into stock
 */
export function createSite({ settings, now, trucks, limits, freeSpace, incoming, openDay, postReceipt }) {
  const vehicles = []; // on the site now, in order of arrival: { no, kind, come, door, entries }
  const active = []; // moves under way: { move, vehicle, entry }
  const moves = []; // every move ever started, in plain values
  const waits = []; // what could not go on, from when to when, and why
  const waiting = new Map(); // the entries of `waits` that still last, by what waits
  const dayOf = (t) => Math.floor(t / DAY);

  /** Trucks also unload on a weekend on which a line works. */
  function isOpen() {
    const [from, to] = settings().hours;
    const hour = (now() % DAY) / HOUR;
    return hour >= from - EPS && hour < to - EPS && openDay(dayOf(now()));
  }

  /** A delivery truck arrives. It stays in the yard until its goods are in the store. */
  function receive(entries, items) {
    let vehicle = vehicles.find(({ come }) => come === now());
    if (!vehicle) {
      const no = "IN-" + dayCode(dayOf(now()));
      const truck = { kind: "Inbound", no, items: [], t: now(), in: now(), out: Infinity };
      vehicle = { no, kind: "Inbound", come: now(), door: false, entries: [], truck };
      vehicles.push(vehicle);
      trucks.push(truck);
    }
    vehicle.entries.push(...entries);
    vehicle.truck.items.push(...items);
  }

  /**
   * What one move brings. Bottles and blend have no pallets, but the player can buy them; a quarter
   * of their store at a time. Whatever just fits would be one bottle per trip once the store is full.
   */
  const loadOf = (m) => settings().pallet[m] || Math.ceil(limits[m] / 4);
  /** What a forklift can take off a vehicle now: a pallet, or the rest, that has its place. */
  function nextPiece({ entries }) {
    for (const entry of entries) {
      const q = Math.min(entry.q, loadOf(entry.m));
      if (q > EPS && q <= freeSpace(entry.m)) {
        return { entry, q };
      }
    }
    return null;
  }

  const isMoving = (vehicle) => active.some((job) => job.vehicle === vehicle);

  /** The first vehicle that can unload gets the door. One that is stuck there makes way for it. */
  function giveDoor() {
    const there = vehicles.find(({ door }) => door);
    if (there && (isMoving(there) || nextPiece(there))) {
      return;
    }
    const next = vehicles.find(nextPiece);
    if (next) {
      if (there) {
        there.door = false;
      }
      next.door = true;
    }
  }

  function begin({ vehicle, entry, ...move }) {
    const taken = active.map((job) => job.move.lift);
    let lift = 0;
    while (taken.includes(lift)) {
      lift++;
    }
    const end = now() + settings().minutes * 60;
    const full = { no: moves.length + 1, lift, a: now(), b: end, ...move };
    moves.push(full);
    active.push({ move: full, vehicle, entry });
  }

  /** Starts the next move, if there is one to do. */
  function startMove() {
    const vehicle = vehicles.find(({ door }) => door);
    const piece = vehicle && nextPiece(vehicle);
    if (!piece) {
      return false;
    }
    const { entry, q } = piece;
    entry.q = minus(entry.q, q);
    incoming[entry.m] = round6(incoming[entry.m] + q);
    begin({ vehicle, entry, m: entry.m, q, from: vehicle.no, to: "Store", order: entry.lot });
    return true;
  }

  function finishMoves() {
    for (const job of active.filter(({ move }) => move.b <= now() + EPS)) {
      const { move, entry } = job;
      active.splice(active.indexOf(job), 1);
      incoming[move.m] = minus(incoming[move.m], move.q);
      const done = entry.q <= EPS && !active.some((other) => other.entry === entry);
      postReceipt(entry, move.q, done);
    }
  }

  function sendEmptyAway() {
    for (const vehicle of [...vehicles]) {
      if (!isMoving(vehicle) && vehicle.entries.every(({ q }) => q <= EPS)) {
        vehicles.splice(vehicles.indexOf(vehicle), 1);
        vehicle.truck.out = now();
        note(vehicle.no);
      }
    }
  }

  /** Records why something waits, only when that changes. Without a reason the wait is over. */
  function note(what, why, { m, q } = {}) {
    const last = waiting.get(what);
    if (last?.why === why) {
      return;
    }
    if (last) {
      last.b = now();
      waiting.delete(what);
      if (last.a === last.b) {
        waits.splice(waits.indexOf(last), 1); // solved by something else at the same time
      }
    }
    if (why) {
      const entry = { a: now(), b: null, what, m, q, why };
      waits.push(entry);
      waiting.set(what, entry);
    }
  }

  function noteVehicles() {
    for (const vehicle of vehicles) {
      const rest = vehicle.entries.find(({ q }) => q > EPS);
      const stuck = rest && !nextPiece(vehicle) ? "No free place in the store" : undefined;
      note(vehicle.no, stuck ?? (vehicle.door ? undefined : "No free door"), rest);
    }
  }

  /** Does everything that is due, then starts all it can. */
  function step() {
    if (active.length) {
      finishMoves();
    }
    sendEmptyAway();
    if (!isOpen()) {
      return;
    }
    giveDoor();
    while (active.length < settings().forklifts && startMove()) {
      giveDoor();
    }
    noteVehicles();
  }

  /** The times at which step() may have something to do. */
  function next(consider) {
    active.forEach(({ move }) => consider(move.b));
    consider(dayOf(now()) * DAY + settings().hours[0] * HOUR);
  }

  /** What decides how the site goes on, in plain values. `moves` and `waits` hold the past. */
  const state = () => ({
    vehicles: vehicles.map(({ truck, entries, ...vehicle }) => ({
      ...vehicle,
      entries: entries.map(({ r, ...entry }) => entry),
    })),
    active: active.map(({ move }) => move),
    incoming,
  });

  return { receive, step, next, state, moves, waits };
}
