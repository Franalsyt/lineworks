// Stock set aside by hand, for a use outside production, and issued on its day.
import { formatNumber, minus, round6 } from "./util.js";

const EPS = 1e-6;

/**
 * What became of manual reservations up to `time`: `issues`, each { t, m, q, d } with the day d it was reserved
 * for, and `held`, per material what is set aside and not issued yet. The plant reports an issue as a text with
 * a rounded quantity; the exact one is what it had set aside for that day.
 */
export function manualIssues(run, time) {
  const waiting = []; // { m, d, q }
  const issues = [];
  for (const { t, m, q, why, ref } of run.des.events) {
    if (t > time) {
      break;
    }
    if (why === "Reserved") {
      const d = Number(ref.slice(1)) - 1;
      const entry = waiting.find((one) => one.m === m && one.d === d);
      if (entry) {
        entry.q = minus(entry.q, q);
      } else {
        waiting.push({ m, d, q: -q });
      }
    } else if (why.startsWith("Issued ")) {
      const told = why.split(" ")[1];
      const open = waiting.filter((one) => one.m === m && one.q > EPS).sort((a, b) => a.d - b.d);
      const exact = open.find((one) => formatNumber(one.q) === told);
      let left = exact ? exact.q : Number(told.replaceAll(",", ""));
      for (const entry of exact ? [exact] : open) {
        const part = Math.min(left, entry.q);
        if (part > EPS) {
          issues.push({ t, m, q: round6(part), d: entry.d });
          entry.q = minus(entry.q, part);
          left -= part;
        }
      }
    }
  }
  const held = run.config.mats.map((_, m) =>
    round6(waiting.reduce((qty, one) => qty + (one.m === m ? one.q : 0), 0)),
  );
  return { issues, held };
}
