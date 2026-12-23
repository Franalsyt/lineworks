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
| `src/engine/` | Planning and factory simulation. No screen code, so it runs in plain Node. Start with `simulate.js`. |
| `src/floor/` | The 3D plant and its renderer. It only draws what the engine reports. |
| `src/ui/` | Planning desk, timeline, reports, dialogs. Shared values live in `state.js`. |
| `test/` | Worked example, stock rules, and comparison with the original |
| `reference/Lineworks-original.html` | The original app, kept unchanged |
| `docs/Lineworks-Factory-Plan.pdf` | The six-stage plan for what comes next |

## Where the source comes from

The original readable source was lost; only the minified app remained. The code in `src/` was recovered from it: the logic is the original, the names and file layout are new. `test/parity.test.js` checks that both engines give the same results. Set `PARITY_RUNS=300` for a longer check.

## Status

The app is the starting point of the plan. None of the six stages is built yet. Known limits of the engine:

- It always simulates from day 1, so it cannot replan at 10:00 and keep the morning fixed.
- Order numbers change when demand changes.
- Every proposal is released automatically.
- There is only one finished product.

## Licences

Third-party notices are in [`THIRD_PARTY_NOTICES`](THIRD_PARTY_NOTICES). No licence has been chosen for Lineworks itself.
