// How the camera of both renderers fits the plant to the screen and zooms.
const [FARTHEST, NEAREST] = [0.6, 3.8]; // from a focused machine four steps of the wheel fit
/** A plant with a dock is wider: a little smaller, around another middle; and how far its shadows reach. */
export const SITE_FIT = { size: 0.86, x: 1.5, z: -2.6, reach: 18, sunX: 3, sunZ: -6 };
export const START = { yaw: 0.55, pitch: 0.565, zoomLevel: 1, panX: 0, panY: 0 };

/**
 * Pixels per metre and the middle of the plant on the screen, for a rotation from viewMatrix. `fit` is
 * null, or SITE_FIT for a plant with a dock.
 */
export function frameOf({ zoomLevel, panX, panY }, view, width, height, fit) {
  const spanX = 17.8 * Math.abs(view[0]) + 10.65 * Math.abs(view[2]);
  const spanY = 17 * Math.abs(view[3]) + 10 * Math.abs(view[5]) + 2.25 * view[4];
  const scale = zoomLevel * (fit?.size ?? 1) * Math.min(width / (spanX + 0.75), height / (spanY + 0.85));
  const [asideX, asideY] = asideOf(view, scale, fit);
  return {
    scale,
    centreX: width * 0.5 + panX - asideX,
    centreY: height * 0.505 + 1.07 * scale + panY - asideY,
  };
}
/** How far the middle of the screen is from that of the plant, in pixels. */
const asideOf = (view, scale, fit) =>
  fit ? [scale * (view[0] * fit.x + view[2] * fit.z), -scale * (view[3] * fit.x + view[5] * fit.z)] : [0, 0];

/** The camera after a zoom. What is at the point x, y stays there; without a point the pan stays. */
export function zoomed(camera, factor, view, width, height, x, y, fit) {
  const zoomLevel = Math.max(FARTHEST, Math.min(NEAREST, camera.zoomLevel * factor));
  if (x == null) {
    return { ...camera, zoomLevel };
  }
  const { scale, centreX, centreY } = frameOf(camera, view, width, height, fit);
  const change = zoomLevel / camera.zoomLevel;
  const [asideX, asideY] = asideOf(view, scale * change, fit);
  return {
    ...camera,
    zoomLevel,
    panX: x - (x - centreX) * change - width * 0.5 + asideX,
    panY: y - (y - centreY) * change - height * 0.505 - 1.07 * scale * change + asideY,
  };
}

/** The edge of the floor on the ground, for the soft shadow under it. */
export const outlineOf = (fit) =>
  fit
    ? [
        [-8.35, 4.88],
        [8.35, 4.88],
        [8.35, -0.8],
        [11.4, -0.8],
        [11.4, -5.2],
        [8.6, -5.2],
        [8.8, -14.3],
        [22, -14.3],
        [22, -20.3],
        [-4.5, -20.3],
        [-4.5, -4.88],
        [-8.35, -4.88],
      ]
    : [
        [-8.35, -4.88],
        [8.35, -4.88],
        [8.35, 4.88],
        [-8.35, 4.88],
      ];
