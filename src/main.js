import { bindEnquete } from "./enquete/screen.js";
import { createFloorView } from "./floor/view.js";
import { applyField, bindEvents } from "./ui/actions.js";
import { initChaos } from "./ui/chaos.js";
import { renderDesk, showLine } from "./ui/desk.js";
import { onFloorPick, toast } from "./ui/dialogs.js";
import { byId } from "./ui/dom.js";
import { bindFeel } from "./ui/feel.js";
import { renderHeader } from "./ui/header.js";
import { renderTimeline } from "./ui/playback.js";
import { dragSetting, initSetup, placeSetup, showSetup } from "./ui/setup.js";
import { initTycoon } from "./ui/tycoon.js";
import { initTips } from "./ui/tips.js";
import { loadSession, manualNow, recompute, setAside, startFresh, state } from "./ui/state.js";

let readable = loadSession();
try {
  recompute();
} catch {
  readable = false;
  setAside();
  startFresh(); // a session this version can no longer run
}
state.now = state.run.des.at(state.time);
bindFeel();
initSetup();
bindEvents();
renderDesk();
renderHeader();
renderTimeline();
initTips();
initChaos();
initTycoon();
bindEnquete();
if (!readable) {
  toast("Your last game could not be read, so this is a new one.");
}
requestAnimationFrame(async () => {
  state.floorView = await createFloorView(byId("factory"), onFloorPick, {
    onSet: (key, way) => dragSetting(key, way, applyField),
    onPlace: placeSetup,
  });
  state.floorView.update(state.run, state.now, manualNow());
  state.floorView.show(!state.view && byId("enquete").hidden);
  showLine();
  showSetup();
});
