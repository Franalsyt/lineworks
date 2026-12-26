// What customer orders have left of the forecast. SAP calls it the consumption of planned independent requirements.
import { isPlannedAhead, isToOrder, round6, sum, times } from "./util.js";

const EPS = 1e-6;
const DAYS = 28;
const isForecast = (m, d) => (line) => line.type === 1 && line.m === m && line.d === d;

/**
 * The forecast of material `m` that is left per day. Sales use the forecast of their own day first. What they
 * still need then uses earlier days (up to `back`), then later ones (up to `ahead`), the nearest first. Past days
 * count too, so replanning never consumes twice. A product made to order has no forecast; with strategy 50 the
 * forecast that is left plans the parts.
 */
export function forecastLeft(orders, sales, m, mat) {
  if (isToOrder(mat) && !isPlannedAhead(mat)) {
    return times(DAYS, () => 0);
  }
  const { back = 0, ahead = 0 } = mat;
  const net = times(
    DAYS,
    (day) =>
      sum(orders, (line) => (isForecast(m, day)(line) ? line.q : 0)) -
      sum(sales, (sale) => (sale.m === m && sale.d === day ? sale.q : 0)),
  );
  for (let day = 0; day < DAYS && (back || ahead); day++) {
    let excess = -net[day];
    const window = [...times(back, (k) => day - k - 1), ...times(ahead, (k) => day + k + 1)];
    for (const other of window) {
      if (excess > EPS && net[other] > 0) {
        const used = Math.min(excess, net[other]);
        net[other] = round6(net[other] - used);
        excess -= used;
      }
    }
  }
  return net.map((qty) => Math.max(0, qty));
}

/** The same line by line, from day `from` on: [{ id, d, q }]. Sales use up the first lines of a day. */
export function forecastLines(orders, sales, m, mat, from = 0) {
  const left = forecastLeft(orders, sales, m, mat);
  return times(DAYS).flatMap((_, day) => {
    if (day < from) {
      return [];
    }
    const lines = orders.filter(isForecast(m, day));
    let consumed = sum(lines, ({ q }) => q) - left[day];
    return lines.map(({ id, q }) => {
      const net = Math.max(0, q - consumed);
      consumed = Math.max(0, consumed - q);
      return { id, d: day, q: net };
    });
  });
}
