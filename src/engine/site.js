import { dayCode, minus, round6, sum, times } from "./util.js";

const EPS = 1e-6;
const HOUR = 3600;
const DAY = 24 * HOUR;
const dayOf = (t) => Math.floor(t / DAY);
const isWeekday = (day) => day % 7 < 5;

/** Customer orders, sorted by due day, in the order in which they get packs. Without ranks it is that one. */
const byTurn = (due, rank) =>
  rank ? due.toSorted((a, b) => rank[a.c ?? 0] - rank[b.c ?? 0] || a.d - b.d) : due;

/**
 * The last due day a truck of day `d` takes: up to the day before the next truck, plus the days
 * by which customers accept goods early.
 */
export function lastDue(d, early) {
  let next = d + 1;
  while (!isWeekday(next)) {
    next++;
  }
  return next - 1 + early;
}

/**
 * When a truck that leaves at `leave` is at the customer. Customers accept goods only at certain hours;
 * a truck that comes later waits for the next morning.
 */
export function arrivalAfter(leave, { drive, window }) {
  const t = leave + drive * HOUR;
  const midnight = dayOf(t) * DAY;
  return t > midnight + window[1] * HOUR + EPS
    ? midnight + DAY + window[0] * HOUR
    : Math.max(t, midnight + window[0] * HOUR);
}

/**
 * The site around the lines. Customer trucks (pickups) come at fixed times and take pallets from the
 * dock. Trucks with deliveries or returned packs (vehicles) wait in the yard. One of them all stands
 * at the door, and forklifts move one pallet at a time: rack to dock, dock to truck, vehicle to store.
 * This file owns all of these, the goods on the road and the record of what waited; simulate.js owns
 * stock, orders and machines.
 *
 * A move starts only when a forklift, the door and the place at its end are all free, and it takes
 * all three at once (a place in a store through `incoming`). So nothing waits while it holds something
 * that another move needs, and a line cannot fill the place a forklift is driving to.
 *
 * env: settings() the site in force · now() · sales · trucks, the list of all visits · stock, limits,
 *   freeSpace(m) · rented, places on top of the limits · incoming, per material what is on its way to
 *   the store · openDay(day) · moveStock · postReceipt(entry, q, done) and postReturn(entry, no) put
 *   what a forklift brought into stock
 */
export function createSite(env) {
  const { settings, now, sales, trucks, stock, limits, freeSpace, rented, incoming } = env;
  const { openDay, moveStock, postReceipt, postReturn, ready, reserveFor } = env;
  const pickups = []; // planned visits of customer trucks, in order of time
  const vehicles = []; // with goods for the stores, in order of arrival: { no, kind, come, entries, truck }
  const dock = []; // pallets: { no, m, q, parts: [{ sale, q, src }] }, src says from which lots
  const active = []; // moves under way: { move, vehicle, entry, pallet }
  const road = []; // loads on their way to the customers: { at, load }
  const back = []; // pallets a customer sends back: { at, pallet }
  const totals = { pallets: 0, delivered: 0, onTime: 0, returned: 0 };
  let door = null; // the pickup or vehicle that stands there
  const doors = []; // who stood at the door, from when to when
  const moves = []; // every move ever started, in plain values
  const waits = []; // what could not go on, from when to when, and why
  const waiting = new Map(); // the entries of `waits` that still last, by what waits

  function addPickup(d, extra) {
    const { pickup } = settings();
    const come = d * DAY + (extra ? pickup.extra : pickup.come) * HOUR;
    pickups.push({
      no: "OUT-" + dayCode(d) + (extra ? "-2" : ""),
      d,
      extra,
      come,
      leave: come + pickup.stay * HOUR,
      state: "Due", // then Here and Gone, or Missed
      load: [],
      rest: [], // products of which it has already asked for a pallet that is not full
    });
    pickups.sort((a, b) => a.come - b.come);
  }
  times(28).forEach((_, d) => isWeekday(d) && addPickup(d, false));

  /** The player books a second truck. */
  function book(d) {
    const refuse = (why) => {
      throw Error("No second truck can come on " + dayCode(d) + ". " + why);
    };
    if (!isWeekday(d)) {
      refuse("Trucks drive Monday to Friday.");
    }
    if (d > 27) {
      refuse("The plan ends on D28.");
    }
    if (d <= dayOf(now())) {
      refuse("Book it at least one day before.");
    }
    if (pickups.some((pickup) => pickup.d === d && pickup.extra)) {
      refuse("A second truck is already booked.");
    }
    addPickup(d, true);
  }

  /** The site also works on a weekend on which a line works. */
  function isOpen() {
    const [from, to] = settings().hours;
    const hour = (now() % DAY) / HOUR;
    return hour >= from - EPS && hour < to - EPS && openDay(dayOf(now()));
  }
  /** When `hours` of work that began at `start` are done, counting only the time the site is open. */
  function workUntil(start, hours) {
    const [from, to] = settings().hours;
    let left = hours * HOUR;
    for (let day = dayOf(start); ; day++) {
      const begin = Math.max(start, day * DAY + from * HOUR);
      const open = openDay(day) ? day * DAY + to * HOUR - begin : 0;
      if (open > 0 && left <= open + EPS) {
        return begin + left;
      }
      left -= Math.max(0, open);
    }
  }

  // ---- Goods for the stores ----
  /** A truck with goods arrives. It stays in the yard until they are all in their stores. */
  function arrive(kind, entries, items) {
    const no = (kind === "Inbound" ? "IN-" : "RET-") + dayCode(dayOf(now()));
    let vehicle = vehicles.find((other) => other.no === no);
    if (!vehicle) {
      const truck = { kind, no, items: [], t: now(), in: now(), out: Infinity };
      vehicle = { no, kind, come: now(), entries: [], truck };
      vehicles.push(vehicle);
      trucks.push(truck);
    }
    vehicle.entries.push(...entries);
    vehicle.truck.items.push(...items);
  }
  /**
   * What one move brings. Vials and bulk have no pallets, but the player can buy them; a quarter
   * of their store at a time. Whatever just fits would be one vial per trip once the store is full.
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
  /** Returned packs on the site that are not in the rack yet. */
  const returning = (m) =>
    sum(vehicles, ({ kind, entries }) =>
      kind === "Returns" ? sum(entries, (entry) => (entry.m === m ? entry.q : 0)) : 0,
    ) + sum(active, ({ move, entry }) => (entry?.src && move.m === m ? move.q : 0));

  // ---- The door ----
  const isMoving = (vehicle) => active.some((job) => job.vehicle === vehicle);
  const customer = () => pickups.find(({ state }) => state === "Here");
  function setDoor(next) {
    if (door) {
      const last = doors.at(-1);
      last.b = now();
      if (last.a === last.b) {
        doors.pop(); // it made way at once
      }
    }
    door = next;
    if (next) {
      doors.push({ no: next.no, a: now(), b: null });
    }
  }
  /**
   * A customer truck gets the door first and keeps it until it leaves. Then the first vehicle that
   * can unload. One that is stuck there makes way, but never in the middle of a move.
   */
  function giveDoor() {
    if (door && (door.load || isMoving(door))) {
      return;
    }
    if (!customer() && door && nextPiece(door)) {
      return;
    }
    const next = customer() ?? vehicles.find(nextPiece);
    if (next) {
      setDoor(next);
    }
  }

  // ---- Packs for the customers ----
  /** From here on a truck also takes pallets that are not full: five moves before it leaves. */
  const lastCall = ({ leave }) => leave - 5 * settings().minutes * 60;
  /**
   * The customer orders in the order in which they get packs: due first. With customers their rank goes
   * before the day; equal ranks leave it as it is.
   */
  const inTurn = (last) =>
    byTurn(
      sales.filter(({ d }) => d <= last),
      settings().rank,
    );
  /** Up to `most` packs for the customer orders whose turn it is. */
  function collect(m, last, most, least = 0) {
    const parts = [];
    let left = most;
    for (const sale of inTurn(last)) {
      if (left <= EPS) {
        break;
      }
      const q = sale.m === m ? Math.min(sale.left, left, ready(sale, least)) : 0;
      if (q > EPS) {
        parts.push({ sale, q });
        left = minus(left, q);
      }
    }
    return { m, q: minus(most, left), parts };
  }
  /** The next pallet to bring to the dock, for the truck that comes next or is here. */
  function nextPallet() {
    const truck = pickups.find(({ state }) => state === "Due" || state === "Here");
    if (!truck) {
      return null;
    }
    const last = lastDue(truck.d, settings().delivery.early);
    const tried = [];
    for (const { m, left } of inTurn(last)) {
      if (left <= EPS || tried.includes(m)) {
        continue;
      }
      tried.push(m);
      const full = collect(m, last, settings().pallet[m], settings().pallet[m]);
      if (full.q > EPS && full.q <= stock[m]) {
        return full;
      }
      const hurry = truck.state === "Here" && now() >= lastCall(truck) - EPS;
      const rest = hurry && stock[m] > EPS && !truck.rest.includes(m) && collect(m, last, stock[m]);
      if (rest?.q > EPS) {
        return { ...rest, truck };
      }
    }
    return null;
  }
  const isDockFull = () =>
    dock.length + active.filter(({ move }) => move.to === "Dock").length >= settings().lanes;

  // ---- Moves ----
  function begin({ vehicle, entry, pallet, ...move }) {
    const taken = active.map((job) => job.move.lift);
    let lift = 0;
    while (taken.includes(lift)) {
      lift++;
    }
    const end = now() + settings().minutes * 60;
    const full = { no: moves.length + 1, lift, a: now(), b: end, ...move };
    moves.push(full);
    active.push({ move: full, vehicle, entry, pallet });
    return true;
  }
  const ordersOn = ({ parts }) => [...new Set(parts.map(({ sale }) => sale.id))];
  /** Dock to truck: the pallet with the oldest due day, or the best rank and then that day. */
  function loadTruck() {
    if (!door?.load || !dock.length || now() + settings().minutes * 60 > door.leave + EPS) {
      return false;
    }
    const coming = active.filter(({ vehicle }) => vehicle === door).length;
    if (door.load.length + coming >= settings().pickup.room) {
      return false;
    }
    const { rank } = settings();
    const turn = ({ d, c = 0 }) => (rank ? 100 * rank[c] : 0) + d;
    const due = ({ parts }) => Math.min(...parts.map(({ sale }) => turn(sale)));
    const pallet = dock.reduce((first, other) => (due(other) < due(first) ? other : first));
    dock.splice(dock.indexOf(pallet), 1);
    const { no: pno, m, q } = pallet;
    return begin({ vehicle: door, pallet, m, q, from: "Dock", to: door.no, pno, sales: ordersOn(pallet) });
  }
  /** Rack to dock. From now on the packs belong to their customer orders. */
  function pickPallet() {
    const next = !isDockFull() && nextPallet();
    if (!next) {
      return false;
    }
    const { m, q, truck } = next;
    truck?.rest.push(m);
    const parts = next.parts.map(({ sale, q: part }) => {
      reserveFor(sale);
      const src = moveStock(m, -part, "To the dock", "Due " + dayCode(sale.d));
      sale.left = minus(sale.left, part);
      return { sale, q: part, src };
    });
    const pallet = { no: moves.length + 1, m, q, parts };
    return begin({ pallet, m, q, from: "Store", to: "Dock", pno: pallet.no, sales: ordersOn(pallet) });
  }
  /**
   * Vehicle at the door to store. Not while a customer truck waits: two forklifts that take turns would
   * keep the door busy for good.
   */
  function unload() {
    const piece = door?.entries && !customer() && nextPiece(door);
    if (!piece) {
      return false;
    }
    const { entry, q } = piece;
    entry.q = minus(entry.q, q);
    incoming[entry.m] = round6(incoming[entry.m] + q);
    const of = entry.src ? { pno: entry.pno } : { order: entry.lot };
    return begin({ vehicle: door, entry, m: entry.m, q, from: door.no, to: "Store", ...of });
  }
  /** What leaves goes before what comes, and only packs that leave use the dock: so it cannot lock up. */
  const startMove = () => loadTruck() || pickPallet() || unload();

  function finishMoves() {
    for (const job of active.filter(({ move }) => move.b <= now() + EPS)) {
      const { move, vehicle, entry, pallet } = job;
      active.splice(active.indexOf(job), 1);
      if (pallet) {
        (vehicle ? vehicle.load : dock).push(pallet);
        continue;
      }
      incoming[move.m] = minus(incoming[move.m], move.q);
      if (entry.src) {
        postReturn(entry, move.from);
        totals.returned = round6(totals.returned + move.q);
      } else {
        const done = entry.q <= EPS && !active.some((other) => other.entry === entry);
        postReceipt(entry, move.q, done);
      }
    }
  }

  // ---- Trucks and what they brought ----
  /** Takes out of a list of { at } what is due, in order. */
  function takeDue(list) {
    const due = list.filter(({ at }) => at <= now() + EPS);
    due.forEach((item) => list.splice(list.indexOf(item), 1));
    return due;
  }
  function deliver() {
    const today = dayOf(now());
    for (const { sale, q } of takeDue(road).flatMap(({ load }) => load.flatMap(({ parts }) => parts))) {
      sale.arrived = round6((sale.arrived ?? 0) + q);
      totals.delivered = round6(totals.delivered + q);
      if (today <= sale.d) {
        sale.onTime = round6((sale.onTime ?? 0) + q);
        totals.onTime = round6(totals.onTime + q);
      }
    }
  }
  function bringBack() {
    for (const { pallet } of takeDue(back)) {
      const { no, m, q, parts } = pallet;
      arrive("Returns", [{ m, q, pno: no, src: parts.flatMap(({ src }) => src) }], [{ m, q }]);
    }
  }
  function depart(truck) {
    const { returns, pickup, hours, delivery } = settings();
    const { no, extra, load, come, leave } = truck;
    truck.state = "Gone";
    if (door === truck) {
      setDoor(null);
    }
    const at = arrivalAfter(leave, delivery);
    const items = load.flatMap(({ m, parts }) =>
      parts.map(({ sale, q, src }) => ({ m, q, d: sale.d, src, sale: sale.id })),
    );
    for (const { m, d } of items) {
      moveStock(m, 0, "Shipped", "Due " + dayCode(d)); // it left the stock when it was picked
    }
    trucks.push({ kind: "Outbound", no, extra, items, t: leave, in: come, out: leave + 300, arrive: at });
    if (load.length) {
      road.push({ at, load });
    }
    for (const pallet of load) {
      if (returns.every && ++totals.pallets % returns.every === 0) {
        let day = dayOf(at) + returns.days;
        while (!openDay(day)) {
          day++;
        }
        back.push({ at: day * DAY + hours[0] * HOUR, pallet });
      }
    }
    const why = load.length >= pickup.room ? "The truck was full" : "The truck left before it was loaded";
    for (const m of new Set(dock.map((pallet) => pallet.m))) {
      noteOnce(no, why, { m, q: sum(dock, (pallet) => (pallet.m === m ? pallet.q : 0)) });
    }
  }
  function runPickups() {
    const { missed } = settings().pickup;
    for (const pickup of pickups) {
      if (pickup.state === "Due" && pickup.come <= now() + EPS) {
        pickup.state = !pickup.extra && missed.includes(pickup.d) ? "Missed" : "Here";
        if (pickup.state === "Missed") {
          noteOnce(pickup.no, "The truck did not come");
        }
      }
      if (pickup.state === "Here" && pickup.leave <= now() + EPS) {
        depart(pickup);
      }
    }
  }
  function sendEmptyAway() {
    for (const vehicle of [...vehicles]) {
      if (!isMoving(vehicle) && vehicle.entries.every(({ q }) => q <= EPS)) {
        vehicles.splice(vehicles.indexOf(vehicle), 1);
        vehicle.truck.out = now();
        note(vehicle.no);
        if (door === vehicle) {
          setDoor(null);
        }
      }
    }
  }

  // ---- Why something waits ----
  const noteOnce = (what, why, { m, q } = {}) => waits.push({ a: now(), b: now(), what, m, q, why });
  /** Records why something waits, only when that changes. Without a reason the wait is over. */
  function note(what, why, { m, q } = {}) {
    const last = waiting.get(what);
    if (last?.why === why && last?.m === m) {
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
  function noteWaits() {
    const next = isDockFull() && nextPallet();
    note("Pack store", next ? "The dock is full" : undefined, next || {});
    for (const pickup of pickups) {
      if (pickup.state === "Here") {
        note(pickup.no, pickup === door ? undefined : "No free door");
      }
    }
    for (const vehicle of vehicles) {
      const rest = vehicle.entries.find(({ q }) => q > EPS);
      const stuck = rest && !nextPiece(vehicle) ? "No free place in the store" : undefined;
      note(vehicle.no, stuck ?? (vehicle === door ? undefined : "No free door"), rest);
    }
  }

  /** Does everything that is due, then starts all it can. */
  function step() {
    finishMoves();
    deliver();
    bringBack();
    runPickups();
    sendEmptyAway();
    if (!isOpen()) {
      return;
    }
    giveDoor();
    while (active.length < settings().forklifts && startMove()) {
      giveDoor();
    }
    noteWaits();
  }
  /** The times at which step() may have something to do. */
  function next(consider) {
    active.forEach(({ move }) => consider(move.b));
    road.forEach(({ at }) => consider(at));
    for (const pickup of pickups) {
      if (pickup.state === "Due") {
        consider(pickup.come);
      } else if (pickup.state === "Here") {
        consider(lastCall(pickup));
        consider(pickup.leave);
      }
    }
    consider(dayOf(now()) * DAY + settings().hours[0] * HOUR); // also when pallets come back
  }

  const plain = ({ parts, ...pallet }) => ({
    ...pallet,
    parts: parts.map(({ sale, ...part }) => ({ ...part, sale: sale.id })),
  });
  /** What decides how the site goes on, in plain values. `moves`, `waits` and `doors` hold the past. */
  const state = () => ({
    pickups: pickups.map((pickup) => ({ ...pickup, load: pickup.load.map(plain) })),
    vehicles: vehicles.map(({ truck, entries, ...vehicle }) => ({
      ...vehicle,
      entries: entries.map(({ r, ...entry }) => entry),
    })),
    door: door?.no ?? null,
    dock: dock.map(plain),
    active: active.map(({ move, pallet }) => ({ ...move, ...(pallet && { pallet: plain(pallet) }) })),
    road: road.map(({ at, load }) => ({ at, load: load.map(plain) })),
    back: back.map(({ at, pallet }) => ({ at, pallet: plain(pallet) })),
    totals,
    incoming,
    rented,
  });
  /** What the screens show at `t`, read from the records: it does not depend on where the run is. */
  function at(t, forklifts) {
    const during = ({ a, b }) => a <= t && t < (b ?? Infinity);
    const busy = moves.filter(during); // a forklift that was given up still finishes its move
    const lifts = times(Math.max(forklifts, ...busy.map(({ lift }) => lift + 1)), () => null);
    busy.forEach((move) => (lifts[move.lift] = move));
    const left = new Set(moves.filter(({ from, a }) => from === "Dock" && a <= t).map(({ pno }) => pno));
    const atDoor = doors.find(during)?.no ?? null;
    const visits = trucks.map(({ kind, no, t: leave, in: a, out }) => ({
      no,
      a,
      b: kind === "Outbound" ? leave : out,
    }));
    return {
      dock: moves
        .filter(({ to, b, pno }) => to === "Dock" && b <= t && !left.has(pno))
        .map(({ pno: no, m, q }) => ({ m, q, no })),
      lifts,
      door: atDoor,
      yard: visits
        .filter((visit) => during(visit) && visit.no !== atDoor)
        .sort((x, y) => x.a - y.a)
        .map(({ no }) => no),
    };
  }
  return {
    arrive,
    book,
    step,
    next,
    isOpen,
    workUntil,
    returning,
    /** Packs that have left the rack but not the site. */
    onDock: (m) =>
      sum(
        [
          ...dock,
          ...active.flatMap(({ pallet }) => pallet ?? []),
          ...pickups.flatMap(({ state, load }) => (state === "Here" ? load : [])),
        ],
        (pallet) => (pallet.m === m ? pallet.q : 0),
      ),
    /** A customer truck of today has still to come or to leave. */
    pending: () =>
      pickups.some(({ d, state }) => d === dayOf(now()) && (state === "Due" || state === "Here")),
    state,
    at,
    totals,
    moves,
    waits,
    doors,
    pickups: () =>
      pickups.map(({ rest, load, ...pickup }) => ({ ...pickup, load: load.map(({ no }) => no) })),
  };
}
