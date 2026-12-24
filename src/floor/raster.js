import { Matrix4 } from "three";
import { START, frameOf, outlineOf, zoomed } from "./camera.js";
import { placement } from "./mesh.js";

// The fallback without a graphics card: triangles are drawn into a 2D canvas by the processor.
export function viewMatrix(yaw, pitch) {
  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);
  return [
    cosYaw,
    0,
    -sinYaw,
    -sinYaw * sinPitch,
    cosPitch,
    -cosYaw * sinPitch,
    sinYaw * cosPitch,
    sinPitch,
    cosYaw * cosPitch,
  ];
}

const ORIGIN = new Matrix4().elements;
export function projectMesh(mesh, view, scale, centreX, centreY, at = ORIGIN) {
  const { p: source, v: target } = mesh;
  for (let k = 0; k < source.length; k += 3) {
    const [sx, sy, sz] = [source[k], source[k + 1], source[k + 2]];
    const x = at[0] * sx + at[4] * sy + at[8] * sz + at[12];
    const y = at[1] * sx + at[5] * sy + at[9] * sz + at[13];
    const z = at[2] * sx + at[6] * sy + at[10] * sz + at[14];
    target[k] = (view[0] * x + view[2] * z) * scale + centreX;
    target[k + 1] = centreY - (view[3] * x + view[4] * y + view[5] * z) * scale;
    target[k + 2] = (view[6] * x + view[7] * y + view[8] * z) * scale;
  }
}

export function rasterize(mesh, { width, height, data, depth, hit }, depthOnly = 0, tag = null) {
  const { v: points, c: colors } = mesh;
  for (let k = 0; k < points.length; k += 9) {
    const x0 = points[k];
    const y0 = points[k + 1];
    const x1 = points[k + 3];
    const y1 = points[k + 4];
    const x2 = points[k + 6];
    const y2 = points[k + 7];
    const ax = x1 - x0;
    const ay = y1 - y0;
    const bx = x2 - x0;
    const by = y2 - y0;
    const area = ax * by - ay * bx;
    if (area >= -1e-5) {
      continue;
    }
    const minX = Math.max(0, Math.ceil(Math.min(x0, x1, x2)));
    const maxX = Math.min(width - 1, Math.floor(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.ceil(Math.min(y0, y1, y2)));
    const maxY = Math.min(height - 1, Math.floor(Math.max(y0, y1, y2)));
    if (minX > maxX || minY > maxY) {
      continue;
    }
    const ux = by / area;
    const uy = -bx / area;
    const vx = -ay / area;
    const vy = ax / area;
    const z0 = points[k + 2];
    const dz1 = points[k + 5] - z0;
    const dz2 = points[k + 8] - z0;
    const r0 = colors[k];
    const g0 = colors[k + 1];
    const b0 = colors[k + 2];
    const dr1 = colors[k + 3] - r0;
    const dg1 = colors[k + 4] - g0;
    const db1 = colors[k + 5] - b0;
    const dr2 = colors[k + 6] - r0;
    const dg2 = colors[k + 7] - g0;
    const db2 = colors[k + 8] - b0;
    for (let y = minY; y <= maxY; y++) {
      let u = (minX - x0) * ux + (y - y0) * uy;
      let v = (minX - x0) * vx + (y - y0) * vy;
      let pixel = y * width + minX;
      for (let x = minX; x <= maxX; x++, pixel++, u += ux, v += vx) {
        if (u < -1e-5 || v < -1e-5 || u + v > 1.00001) {
          continue;
        }
        const z = z0 + dz1 * u + dz2 * v;
        if (z <= depth[pixel]) {
          continue;
        }
        depth[pixel] = z;
        if (depthOnly === 1) {
          continue;
        }
        hit[pixel] = tag ?? mesh.tags[k / 9];
        const at = 4 * pixel;
        data[at] = r0 + dr1 * u + dr2 * v;
        data[at + 1] = g0 + dg1 * u + dg2 * v;
        data[at + 2] = b0 + db1 * u + db2 * v;
        data[at + 3] = 255;
      }
    }
  }
}

export function createRenderer(canvas, scenery) {
  const context = canvas.getContext("2d", { alpha: true });
  const shadow = canvas.parentElement.querySelector(".shadow");
  let yaw;
  let pitch;
  let zoomLevel;
  let panX;
  let panY;
  let view;
  let scale;
  let centreX;
  let centreY;
  let background;
  let frame;
  let layer;
  let layerKey;
  let viewWidth;
  let viewHeight;
  let density;
  let draft;
  let dirty = true;
  let fit = null; // how the camera frames the scenery, see camera.js
  function home() {
    ({ yaw, pitch, zoomLevel, panX, panY } = START);
    dirty = true;
  }
  home();
  const SUN_SIZE = 1400;
  const sunView = viewMatrix(-0.955, 1.03);
  let sunScale;
  let sunCentreX;
  let sunCentreY;
  const sun = {
    width: SUN_SIZE,
    height: SUN_SIZE,
    depth: new Float32Array(SUN_SIZE * SUN_SIZE),
  };
  /** Another plant to stand still in the background. */
  function setScenery(next, nextFit = null) {
    scenery = next;
    fit = nextFit;
    const { reach, sunX, sunZ } = fit ?? { reach: 11, sunX: 0, sunZ: 0 };
    sunScale = SUN_SIZE / (2 * reach);
    sunCentreX = SUN_SIZE / 2 - (sunView[0] * sunX + sunView[2] * sunZ) * sunScale;
    sunCentreY = SUN_SIZE / 2 + (sunView[3] * sunX + sunView[5] * sunZ) * sunScale;
    sun.depth.fill(-1e8);
    projectMesh(scenery, sunView, sunScale, sunCentreX, sunCentreY);
    rasterize(scenery, sun, 1);
    dirty = true;
  }
  setScenery(scenery);
  function shade() {
    const { width, height, data, depth } = background;
    const unit = scale * density;
    const originX = centreX * density;
    const originY = centreY * density;
    const samples = [];
    const sunSpread = [];
    for (let k = 0; k < 16; k++) {
      sunSpread.push(
        Math.round(k * 0.25 * Math.cos(k * 2.4)) + Math.round(k * 0.25 * Math.sin(k * 2.4)) * SUN_SIZE,
      );
    }
    for (let k = 0; k < 24; k++) {
      const radius = Math.max(1, unit * (0.02 + 0.48 * ((k + 1) / 24) ** 2));
      const angle = k * 2.399;
      samples.push([
        Math.round(Math.sin(angle) * radius) * width + Math.round(Math.cos(angle) * radius),
        1 / radius,
        Math.round(Math.cos(angle) * radius),
      ]);
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = y * width + x;
        const z = depth[at];
        if (z < -1000000) {
          continue;
        }
        const px = (x - originX) / unit;
        const py = (originY - y) / unit;
        const pz = z / unit;
        const wx = view[0] * px + view[3] * py + view[6] * pz;
        const wy = view[4] * py + view[7] * pz;
        const wz = view[2] * px + view[5] * py + view[8] * pz;
        const sunX = (sunView[0] * wx + sunView[2] * wz) * sunScale + sunCentreX;
        const sunY = sunCentreY - (sunView[3] * wx + sunView[4] * wy + sunView[5] * wz) * sunScale;
        const sunZ = (sunView[6] * wx + sunView[7] * wy + sunView[8] * wz) * sunScale;
        let shadowed = 0;
        let occluded = 0;
        const inSun = !fit || (sunX > 9 && sunY > 9 && sunX < SUN_SIZE - 9 && sunY < SUN_SIZE - 9);
        if (draft) {
          shadowed = inSun && sun.depth[Math.round(sunX) + Math.round(sunY) * SUN_SIZE] > sunZ + 2 ? 1 : 0;
        } else {
          const sunAt = Math.round(sunX) + Math.round(sunY) * SUN_SIZE;
          for (let k = 0; inSun && k < 16; k++) {
            const reach = k * 0.25;
            if (sun.depth[sunAt + sunSpread[k]] - sunZ > 1.3 + reach * 1.05) {
              shadowed += 1 / 16;
            }
          }
          for (let k = 0; k < 24; k++) {
            const sampleX = x + samples[k][2];
            if (sampleX < 0 || sampleX >= width) {
              continue;
            }
            const rise = depth[at + samples[k][0]] - z;
            if (rise > 0 && rise <= unit * 1.5) {
              occluded += Math.min(1, Math.max(0, rise * samples[k][1] - 0.65)) * (1 - rise / (unit * 1.5));
            }
          }
        }
        const tone = 1 - shadowed * 0.135 - occluded * 0.018;
        const pixel = at * 4;
        data[pixel] *= tone;
        data[pixel + 1] *= tone + 0.016 * shadowed;
        data[pixel + 2] *= tone + 0.04 * shadowed;
      }
    }
  }
  function project(x, y, z) {
    return [
      centreX + scale * (view[0] * x + view[2] * z),
      centreY - scale * (view[3] * x + view[4] * y + view[5] * z),
    ];
  }
  function render(quick = false) {
    if (!dirty && draft === quick) {
      return;
    }
    draft = quick;
    dirty = false;
    viewWidth = canvas.clientWidth;
    viewHeight = canvas.clientHeight;
    if (!viewWidth || !viewHeight) {
      return;
    }
    density = draft
      ? Math.min(1, 700 / viewWidth)
      : Math.min(2.25, Math.sqrt(1830000 / (viewWidth * viewHeight)));
    const width = (canvas.width = Math.round(viewWidth * density));
    const height = (canvas.height = Math.round(viewHeight * density));
    view = viewMatrix(yaw, pitch);
    ({ scale, centreX, centreY } = frameOf({ zoomLevel, panX, panY }, view, viewWidth, viewHeight, fit));
    layer = null;
    layerKey = null;
    background = {
      width,
      height,
      hit: new Uint16Array(width * height),
      data: new Uint8ClampedArray(width * height * 4),
      depth: new Float32Array(width * height).fill(-1e8),
    };
    projectMesh(scenery, view, scale * density, centreX * density, centreY * density);
    rasterize(scenery, background);
    shade();
    const image = context.createImageData(width, height);
    frame = {
      width,
      height,
      hit: new Uint16Array(width * height),
      data: image.data,
      image,
      depth: new Float32Array(width * height),
    };
    const outline = outlineOf(fit)
      .map(([x, z]) =>
        project(x, -0.64, z)
          .map((value) => Math.round(value) + "px")
          .join(" "),
      )
      .join(",");
    shadow.firstElementChild.style.clipPath = "polygon(" + outline + ")";
  }
  const ids = new WeakMap(); // two models can have the same size, so each gets a number
  let count = 0;
  const idOf = (model) => {
    if (!ids.has(model)) {
      ids.set(model, count++);
    }
    return ids.get(model);
  };
  const matrix = new Matrix4();
  function drawItem(item, target) {
    const { elements } = placement(matrix, item);
    projectMesh(item[0], view, scale * density, centreX * density, centreY * density, elements);
    rasterize(item[0], target, 0, item[4]);
  }
  function animate(moving, stored = []) {
    if (!frame) {
      return;
    }
    const key = stored
      .map(([model, x, y, z, pick, stretch, turn]) => [idOf(model), x, y, z, pick, stretch, turn])
      .join(";");
    if (layerKey !== key) {
      if (layer) {
        layer.data.set(background.data);
        layer.depth.set(background.depth);
        layer.hit.set(background.hit);
      } else {
        layer = {
          width: background.width,
          height: background.height,
          data: background.data.slice(),
          depth: background.depth.slice(),
          hit: background.hit.slice(),
        };
      }
      for (const item of stored) {
        drawItem(item, layer);
      }
      layerKey = key;
    }
    frame.data.set(layer.data);
    frame.depth.set(layer.depth);
    frame.hit.set(layer.hit);
    for (const item of moving) {
      drawItem(item, frame);
    }
    context.putImageData(frame.image, 0, 0);
  }
  return {
    pick(x, y) {
      return frame?.hit[Math.floor(y * density) * frame.width + Math.floor(x * density)] || 0;
    },
    project,
    render,
    animate,
    setScenery,
    home,
    /** Where the camera is; give a view to move it there. */
    camera(next) {
      if (next) {
        ({ yaw, pitch, zoomLevel, panX, panY } = next);
        dirty = true;
      }
      return { yaw, pitch, zoomLevel, panX, panY };
    },
    resize() {
      dirty = true;
    },
    /** With a point of the screen, what is there stays there. */
    zoom(factor, x, y) {
      const before = { zoomLevel, panX, panY };
      const turned = viewMatrix(yaw, pitch);
      ({ zoomLevel, panX, panY } = zoomed(before, factor, turned, viewWidth, viewHeight, x, y, fit));
      dirty = true;
    },
    drag(dx, dy, pan) {
      if (pan) {
        panX += dx;
        panY += dy;
      } else {
        yaw += dx * 0.009;
        pitch = Math.max(0.24, Math.min(1.33, pitch + dy * 0.007));
      }
      dirty = true;
    },
  };
}
