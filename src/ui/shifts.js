// The time axis of the schedule board: open hours to scale, closed hours as a narrow gap.
import { DAY } from "./format.js";

const GAP = 1.5; // percent of the width, for closed time of any length

/** The hours in which at least one line is open, per day: [{ day, a, b }]. */
export function openSpans(periods) {
  const spans = [];
  for (const { d, a, b, state } of periods.flat()) {
    if (state !== "Off shift") {
      const span = (spans[d] ??= { day: d, a, b });
      span.a = Math.min(span.a, a);
      span.b = Math.max(span.b, b);
    }
  }
  return spans.filter(Boolean);
}

/** The next `count` open days from `day` on, the last ones at the end of the plan, and a place for each time. */
export function timeAxis(periods, day, count) {
  const all = openSpans(periods);
  const next = all.findIndex((span) => span.day >= day);
  const start = Math.max(0, Math.min(next < 0 ? all.length : next, all.length - count));
  const spans = all.slice(start, start + count);
  const gaps = spans.map((span, k) => (k && span.a > spans[k - 1].b ? GAP : 0));
  const sum = (list) => list.reduce((total, value) => total + value, 0);
  const scale = (100 - sum(gaps)) / sum(spans.map(({ a, b }) => b - a));
  let left = 0;
  const placed = spans.map((span, k) => {
    left += gaps[k];
    const from = left;
    left += (span.b - span.a) * scale;
    return { ...span, from, to: left };
  });
  /** Percent of the width at a moment. */
  const at = (time) => {
    const k = placed.findIndex((span) => time < span.b);
    if (k < 0) {
      return placed.length ? 100 : 0;
    }
    const span = placed[k];
    if (time >= span.a) {
      return span.from + (time - span.a) * scale;
    }
    const last = placed[k - 1];
    return last ? last.to + ((span.from - last.to) * (time - last.b)) / (span.a - last.b) : 0;
  };
  return {
    spans: placed,
    at,
    from: (placed[0]?.day ?? 0) * DAY,
    to: ((placed.at(-1)?.day ?? -1) + 1) * DAY,
  };
}
