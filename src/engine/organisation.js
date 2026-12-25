// The plant as SAP files it: one company code with one plant and its storage locations. Every material has
// its location. All names are made up.
import { MATERIALS } from "./catalog.js";

export const COMPANY = { code: "1000", name: "Lineworks Drinks" };
export const PLANT = { code: "1000", name: "Bottling plant" };

export const LOCATIONS = {
  RM01: "Raw materials",
  TK01: "Blend tanks",
  BB01: "Bottle buffer",
  FG01: "Pack warehouse",
  SH01: "Shipping dock",
};

const BY_LEVEL = ["FG01", "BB01", "TK01", "RM01"]; // packs, bottles, blend, bought

/** Where a material is stored. Packs that wait for a truck move on to SH01. */
export const locationOf = (m) => BY_LEVEL[MATERIALS[m].level];

export const locationText = (sloc) => sloc + " · " + LOCATIONS[sloc];
