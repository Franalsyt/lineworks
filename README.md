# Lineworks

A citrus bottling plant you plan with MRP (material requirements planning), then watch run in 3D, second by second, over 28 days.

![The factory floor with the planning desk](docs/screenshot.jpg)

## Try it

Download [`dist/Lineworks.html`](dist/Lineworks.html) and open it in a browser. It is one file and works offline.

## Change it

Needs Node 20 or later.

```bash
npm install
```

```bash
npm run build
```

```bash
npm test
```

`npm run build` writes `dist/Lineworks.html`. Commit it together with your source change.

## What is where

| Path | Content |
| --- | --- |
| `src/engine/simulate.js` | Start here. The factory, second by second, and the two ways in: `simulate` (automatic, as the original) and `runFactory` (with the player's decisions) |
| `src/engine/planning.js` | MRP, order numbers, placing and releasing, replanning |
| `src/engine/links.js` | Which demand each order is for |
| `src/engine/catalog.js` | The materials and their rules. Another product is another row |
| `src/floor/` | The 3D plant. It only draws what the engine reports. `boards.js` decides which order cards stand on the boards and their colour. `motion.js` turns engine events into the movements of the robot, the forklift and the workers. It uses WebGPU, else WebGL (`gpu.js`), else the processor (`raster.js`). Open the page with `#fps` to see which one runs and how fast. |
| `src/ui/` | Planning desk, timeline, reports, dialogs. Shared values live in `state.js`. |
| `test/` | Worked example, stock rules, comparison with the original, the Stage 1 rules (`release.test.js`, `release-edge.test.js`) and save files |
| `reference/Lineworks-original.html` | The original app, kept unchanged |
| `docs/Lineworks-Factory-Plan.pdf` | The six-stage plan for what comes next |

## Where the source comes from

The original readable source was lost; only the minified app remained. The code in `src/` was recovered from it: the logic is the original, the names and file layout are new. `test/parity.test.js` checks that both engines give the same results. Set `PARITY_RUNS=300` for a longer check.

## How a run works

A run is its opening data plus a list of timed decisions: place, move, reject or replan. The engine replays them, and a decision acts after everything else that happens at its time. So a replan at 10:00 cannot change what happened before 10:00. A checkpoint is the list so far, with a fingerprint of the factory state to prove that restoring gives back the same state.

Order numbers read `PK420-D09-1`: material, due day, rank on that day. They do not depend on other orders. A proposal that moves to another day gets a new number; an order that is placed, released or fixed keeps its own.

## Status

Stage 1 of the plan, "Plan and release", is built. Stage 2, "Plan the mix", has begun: forecast consumption windows work. The second product, shared materials, recipe versions, master schedule and data imports do not exist yet. Known limits:

- There is one finished product. The material table is ready for more, but the screens and the 3D plant still assume the current six materials.
- Each decision runs the 28 days again. That takes about 0.3 s on the standard scenario and a few seconds on the heaviest plants.
- Changing the engine can make old checkpoints rebuild a different state. The app then refuses to restore them.
- Opening stock and store capacities only change with a run from day 1.
- A replan can cancel a shipment whose truck is already at the dock. The truck then also disappears from the 15 minutes before the replan. Stock, machines and movements before it do not change.
- Changing a fixed line that is already placed, even its price, makes it a new proposal. By hand, it must be placed again.

## Licences

Third-party notices are in [`THIRD_PARTY_NOTICES`](THIRD_PARTY_NOTICES). No licence has been chosen for Lineworks itself.
