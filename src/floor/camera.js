// How the camera of both renderers fits the plant to the screen and zooms.
import { DOOR_OUT, DOOR_SILL, FLOOR } from "./places.js";

const [FARTHEST, NEAREST] = [0.6, 3.8]; // from a focused machine four steps of the wheel fit
/**
 * How the plant lies in the picture: its size against the whole screen, the middle of what is shown, and how far
 * its shadows reach. One with a dock is wider.
 */
export const PLANT_FIT = { size: 0.97, x: 0.2, z: -0.35, reach: 14, sunX: 0.2, sunZ: -2 };
export const SITE_FIT = { size: 0.82, x: 1.9, z: -3.8, reach: 19, sunX: 5, sunZ: -8 };
export const START = { yaw: 0.55, pitch: 0.565, zoomLevel: 1, panX: 0, panY: 0 };

/**
 * Pixels per metre and the middle of the plant on the screen, for a rotation from viewMatrix. `fit` is
 * PLANT_FIT, or SITE_FIT for a plant with a dock.
 */
export function frameOf({ zoomLevel, panX, panY }, view, width, height, fit = PLANT_FIT) {
  const spanX = 20.2 * Math.abs(view[0]) + 12.2 * Math.abs(view[2]);
  const spanY = 19.8 * Math.abs(view[3]) + 11.8 * Math.abs(view[5]) + 2.25 * view[4];
  const scale = zoomLevel * fit.size * Math.min(width / (spanX + 0.75), height / (spanY + 0.85));
  const [asideX, asideY] = asideOf(view, scale, fit);
  return {
    scale,
    centreX: width * 0.5 + panX - asideX,
    centreY: height * 0.505 + 1.07 * scale + panY - asideY,
  };
}
/** How far the middle of the screen is from that of the plant, in pixels. */
const asideOf = (view, scale, fit) => [
  scale * (view[0] * fit.x + view[2] * fit.z),
  -scale * (view[3] * fit.x + view[5] * fit.z),
];

/** The camera after a zoom. What is at the point x, y stays there; without a point the pan stays. */
export function zoomed(camera, factor, view, width, height, x, y, fit = PLANT_FIT) {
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
export function outlineOf(fit) {
  const [x0, x1, z0, z1] = [FLOOR.x0 + 0.15, FLOOR.x1 - 0.15, FLOOR.z0 + 0.12, FLOOR.z1 - 0.12];
  if (fit !== SITE_FIT) {
    return [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ];
  }
  const [east, far, road] = [DOOR_OUT + 3.2, DOOR_SILL - 10.4, DOOR_SILL - 4.4];
  return [
    [x0, z1],
    [x1, z1],
    [x1, z0],
    [DOOR_OUT + 2.5, z0],
    [east - 0.1, road],
    [25, road],
    [25, far],
    [DOOR_OUT - 10.2, far],
    [DOOR_OUT - 10.2, z0],
    [x0, z0],
  ];
}
