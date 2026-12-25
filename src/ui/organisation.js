// The company, its plant and the storage locations on the screens, with what is in them at the clock.
import { MATERIAL_NAMES, UNITS } from "../engine/catalog.js";
import { COMPANY, LOCATIONS, PLANT, locationText } from "../engine/organisation.js";
import { formatNumber } from "../engine/util.js";
import { button } from "./dom.js";
import { note, sheet, table, tableRow } from "./parts.js";
import { state } from "./state.js";
import { stockByLocation } from "./stock.js";

const HEADS = ["Unrestricted", "In quality", "Of which reserved"];
const RESERVED = "Reserved stock stays unrestricted until it is issued, as in SAP.";

const figures = (m, { unrestricted, quality, reserved }) =>
  [unrestricted, quality, reserved].map((q) =>
    q ? formatNumber(Math.round(q * 10) / 10) + " " + UNITS[m] : "—",
  );

/** For the Data flow view: every storage location of the plant and what is in it. */
export function organisationSheet() {
  const rows = state.config.mats.flatMap((_, m) =>
    stockByLocation(state.run, m, state.time).map((row) => ({ m, ...row })),
  );
  const locations = Object.keys(LOCATIONS).filter((sloc) => rows.some((row) => row.sloc === sloc));
  return sheet(
    "Plant and storage locations",
    `<div class="org"><p><b>Company code ${COMPANY.code}</b> · ${COMPANY.name}<small>A legal company with its own accounts.</small></p>` +
      `<p><b>Plant ${PLANT.code}</b> · ${PLANT.name}<small>A site that plans, makes and stores. MRP runs for one plant.</small></p></div>` +
      locations
        .map(
          (sloc) =>
            `<h4>Storage location ${locationText(sloc)}</h4>` +
            table(
              ["Material", ...HEADS],
              rows
                .filter((row) => row.sloc === sloc)
                .map((row) =>
                  tableRow([
                    button("ledger:" + row.m, MATERIAL_NAMES[row.m], "link"),
                    ...figures(row.m, row),
                  ]),
                ),
            ),
        )
        .join("") +
      note(`Stock at the clock. ${RESERVED} The names of the company and the plant are made up.`),
  );
}

/** For the stock ledger: one material by storage location, as MMBE shows it. */
export function overviewTable(m) {
  const rows = stockByLocation(state.run, m, state.time);
  return (
    note(
      `Company code ${COMPANY.code}, plant ${PLANT.code}. Stock at the clock, as MMBE shows it. ${RESERVED}`,
    ) +
    table(
      ["Storage location", ...HEADS],
      rows.map((row) => tableRow([locationText(row.sloc), ...figures(m, row)])),
    )
  );
}
