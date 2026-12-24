// Where the labels of the machines go, so that they cover neither each other nor the machines.
const GAP = 8;
const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));

/**
 * Each label is { x, y, width, height, beside? }: the point it belongs to, and for some a better
 * place on empty floor. Tried in order: beside, above the point, then above and below the others.
 * Returns the middle of each label.
 */
export function placeLabels(labels, stage) {
  const lowest = stage.height - 62; // the buttons of the stage are below
  const rise = stage.width < 660 ? 58 : 82;
  const placed = [];
  for (const { x, y, width, height, beside } of labels) {
    const fit = (left, top) => ({
      left: clamp(left, width / 2 + 3, stage.width - width / 2 - 3),
      top: clamp(top, 36, lowest - height / 2),
      width,
      height,
    });
    const isFree = (spot) =>
      placed.every(
        (other) =>
          Math.abs(spot.left - other.left) >= (width + other.width) / 2 + GAP ||
          Math.abs(spot.top - other.top) >= (height + other.height) / 2 + GAP - 1,
      );
    const above = fit(x, y - rise);
    const past = (way) =>
      placed
        .map((other) => fit(x, other.top + way * ((height + other.height) / 2 + GAP)))
        .sort((a, b) => way * (a.top - b.top));
    const places = [...(beside ? [fit(...beside)] : []), above, ...past(-1), ...past(1)];
    placed.push(places.find(isFree) ?? above);
  }
  return placed;
}

/** The line from a label to its point: where it starts from the label's middle, length and turn. */
export function stemOf({ left, top, width, height }, x, y) {
  const [dx, dy] = [x - left, y - top];
  const aside = Math.abs(dx) > width / 2;
  if (!aside && Math.abs(dy) <= height / 2) {
    return { x: 0, y: 0, length: 0, turn: 0 };
  }
  const startX = aside ? Math.sign(dx) * (width / 2 - 1) : clamp(dx, 17 - width / 2, width / 2 - 17);
  const startY = aside ? 0 : (Math.sign(dy) * height) / 2;
  return {
    x: startX,
    y: startY,
    length: Math.hypot(dx - startX, dy - startY),
    turn: Math.atan2(startX - dx, dy - startY),
  };
}
