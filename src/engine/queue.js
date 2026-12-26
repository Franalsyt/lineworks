import { awaitsIssue } from "./postings.js";
import { LINE_NAMES, MATERIALS, MATERIAL_NAMES, madeOn } from "./catalog.js";
import { runFactory } from "./simulate.js";
import { lastDue } from "./site.js";
import { clone, dayCode, formatNumber, gapSince, pickupsAt, round6, salesAt, sum } from "./util.js";

const HOUR = 3600;
const DAY = 24 * HOUR;
const EPS = 1e-6;
const MOST_TRUCKS = 3; // missed trucks an explanation names
const WORKS = ["Cleaning", "Setup", "Running", "Indexing"];
const NOT_THERE = " did not come.";
const NO_MORE = "No more truck comes before the end of D28.";

const dayOf = (t) => Math.floor(t / DAY);
/** A moment to the minute, as in "D12 08:23". */
function when(t) {
  const minutes = Math.floor((t + 0.5) / 60);
  const two = (value) => String(value).padStart(2, "0");
  return `${dayCode(Math.floor(minutes / 1440))} ${two(Math.floor(minutes / 60) % 24)}:${two(minutes % 60)}`;
}
const medicineOf = (m) => MATERIALS[m].medicine.toLowerCase();
const storeName = (m) => medicineOf(m) + [" rack", " vial rack", " tank"][MATERIALS[m].level];
const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** What a line does at `t`, and since when. A night in between does not end a stop. */
function doing(run, line, t) {
  const list = run.des.periods[line];
  const last = run.des.upper(list, t, "a") - 1;
  let since = list[last].a;
  for (let k = last - 1; k >= 0; k--) {
    if (list[k].state === list[last].state) {
      since = list[k].a;
    } else if (list[k].state !== "Off shift") {
      break;
    }
  }
  return { ...list[last], since };
}

/** Suppliers that deliver nothing of a material at `t` although a purchase should have come, in words. */
export function gapNote(run, m, t) {
  if (!run.config.world) {
    return "";
  }
  const isOverdue = (order) =>
    order.m === m &&
    !order.ops &&
    order.placed <= t &&
    order.placed != null &&
    order.arrival <= dayOf(t) &&
    (order.dropped ?? Infinity) > t &&
    (order.finishAt ?? Infinity) > t;
  return [0, 1]
    .map((vendor) => {
      const since = gapSince(run, m, vendor, t);
      return since != null && run.orders.some((order) => isOverdue(order) && (order.vendor ?? 0) === vendor)
        ? ` Supplier ${"AB"[vendor]} delivers nothing since ${dayCode(since)}.`
        : "";
    })
    .join("");
}

/** What the line does, in words, when it is not blocked: then this is the cause. */
function cause(run, line, { state, since, m, job }, t, full) {
  const name = LINE_NAMES[line];
  const from = " since " + when(since) + ".";
  if (state === "Starved" && awaitsIssue(run, m, t)) {
    return `${name} has been waiting for the goods issue of ${MATERIAL_NAMES[m]}${from}`;
  }
  if (state === "Starved") {
    const inTest = MATERIALS[m].level === 2 && run.des.at(t).quarantine?.[m] > EPS;
    const batches = run.batches.filter((batch) => batch.m === m);
    const states = batches.map(({ log }) => log.findLast((entry) => entry.t <= t)?.state);
    const open = ["Filling", "Testing", "Rework"].some((one) => states.includes(one));
    const why = !inTest
      ? "." + gapNote(run, m, t)
      : (states.includes("Failed") || states.includes("Held")) && !open
        ? ". The batch in the tank failed its test or is on hold, and waits for your decision."
        : ". The batch in the tank is not released yet.";
    return `${name} has been waiting for ${MATERIAL_NAMES[m]} since ${when(since)}${why}`;
  }
  const texts = {
    Repair: name + " has been under repair" + from,
    Service: name + " has been in service" + from,
    "No technician": name + " has been waiting for a technician" + from,
    "No power": name + " has had no power" + from,
    "No crew": name + " has had no crew" + from,
    "No cleaner": name + " has been waiting for the cleaning unit" + from,
    "Off shift": name + " is closed.",
    Idle: name + " has nothing to work on.",
  };
  const order = job && run.orders[job - 1];
  const so = full == null ? "" : `, so the ${storeName(full)} stays full`;
  return texts[state] ?? `${name} works on ${order.no}, ${MATERIAL_NAMES[order.m]}${so}.`;
}

/** Since when a store has had no room, or null if it has some. A few free places do not count as room. */
function fullSince(run, m, t, need) {
  const rents = run.rents.filter((rent) => rent.m === m).map((rent) => ({ t: rent.t }));
  let since = null;
  let [stock, tested] = [0, 0];
  const events = [...run.des.series[m], ...rents].filter((event) => event.t <= t).sort((a, b) => a.t - b.t);
  for (const [k, { t: at, after, inTest }] of events.entries()) {
    stock = after ?? stock;
    tested = inTest ?? tested;
    if (events[k + 1]?.t === at) {
      continue; // a batch that is released leaves quarantine first and is in stock right after
    }
    const places = run.des.limitAt(m, at);
    const free = round6(places - stock - tested);
    since = free < Math.max(need, places / 50) ? (since ?? at) : null;
  }
  return since;
}

/** The line that should empty a store: one that is blocked itself explains more than one that rests. */
function userOf(run, m, t) {
  const count = run.config.mats.length;
  const lines = run.des.periods
    .map((_, line) => line)
    .filter((line) => madeOn(line, count).some((made) => MATERIALS[made].level === MATERIALS[m].level - 1));
  const states = lines.map((line) => ({ line, ...doing(run, line, t) }));
  const using = states.filter(
    ({ state, job }) => state === "Running" && run.orders[job - 1].bom.some((item) => item.m === m),
  );
  const rests = ({ state }) => state === "Off shift" || state === "Idle";
  const user =
    states.find(({ state }) => state === "Blocked") ?? states.find((one) => !rests(one)) ?? states[0];
  // While one line works, another that stands still with work on this material explains more.
  const halted = states.find(
    ({ state, job, line }) =>
      !WORKS.includes(state) &&
      !rests({ state }) &&
      (job ? run.orders[job - 1].bom : waitingBom(run, line, t)).some((item) => item.m === m),
  );
  return { using, user, halted: halted?.line ?? null };
}

/** The recipe of the job a line without `job` in its record turned to last. */
const waitingBom = (run, line, t) => {
  const last = run.des.periods[line].findLast(({ a, job }) => a <= t && job);
  return last ? run.orders[last.job - 1].bom : [];
};

/** Quantity per day a line can do of what it works on. */
const perDay = (run, { line, job, d, step }) => {
  const op = run.orders[job - 1].ops[step];
  return (op.line === line ? op.rate : op.alt.rate) * run.capacity[line][d];
};

/** Compares a line with those that use what it makes, while they are running. */
function rates(run, maker, using, m) {
  const names = using.map(({ line }) => LINE_NAMES[line]).join(" and ");
  const takes = sum(using, (user) => {
    const { bom, q } = run.orders[user.job - 1];
    return (perDay(run, user) * bom.find((item) => item.m === m).q) / q;
  });
  const makes = perDay(run, maker);
  const { unit } = MATERIALS[m];
  return makes > takes
    ? `${names} can take ${formatNumber(Math.round(takes))} ${unit} a day. ${LINE_NAMES[maker.line]} can make ${formatNumber(Math.round(makes))}.`
    : `${names} ${using.length > 1 ? "are" : "is"} working and will make room.`;
}

// ---- The dock ----
/** Since when every place on the dock has been taken, or null. A place is taken from the start of a move. */
function dockFullSince(run, t) {
  const { lanes } = run.config.site;
  let used = 0;
  let since = null;
  for (const { a, from, to } of run.des.moves) {
    if (a > t) {
      break;
    }
    used += (to === "Dock") - (from === "Dock");
    since = used >= lanes ? (since ?? a) : null;
  }
  return since;
}
const truckName = ({ d, extra }) => `The ${extra ? "second truck" : "truck"} of ${dayCode(d)}`;

/** Why nothing has left a full dock. */
function whyDockStays(run, t) {
  const { siteAt } = run.des;
  const pickups = pickupsAt(run, t);
  const { room } = run.config.site.pickup;
  const step = (truck, at, text) => ({ t: at, place: truck.no, text });
  const here = pickups.find(({ state, come, leave }) => state !== "Missed" && come <= t && t < leave);
  if (here) {
    const loaded = run.des.moves.filter(({ to, a }) => to === here.no && a <= t).length;
    const does =
      siteAt(t).door !== here.no
        ? " waits for the door."
        : loaded < room
          ? " is being loaded."
          : ` is full and leaves at ${when(here.leave).slice(-5)}.`;
    return [step(here, here.come, truckName(here) + does)];
  }
  const past = pickups.filter(({ come }) => come <= t);
  const lastLoaded = past.findLastIndex(({ load }) => load.length);
  // A missed truck counts only if pallets stood there for it when it was due.
  const missed = past
    .slice(lastLoaded + 1)
    .filter(({ state, come }) => state === "Missed" && siteAt(come).dock.length);
  if (missed.length) {
    return missed
      .slice(-MOST_TRUCKS)
      .reverse()
      .map((truck) => step(truck, truck.come, truckName(truck) + NOT_THERE));
  }
  const last = past[lastLoaded];
  if (last?.load.length >= room) {
    return [step(last, last.leave, truckName(last) + " was full.")];
  }
  const next = pickups.find(({ state, come }) => state !== "Missed" && come > t);
  return next
    ? [step(next, next.come, `The next truck comes on ${dayCode(next.d)} at ${when(next.come).slice(-5)}.`)]
    : [{ t, place: "Dock", text: NO_MORE }];
}

/**
 * The truck that is taking pallets off a dock that was full when it came, if the rack was full by then too:
 * { truck, full: since when }. A few minutes of loading do not explain a stop that began before.
 */
function emptiedBy(run, t, rackSince) {
  const truck = run.des.pickups.find(
    ({ state, come, leave }) => state !== "Missed" && come <= t && t < leave,
  );
  const full = truck && rackSince < truck.come ? dockFullSince(run, truck.come - 1e-3) : null;
  return full == null ? null : { truck, full };
}

/** The trucks that did not come before the one that is here now, if the rack was full before it came. */
function missedBefore(run, t, rackSince) {
  const here = run.des.pickups.find(({ state, come, leave }) => state !== "Missed" && come <= t && t < leave);
  return here && rackSince < here.come
    ? whyDockStays(run, here.come - 1e-3).filter(({ text }) => text.endsWith(NOT_THERE))
    : [];
}

/** Why packs stay in a full rack although the dock has room. */
function whyNotPicked(run, m, t) {
  const { des, config, capacity } = run;
  const { hours, delivery, pallet } = config.site;
  const isOpenDay = (d) => d % 7 < 5 || capacity.some((days) => days[d] > 0);
  const [open, close] = hours.map((hour) => dayOf(t) * DAY + hour * HOUR);
  if (t < open || t >= close || !isOpenDay(dayOf(t))) {
    let d = dayOf(t) + (t >= open ? 1 : 0);
    while (!isOpenDay(d)) {
      d++;
    }
    return { t, place: "Dock", text: `The dock is closed until ${when(d * DAY + hours[0] * HOUR)}.` };
  }
  const { lifts } = des.siteAt(t);
  if (lifts.every(Boolean)) {
    const until = when(Math.min(...lifts.map(({ b }) => b)));
    const who = lifts.length > 1 ? "All forklifts are" : "The forklift is";
    return {
      t: Math.min(...lifts.map(({ a }) => a)),
      place: "Forklift",
      text: `${who} busy until ${until}.`,
    };
  }
  const pickups = pickupsAt(run, t); // in a world nobody knows yet which truck will not come
  if (!pickups.some(({ state, leave }) => state !== "Missed" && leave > t)) {
    return { t, place: "Dock", text: NO_MORE };
  }
  // The dock picks for the next truck of the timetable; it does not know yet that one will not come.
  const truck = pickups.find(({ state, come, leave }) => (state === "Missed" ? come : leave) > t);
  // Later orders were not known then: those of the player are in the rules, those of a world came by themselves.
  const orders = [
    ...run.rules.findLast((rule) => rule.t <= t).config.orders.filter(({ type }) => type === 0),
    ...salesAt(run, t).filter(({ known }) => known !== undefined),
  ];
  const picked = (product) =>
    sum(des.moves, (move) => (move.m === product && move.to === "Dock" && move.a <= t ? move.q : 0));
  const wanting = (product) =>
    sum(orders, ({ m: wanted, d, q }) =>
      wanted === product && d <= lastDue(truck.d, delivery.early) ? q : 0,
    ) - picked(product);
  const others = MATERIALS.slice(0, config.mats.length).flatMap(({ finished }, other) =>
    finished && other !== m && wanting(other) >= 1 && des.stockAt(other, t) < 1 ? [other] : [],
  );
  const behind = others.map(
    (other) => ` ${capital(medicineOf(other))} orders are due, but the full rack holds up the lines.`,
  );
  const due = wanting(m);
  const text =
    due >= pallet[m]
      ? "The next pallet is about to go to the dock."
      : due > EPS
        ? `The rest due for the truck of ${dayCode(truck.d)}, ${formatNumber(due)} packs, is less than a pallet of ${pallet[m]}.`
        : `No more ${medicineOf(m)} packs are due for the truck of ${dayCode(truck.d)}.${behind.join("")}`;
  return { t, place: "Dock", text };
}

/**
 * Why a line stands still at `t`, step by step towards the customer. Reads only the records of the run,
 * so it can name something that did no harm: withoutMiss() measures that.
 *
 * run: a result of runFactory with a site. Returns [{ t, place, text }]: since when, where, and a sentence.
 */
export function whyStopped(run, line, t) {
  const steps = [];
  const add = (since, place, text) => steps.push({ t: since, place, text });
  let full = null; // the store this line should empty
  for (;;) {
    const now = { line, ...doing(run, line, t) };
    const name = LINE_NAMES[line];
    if (now.state !== "Blocked") {
      add(now.since, name, cause(run, line, now, t, full));
      return steps;
    }
    add(now.since, name, `${name} has been blocked since ${when(now.since)}.`);
    const { m, q } = now;
    const store = capital(storeName(m));
    const since = fullSince(run, m, t, q);
    if (since == null) {
      add(now.since, store, whyNoRoom(run, m, t));
      return steps;
    }
    add(since, store, `The ${storeName(m)} has been full since ${when(since)}.`);
    if (MATERIALS[m].level === 0) {
      const dock = dockFullSince(run, t);
      const loading = dock == null ? emptiedBy(run, t, since) : null;
      if (dock == null && !loading) {
        return [...steps, whyNotPicked(run, m, t)];
      }
      add(
        dock ?? loading.full,
        "Dock",
        dock == null
          ? `The dock had no free place from ${when(loading.full)} on. It is being emptied now.`
          : `The dock has been full since ${when(dock)}.`,
      );
      return [...steps, ...whyDockStays(run, t), ...missedBefore(run, t, since)];
    }
    const { using, user, halted } = userOf(run, m, t);
    if (using.length) {
      add(using[0].since, LINE_NAMES[using[0].line], rates(run, now, using, m));
      if (halted == null) {
        return steps;
      }
    }
    line = halted ?? user.line;
    full = m;
  }
}

/** A blocked line behind a store that is not full. */
function whyNoRoom(run, m, t) {
  if (run.des.siteAt(t).lifts.some((move) => move?.to === "Store" && move.m === m)) {
    return "The last free places are kept for the pallet on the forklift.";
  }
  return MATERIALS[m].level === 2
    ? "The room in the tank is kept for the batch that began before."
    : "There is room again. The belt is moving on.";
}

/**
 * The same game as if the regular trucks of these days had come. Returns { run }, or { run: null, refused }
 * with the reason if a decision of the player is no longer possible then.
 */
export function withoutMiss({ opening, decisions }, ...days) {
  const mend = (config) => {
    const next = clone(config);
    next.site.pickup.missed = next.site.pickup.missed.filter((missed) => !days.includes(missed));
    return next;
  };
  try {
    return {
      run: runFactory(mend(opening), {
        decisions: decisions.map((decision) =>
          decision.config ? { ...decision, config: mend(decision.config) } : decision,
        ),
      }),
    };
  } catch (error) {
    return { run: null, refused: error.message };
  }
}

const DAYS_AFTER = 5; // in which the lines are compared

/**
 * What missed pickups did together, from the run with them and the one without:
 * { blocked: [h per line], late, text }. The lines are compared from the first to some days after the last.
 */
export function missEffect(run, twin, ...days) {
  const from = run.des.pickups.find(({ d, extra }) => d === Math.min(...days) && !extra).come;
  const to = Math.min(28, Math.max(...days) + DAYS_AFTER) * DAY;
  const hours = ({ des }, line) =>
    sum(des.periods[line], ({ state, a, b }) =>
      state === "Blocked" ? Math.max(0, Math.min(b, to) - Math.max(a, from)) / HOUR : 0,
    );
  const blocked = run.des.periods.map((_, line) => hours(run, line) - hours(twin, line));
  const late = run.kpi.late - twin.kpi.late;
  const parts = blocked
    .map((more, line) => ({ more: Math.round(more * 10) / 10, name: LINE_NAMES[line] }))
    .filter(({ more }) => more)
    .sort((a, b) => b.more - a.more)
    .map(
      ({ more, name }) => `${name} blocked ${formatNumber(Math.abs(more))} h ${more > 0 ? "more" : "less"}`,
    );
  if (late) {
    parts.push(`${formatNumber(Math.abs(late))} packs ${late > 0 ? "more" : "fewer"} late`);
  }
  const waited = ({ snap }) => sum(snap, ({ backlog }) => backlog);
  const longer = Math.round(waited(run) - waited(twin));
  if (!late && longer) {
    const change = Math.abs(longer) + (longer > 0 ? " more" : " fewer");
    parts.push(`the same packs late, but ${change} days of waiting, counted per pack`);
  }
  const these = days.length > 1 ? "these missed pickups" : "this missed pickup";
  const text = parts.length
    ? `Because of ${these}: ${parts.join(", ")}.`
    : `${these[0].toUpperCase() + these.slice(1)} changed nothing for the lines and the customers.`;
  return { blocked, late, text };
}
