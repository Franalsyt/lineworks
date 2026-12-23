import { createFloorView } from "./floor/view.js";
import { bindEvents } from "./ui/actions.js";
import { renderDesk } from "./ui/desk.js";
import { onFloorPick } from "./ui/dialogs.js";
import { byId } from "./ui/dom.js";
import { renderHeader } from "./ui/header.js";
import { renderTimeline } from "./ui/playback.js";
import { loadSession, manualNow, recompute, startFresh, state } from "./ui/state.js";

loadSession();
try {
  recompute();
} catch {
  startFresh(); // a session this version can no longer run
}
state.now = state.run.des.at(state.time);
bindEvents();
renderDesk();
renderHeader();
renderTimeline();
requestAnimationFrame(async () => {
  state.floorView = await createFloorView(byId("factory"), onFloorPick);
  state.floorView.update(state.run, state.now, manualNow());
  state.floorView.show(!state.view);
});
