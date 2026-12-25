// Master data filed as SAP files it: every record can be shown, and every value leads to its setting.
import assert from "node:assert/strict";
import { test } from "node:test";
import { COST_CENTERS } from "../src/engine/organisation.js";
import { materialType } from "../src/engine/catalog.js";
import { activityPrices } from "../src/engine/costs.js";
import { RECORDS, recordViews, recordsOf } from "../src/engine/masterdata.js";
import { prepareConfig } from "../src/engine/prepare.js";
import { createScenario } from "../src/engine/scenarios.js";
import { TERMS } from "../src/ui/glossary.js";

const plant = (scene, change = () => {}) => {
  const config = prepareConfig(createScenario(scene));
  change(config);
  return config;
};
const cellsOf = ({ fields, rows }) => fields ?? rows.flat();
/** Settings that a plan has only once they are used. */
const OPTIONAL = /\.(fence|early|least|most|round|back|ahead|anyVersion)$/;

test("every record of every scenario can be shown, with values and known tables", () => {
  for (let scene = 0; scene < 10; scene++) {
    const config = plant(scene);
    for (const kind of Object.keys(RECORDS)) {
      const list = recordsOf(config, kind);
      assert.ok(list.length, `scene ${scene}: ${kind}`);
      assert.equal(new Set(list.map(([id]) => id)).size, list.length, kind);
      for (const [id, name] of list) {
        const what = `scene ${scene}, ${kind} ${id} (${name})`;
        const views = recordViews(config, kind, id);
        assert.ok(views.length, what);
        for (const view of views) {
          assert.ok(view.name && cellsOf(view).length + (view.empty ? 1 : 0), `${what}: ${view.name}`);
          for (const { label, value, field, at } of cellsOf(view)) {
            assert.ok(value && !/undefined|NaN|null|\[object/.test(value), `${what}: ${label} is ${value}`);
            assert.ok(!field || /^[A-Z][A-Z0-9]{3,5}(-[A-Z0-9_]+)?$/.test(field), `${what}: ${field}`);
            if (at) {
              const found = at.split(".").reduce((node, key) => node?.[key], config);
              assert.ok(found !== undefined || OPTIONAL.test(at), `${what}: ${label} leads to ${at}`);
            }
          }
          view.rows?.forEach((row) => assert.equal(row.length, view.heads.length, what));
        }
      }
    }
  }
});

test("the transactions of master data are explained", () => {
  for (const { code } of Object.values(RECORDS)) {
    assert.ok(TERMS.has(code), code);
  }
});

const valueOf = (config, kind, id, label) =>
  recordViews(config, kind, id)
    .flatMap(cellsOf)
    .find((entry) => entry.label === label)?.value;

test("a record shows the settings in force, and only those that are used", () => {
  const fixed = plant(0, ({ mats }) => Object.assign(mats[0], { lot: "FX", size: 240, fence: 3 }));
  const of = (label, config = fixed) => valueOf(config, "material", "0", label);
  assert.equal(of("Lot size"), "FX · Fixed");
  assert.equal(of("Fixed lot size"), "240 packs");
  assert.equal(of("Minimum lot size"), undefined);
  assert.match(of("MRP type"), /^P1/, "with a time fence");
  assert.match(of("MRP type", plant(0)), /^PD/);
  const level = plant(0, ({ mats }) => Object.assign(mats[0], { mrp: "VB", rop: 90 }));
  assert.equal(of("Reorder point", level), "90 packs");
  assert.equal(of("Safety stock", level), undefined, "the reorder level replaces it");
  assert.equal(valueOf(plant(0), "material", "3", "Planned delivery time"), "4 days");
  assert.equal(valueOf(plant(0), "material", "3", "In-house production time"), undefined, "it is bought");
});

test("a material shows its price control, and a cost estimate shows both prices", () => {
  const config = plant(0, ({ mats }) => (mats[3].vendors[0].price = 4.8));
  const before = plant(0);
  const of = (kind, id, label) =>
    recordViews(config, kind, id, before)
      .flatMap(cellsOf)
      .find((entry) => entry.label === label);
  assert.equal(of("material", "0", "Valuation class").value, "7920 · Finished products");
  assert.equal(of("material", "0", "Standard price").value, "€3.08 / pack", "the price the month began with");
  assert.equal(of("material", "3", "Moving average price, day 1").at, "mats.3.vendors.0.price");
  assert.equal(of("material", "3", "Standard price"), undefined);
  assert.equal(of("estimate", "0", "This estimate").value, "€4.88");
  assert.equal(of("estimate", "0", "Standard price in the books").value, "€3.08");
  assert.ok(!recordsOf(config, "estimate").some(([id]) => id === "3"), "a bought material has no recipe");
  const items = recordViews(plant(9), "estimate", "0").at(-1);
  assert.deepEqual(
    items.rows.map(([, category]) => category.value[0]),
    ["M", "M", "E", "E"],
  );
});

test("material types: what is sold, made on the way, bought to use up, bought to pack", () => {
  const types = [0, 1, 2, 3, 4, 5].map(materialType);
  assert.deepEqual(types, ["FERT", "HALB", "HALB", "ROH", "VERP", "VERP"]);
});

test("a production version names its BOM and recipe, and says if MRP may choose it", () => {
  const config = plant(0, ({ mats }) => {
    mats[1].anyVersion = true;
    mats[2].version = 1;
  });
  const of = (id, label) => valueOf(config, "version", id, label);
  assert.deepEqual([of("1-0", "Version"), of("1-1", "Version")], ["0001", "0002"]);
  assert.deepEqual([of("1-1", "Alternative BOM"), of("1-1", "Recipe")], ["02", "2"]);
  assert.equal(of("1-1", "Use in planning"), "MRP may choose it");
  assert.deepEqual([of("2-0", "Use in planning"), of("2-1", "Use in planning")], ["Not in use", "Chosen"]);
  // A value of the version that is not on the desk leads to the choice of the version.
  const at = (id) => recordViews(config, "bom", id)[1].rows[0][3].at;
  assert.equal(at("2-1"), "mats.2.versions.1.bom.0.q");
  assert.equal(at("2-0"), "mats.2.version");
});

test("a medicine is made by a master recipe, in phases on resources", () => {
  const config = plant(5);
  const [header, steps] = recordViews(config, "recipe", "0-0");
  assert.equal(header.fields.find(({ label }) => label === "Task list type").value, "2 · Master recipe");
  assert.deepEqual(
    steps.rows.map((row) => row.slice(0, 3).map(({ value }) => value)),
    [
      ["0010 / 0011", "PACK01", "PI01"],
      ["0010 / 0011, alternative", "HAND01", "PI01"],
    ],
  );
  assert.equal(valueOf(config, "resource", "1", "Resource"), "FILL01");
  config.mats[0].versions[0].ops.push({ ...config.mats[0].versions[0].ops[0], alt: undefined });
  const [, more] = recordViews(config, "recipe", "0-0");
  assert.equal(more.rows.at(-1)[0].value, "0020 / 0021");
});

test("cost centers have a price per hour only where the plant counts money", () => {
  const prices = (config) =>
    recordViews(config, "center", "4200").find(({ name }) => name === "Activity types");
  assert.equal(prices(plant(0)), undefined);
  const site = plant(9);
  const { labor, energy } = activityPrices(site, 1);
  assert.equal(labor, site.plant.needs[1] * site.site.rates.wage);
  assert.ok(energy > 0);
  assert.equal(prices(site).rows.length, 2);
  assert.equal(recordsOf(site, "center").length, Object.keys(COST_CENTERS).length);
  assert.equal(recordsOf(plant(0), "center").length, 3, "one per line");
});

test("suppliers, customers and quotas follow the settings", () => {
  const split = plant(9, ({ mats }) => Object.assign(mats[3], { allocation: "Split", quota: 70 }));
  const quota = recordViews(split, "source", "3").find(({ name }) => name === "Quota arrangement");
  assert.deepEqual(
    quota.rows.map(([, share]) => share.value),
    ["70%", "30%"],
  );
  assert.equal(recordViews(plant(9), "source", "3").length, 1, "no quota without a split");
  assert.equal(recordsOf(split, "partner").length, 5, "two suppliers and three customers");
  assert.equal(recordsOf(plant(0), "partner").length, 3, "one customer without a name");
  assert.match(valueOf(split, "partner", "1000001", "Price, Antibiotic pack"), /^€\d/);
});
