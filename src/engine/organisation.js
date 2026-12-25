// The company as SAP files it: the units that data and documents belong to, and where stock lies. All names
// and codes are made up.
import { MATERIALS } from "./catalog.js";

export const COMPANY = { code: "1000", name: "Lineworks Pharma" };
export const PLANT = { code: "1000", name: "Medicine plant" };
export const SALES = { organisation: "1000", channel: "10", division: "00" };
export const SALES_AREA = { code: Object.values(SALES).join(" / "), name: "Medicines, direct sales" };
export const PURCHASING = { code: "1000", name: "Plant purchasing" };
export const BUYER = { code: "001", name: "Plant buyer" };
export const SHIPPING_POINT = { code: "1000", name: "Shipping dock" };

/** From the top down: [unit, { code, name }, what it is for]. */
export const ORGANISATION = [
  [
    "Client",
    { code: "100", name: "Lineworks group" },
    "The highest level: one system for all its companies.",
  ],
  ["Company code", COMPANY, "A legal company with its own accounts."],
  ["Controlling area", { ...COMPANY }, "Where costs are kept: cost centers, their prices and the orders."],
  ["Plant", PLANT, "A site that plans, makes and stores. MRP runs for it, and its stock has its own value."],
  ["Purchasing organisation", PURCHASING, "Agrees prices with suppliers and signs the purchase orders."],
  ["Purchasing group", BUYER, "The buyer who looks after a material."],
  [
    "Sales area",
    SALES_AREA,
    "Sales organisation, distribution channel and division. Each sales order has one.",
  ],
  ["Shipping point", SHIPPING_POINT, "The place deliveries leave from. Each delivery has one."],
];

export const LOCATIONS = {
  RM01: "Raw materials",
  TK01: "Bulk tanks",
  BB01: "Vial buffer",
  FG01: "Pack warehouse",
  SH01: "Shipping dock",
};

/** Where costs arise. The first four are the lines, in their order. */
export const COST_CENTERS = {
  4100: "Purification",
  4200: "Filling",
  4300: "Packing",
  4400: "Hand packing",
  4700: "Warehouse and shipping",
  4800: "Maintenance",
  4900: "Plant overhead",
};
export const lineCenter = (line) => String(4100 + 100 * line);
/** Who takes the stock that is reserved by hand. */
export const OWN_USE = "4900";

const BY_LEVEL = ["FG01", "BB01", "TK01", "RM01"]; // packs, vials, bulk, bought

/** Where a material is stored. Packs that wait for a truck move on to SH01. */
export const locationOf = (m) => BY_LEVEL[MATERIALS[m].level];

export const locationText = (sloc) => sloc + " · " + LOCATIONS[sloc];
export const centerText = (center) => center + " · " + COST_CENTERS[center];
export const unitText = ({ code, name }) => code + " · " + name;
