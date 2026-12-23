import { MATERIALS, UNITS, WEEKDAYS } from "../engine/catalog.js";
import { dayCode, formatNumber } from "../engine/util.js";

export const money = (value) => "€" + formatNumber(Math.round(value));

export const percent = (value) => (value == null ? "—" : formatNumber(Math.round(value * 10) / 10) + "%");

export const oneDecimal = (value) => formatNumber(Math.round(value * 10) / 10);

export const DAY = 86400;

export const HORIZON = DAY * 28;

export const pad2 = (value) => String(value).padStart(2, "0");

export function clock(time) {
  const second = Math.floor(time + 1e-5) % DAY;
  return pad2(Math.floor(second / 3600)) + ":" + pad2(Math.floor(second / 60) % 60) + ":" + pad2(second % 60);
}

export const timestamp = (time) => dayCode(Math.floor(time / DAY)) + " · " + clock(time);

export const duration = (seconds) =>
  seconds < 60
    ? Math.round(seconds) + " s"
    : seconds < 3600
      ? oneDecimal(seconds / 60) + " min"
      : oneDecimal(seconds / 3600) + " h";

export const stateTone = (stationState) =>
  stationState === "Blocked"
    ? "bad"
    : stationState === "Running"
      ? "ok"
      : stationState === "Idle" || stationState === "Off shift"
        ? "off"
        : "warn";

/** Per material; bought materials have no store of their own. */
export const STORE_NAMES = MATERIALS.map((material) => material.store);

export const quantity = (material, qty) =>
  formatNumber(qty) +
  " " +
  (UNITS[material] === "btls"
    ? qty === 1
      ? "bottle"
      : "bottles"
    : MATERIALS[material].finished && qty === 1
      ? "pack"
      : UNITS[material]);

export const DAY_LABELS = Array.from({ length: 28 }, (_, day) => WEEKDAYS[day % 7] + " · Day " + (day + 1));
