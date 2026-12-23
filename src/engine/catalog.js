export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/**
 * Everything the engine needs to know about a material besides its planning data. Rules live
 * here, never in a comparison with a position, so another product is only another row.
 * whole: counted in pieces · finished: sold to customers · cycle: quantity per machine cycle
 * belt: conveyor from the machine to the store, with seconds per pitch.
 */
export const MATERIALS = [
  {
    code: "FG-100",
    name: "Citrus six-pack",
    unit: "packs",
    whole: true,
    finished: true,
    cycle: 1,
    belt: { slots: 4, pitch: 18 },
  },
  {
    code: "SF-210",
    name: "Filled bottle",
    unit: "btls",
    whole: true,
    cycle: 1,
    belt: { slots: 12, pitch: 7 },
  },
  { code: "SF-220", name: "Orange blend", unit: "L", whole: false, cycle: 10 },
  { code: "RM-310", name: "Concentrate", unit: "L", whole: false },
  { code: "PK-410", name: "Empty bottle", unit: "btls", whole: true },
  { code: "PK-420", name: "Carton", unit: "pcs", whole: true },
];

export const MATERIAL_NAMES = MATERIALS.map((material) => material.name);

export const UNITS = MATERIALS.map((material) => material.unit);

export const MATERIAL_CODES = MATERIALS.map((material) => material.code);

export const LINE_NAMES = ["Blending", "Filling", "Packing"];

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

export const SCENARIO_NAMES = ["Sandbox", "Rush order", "Late supplier", "Short shifts"];
