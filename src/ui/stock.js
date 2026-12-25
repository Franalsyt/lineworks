// Stock as SAP shows it in MMBE: by storage location, and by whether it may be used.
import { locationOf } from "../engine/organisation.js";
import { minus, round6, sum } from "../engine/util.js";
import { packsAway } from "./dock.js";

/** Set aside for reservations and not yet issued at `time`. */
function reserved(run, m, time) {
  let held = 0;
  for (const { t, q, why, m: material } of run.des.events) {
    if (t > time) {
      break;
    }
    if (material !== m) {
      continue;
    }
    if (why === "Reserved") {
      held -= q;
    } else if (why.startsWith("Issued ")) {
      held -= Number(why.split(" ")[1].replaceAll(",", ""));
    }
  }
  return Math.max(0, round6(held));
}

/** In quality inspection: opening stock that is not released yet, and blend in its test. */
function inQuality(run, m, time) {
  const released = sum(run.des.events, ({ t, q, why, m: material }) =>
    material === m && why === "Quality release" && t <= time ? q : 0,
  );
  const blend = run.des.at(time).quarantine?.[m] ?? 0;
  return round6(Math.max(0, minus(run.config.mats[m].quality, released)) + blend);
}

/**
 * The stock of one material at `time`: [{ sloc, unrestricted, quality, reserved }]. The first row is the
 * store of the material; packs that have left it for a truck stand at the dock. As in SAP, a reservation
 * moves nothing: what is reserved is part of the unrestricted stock until it is issued.
 */
export function stockByLocation(run, m, time) {
  const held = reserved(run, m, time); // the plant sets it aside, so its own figure leaves it out
  const store = {
    sloc: locationOf(m),
    unrestricted: round6(run.des.stockAt(m, time) + held),
    quality: inQuality(run, m, time),
    reserved: held,
  };
  const dock = run.config.site && locationOf(m) === "FG01" ? packsAway(run, m, time).dock : 0;
  return dock > 0 ? [store, { sloc: "SH01", unrestricted: round6(dock), quality: 0, reserved: 0 }] : [store];
}
