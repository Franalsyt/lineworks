// How the camera of both renderers fits the plant to the screen and zooms.
const [FARTHEST, NEAREST] = [0.6, 3.8]; // from a focused machine four steps of the wheel fit
export const START = { yaw: 0.55, pitch: 0.565, zoomLevel: 1, panX: 0, panY: 0 };

/** Pixels per metre and the middle of the plant on the screen, for a rotation from viewMatrix. */
export function frameOf({ zoomLevel, panX, panY }, view, width, height) {
  const spanX = 17.8 * Math.abs(view[0]) + 10.65 * Math.abs(view[2]);
  const spanY = 17 * Math.abs(view[3]) + 10 * Math.abs(view[5]) + 2.25 * view[4];
  const scale = zoomLevel * Math.min(width / (spanX + 0.75), height / (spanY + 0.85));
  return { scale, centreX: width * 0.5 + panX, centreY: height * 0.505 + 1.07 * scale + panY };
}

/** The camera after a zoom. What is at the point x, y stays there; without a point the pan stays. */
export function zoomed(camera, factor, view, width, height, x, y) {
  const zoomLevel = Math.max(FARTHEST, Math.min(NEAREST, camera.zoomLevel * factor));
  if (x == null) {
    return { ...camera, zoomLevel };
  }
  const { scale, centreX, centreY } = frameOf(camera, view, width, height);
  const change = zoomLevel / camera.zoomLevel;
  return {
    ...camera,
    zoomLevel,
    panX: x - (x - centreX) * change - width * 0.5,
    panY: y - (y - centreY) * change - height * 0.505 - 1.07 * scale * change,
  };
}
