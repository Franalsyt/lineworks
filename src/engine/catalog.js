export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * Everything the engine needs to know about a material besides its planning data. Rules live
 * here, never in a comparison with a position, so another product is only another row.
 * whole: counted in pieces · finished: sold to customers · cycle: quantity per machine cycle
 * belt: conveyor from the machine to the store, with seconds per pitch. Rows with the same belt
 *   number share one physical conveyor.
 * level: 0 finished, 1 bottle, 2 blend, 3 bought. A recipe only uses materials of a higher level.
 * flavour: the product a material belongs to; none when both products use it.
 *
 * A scenario uses the first rows, as many as it has planning data for: six for orange alone.
 */
export const MATERIALS = [
  {
    code: "FG-100",
    name: "Citrus six-pack",
    unit: "packs",
    whole: true,
    finished: true,
    cycle: 1,
    belt: { id: 0, slots: 4, pitch: 18 },
    level: 0,
    flavour: "Orange",
    store: "Pack warehouse",
  },
  {
    code: "SF-210",
    name: "Filled bottle",
    unit: "btls",
    whole: true,
    cycle: 1,
    belt: { id: 1, slots: 12, pitch: 7 },
    level: 1,
    flavour: "Orange",
    store: "Bottle buffer",
  },
  {
    code: "SF-220",
    name: "Orange blend",
    unit: "L",
    whole: false,
    cycle: 10,
    level: 2,
    flavour: "Orange",
    store: "Blend tanks",
  },
  { code: "RM-310", name: "Concentrate", unit: "L", whole: false, level: 3, flavour: "Orange" },
  { code: "PK-410", name: "Empty bottle", unit: "btls", whole: true, level: 3 },
  { code: "PK-420", name: "Carton", unit: "pcs", whole: true, level: 3, flavour: "Orange" },
  {
    code: "FG-110",
    name: "Lemon four-pack",
    unit: "packs",
    whole: true,
    finished: true,
    cycle: 1,
    belt: { id: 0, slots: 4, pitch: 18 },
    level: 0,
    flavour: "Lemon",
    store: "Lemon packs",
  },
  {
    code: "SF-215",
    name: "Lemon bottle",
    unit: "btls",
    whole: true,
    cycle: 1,
    belt: { id: 1, slots: 12, pitch: 7 },
    level: 1,
    flavour: "Lemon",
    store: "Lemon bottles",
  },
  {
    code: "SF-225",
    name: "Lemon blend",
    unit: "L",
    whole: false,
    cycle: 10,
    level: 2,
    flavour: "Lemon",
    store: "Lemon tank",
  },
  { code: "RM-315", name: "Lemon concentrate", unit: "L", whole: false, level: 3, flavour: "Lemon" },
  { code: "PK-425", name: "Four-pack carton", unit: "pcs", whole: true, level: 3, flavour: "Lemon" },
];

/** The materials a line makes, one per product: level 2 on blending, 1 on filling, 0 on packing. */
export const madeOn = (line, count) =>
  MATERIALS.flatMap((material, m) => (m < count && material.level === Math.max(0, 2 - line) ? [m] : []));

/** Materials of a scenario in planning order: whatever uses a material comes before it. */
export const planningOrder = (count) =>
  MATERIALS.slice(0, count)
    .map((_, material) => material)
    .sort((a, b) => MATERIALS[a].level - MATERIALS[b].level || a - b);

export const MATERIAL_NAMES = MATERIALS.map((material) => material.name);

export const UNITS = MATERIALS.map((material) => material.unit);

export const MATERIAL_CODES = MATERIALS.map((material) => material.code);

/** The material type of SAP: finished (FERT), semifinished (HALB), raw material (ROH) or packaging (VERP). */
export const materialType = (m) => {
  const { level, whole } = MATERIALS[m];
  return ["FERT", "HALB", "HALB"][level] ?? (whole ? "VERP" : "ROH");
};

/** A scenario uses the first ones, as many as it has shifts for. The fourth packs by hand. */
export const LINE_NAMES = ["Blending", "Filling", "Packing", "Hand packing"];

/** The production versions of a material. The screens call them A and B, SAP 0001 and 0002. */
export const VERSION_NAMES = ["Standard", "High speed"];
export const versionText = (index = 0) => "AB"[index] + " · " + VERSION_NAMES[index];
export const versionCode = (index) => "000" + (index + 1);

/** The products that share a line, in the order of the cleaning table. */
export const FLAVOURS = ["Orange", "Lemon"];

/** How a free line chooses its next job. A sequence set by the player comes first. */
export const DISPATCH_RULES = {
  due: "Earliest due date",
  campaign: "Same flavour first",
  orange: "Orange first",
  lemon: "Lemon first",
  short: "Shortest job first",
};

export const ELEMENT_NAMES = [
  "Sales order",
  "Forecast",
  "Reservation",
  "Purchase order",
  "Purchase req.",
  "Stock transfer",
  "Shipping notice",
  "Planned order",
  "Production order",
  "Process order",
];

/** Who buys, by their place in config.customers. An order without a customer belongs to the first. */
export const CUSTOMER_NAMES = ["Supermarket", "Cafés", "Wholesaler"];

export const SCENARIO_NAMES = [
  "Sandbox",
  "Rush order",
  "Late supplier",
  "Short shifts",
  "Two flavours",
  "Scarce lines",
  "Batch and quality",
  "Missed pickup",
  "Plan the month",
  "Who comes first",
];
