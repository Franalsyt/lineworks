import { MATERIALS, ONE, WEEKDAYS } from "../engine/catalog.js";
import { dayCode, formatNumber } from "../engine/util.js";

export const money = (value) => "€" + formatNumber(Math.round(value));

/** The difference of two amounts as they are shown, in whole euros: so that a player who subtracts agrees. */
export const euroGap = (to, from) => Math.round(to) - Math.round(from);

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

/** Without the seconds: "D12 · 08:23". */
export const shortTime = (time) => timestamp(time).slice(0, -3);

export const duration = (seconds) =>
  seconds < 60
    ? Math.round(seconds) + " s"
    : seconds < 3600
      ? oneDecimal(seconds / 60) + " min"
      : oneDecimal(seconds / 3600) + " h";

export const stateTone = (stationState) =>
  ["Blocked", "Repair", "No technician"].includes(stationState)
    ? "bad"
    : stationState === "Running"
      ? "ok"
      : stationState === "Idle" || stationState === "Off shift"
        ? "off"
        : "warn";

const STATE_WORDS = {
  Repair: "under repair",
  Service: "in service",
  "No technician": "waits for a technician",
};

/** The state of a line within a sentence. */
export const stateWords = (stationState) => STATE_WORDS[stationState] ?? stationState.toLowerCase();

/** Per material; bought materials have no store of their own. */
export const STORE_NAMES = MATERIALS.map((material) => material.store);

export const quantity = (material, qty) => {
  const { unit } = MATERIALS[material];
  const isWord = unit === "packs" || unit === "vials"; // the others are short forms, the same for one
  return formatNumber(qty) + " " + (isWord && Math.abs(qty) === 1 ? ONE[unit] : unit);
};

export const DAY_LABELS = Array.from({ length: 28 }, (_, day) => WEEKDAYS[day % 7] + " · Day " + (day + 1));

/** Money that can be below zero. Never "-€0". */
export const signedMoney = (value) => (Math.round(value) < 0 ? "-" : "") + money(Math.abs(value));
