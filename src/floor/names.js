// The short name of what the mouse is over.
import { LINE_NAMES, MATERIALS } from "../engine/catalog.js";
import { formatNumber } from "../engine/util.js";
import { BOARD_NAMES } from "./boards.js";
import { pickedStore } from "./loads.js";

/** `hit` is a pick number or the thing itself; `stock` is the free stock per material now, or null if nobody may read it. */
export function nameOf(hit, stock) {
  if (typeof hit == "object") {
    if (hit.clue) {
      return "Look closer";
    }
    if (hit.setting) {
      return hit.name;
    }
    if (hit.order) {
      return "Order " + hit.order;
    }
    if (hit.truck) {
      return "Truck " + hit.truck;
    }
    if (hit.pallet) {
      return "Pallet " + hit.pallet + " for " + hit.sales.join(", ");
    }
    if (hit.person != null) {
      return "Somebody on an errand";
    }
    if (hit.board != null) {
      return BOARD_NAMES[hit.board];
    }
    const { j: order, index } = hit;
    const { level } = MATERIALS[order.m];
    return (
      "Order " + order.no + (level < 2 ? (level ? " · vial " : " · pack ") + formatNumber(index + 1) : "")
    );
  }
  const material = pickedStore(hit);
  if (material != null) {
    const name = MATERIALS[material].store ?? MATERIALS[material].name;
    if (!stock) {
      return name;
    }
    return name + " · " + formatNumber(stock[material]) + " " + MATERIALS[material].unit;
  }
  return hit === 20 ? "Trucks and deliveries" : (LINE_NAMES[hit - 1] ?? "");
}
