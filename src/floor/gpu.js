// Draws the plant on the graphics card: WebGPU, or WebGL 2 where a browser has no WebGPU.
import {
  BufferAttribute,
  BufferGeometry,
  DepthTexture,
  DirectionalLight,
  DynamicDrawUsage,
  FloatType,
  InstancedMesh,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  MeshBasicNodeMaterial,
  NearestFilter,
  OrthographicCamera,
  QuadMesh,
  Raycaster,
  RenderTarget,
  Scene,
  Vector2,
  Vector3,
  WebGPURenderer,
} from "three/webgpu";
import {
  Fn,
  attribute,
  normalWorld,
  screenUV,
  shadow,
  texture,
  uniform,
  uniformArray,
  vec3,
  vec4,
} from "three/tsl";
import { START, frameOf, outlineOf, zoomed } from "./camera.js";
import { placement } from "./mesh.js";
import { viewMatrix } from "./raster.js";

const FAR = 80;
const CAPACITY = 96; // most copies of one model at a time
const SUN = new Vector3(...viewMatrix(-0.955, 1.03).slice(6)); // the same sun as the first renderer
const AO_SAMPLES = 24;

function geometryOf({ p, n, c }, colors = c) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(p, 3));
  geometry.setAttribute("normal", new BufferAttribute(n, 3));
  geometry.setAttribute(
    "tint",
    new BufferAttribute(
      colors.map((value) => value / 255),
      3,
    ),
  );
  return geometry;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render/i;

/** Some computers only pretend to have a graphics card, which is slower than our own renderer. */
function isSoftware({ isWebGPUBackend, device, gl }) {
  if (isWebGPUBackend) {
    const { adapterInfo: info = {} } = device;
    return Boolean(info.isFallbackAdapter) || SOFTWARE.test(info.architecture + " " + info.description);
  }
  const names = gl.getExtension("WEBGL_debug_renderer_info");
  return SOFTWARE.test(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

/**
 * `scenery` is the fixed plant. `onLost` is called if the graphics card is taken away.
 * `forceWebGL` skips WebGPU; `allowSoftware` accepts a pretend graphics card (for tests).
 */
export async function createGpuRenderer(canvas, scenery, onLost, { forceWebGL, allowSoftware }) {
  const outlineEl = canvas.parentElement.querySelector(".shadow");
  const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL });
  await renderer.init();
  const { backend } = renderer;
  if (isSoftware(backend) && !allowSoftware) {
    throw Error("This browser has no real graphics card.");
  }
  if (backend.isWebGPUBackend) {
    backend.device.lost.then(onLost); // whatever the reason: the library ignores some
  } else {
    canvas.addEventListener("webglcontextlost", onLost);
  }
  // Colours are painted into the model as they should appear, so nothing converts them.
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, FAR);
  camera.matrixAutoUpdate = false;
  const sun = new DirectionalLight();
  sun.castShadow = true;
  sun.position.copy(SUN).multiplyScalar(25);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 5, far: 45 });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2;
  scene.add(sun);
  scene.add(sun.target);

  // Soft darkening where fixed parts meet. Only the camera changes it, so it is drawn once per view.
  const depthTexture = new DepthTexture(1, 1, FloatType);
  depthTexture.minFilter = depthTexture.magFilter = NearestFilter;
  const depthTarget = new RenderTarget(1, 1, { depthTexture });
  const contactTarget = new RenderTarget(1, 1, { depthBuffer: false });
  const texel = uniform(new Vector2());
  const unit = uniform(1); // pixels per metre
  const samples = uniformArray(Array.from({ length: AO_SAMPLES }, () => new Vector3()));
  const contact = Fn(() => {
    const here = texture(depthTexture, screenUV).r;
    const reach = unit.mul(1.5);
    let sum = null;
    for (let k = 0; k < AO_SAMPLES; k++) {
      const sample = samples.element(k);
      const there = texture(depthTexture, screenUV.add(sample.xy.mul(texel))).r;
      const rise = here
        .sub(there)
        .mul(FAR - 1)
        .mul(unit);
      const part = rise
        .mul(sample.z)
        .sub(0.65)
        .clamp(0, 1)
        .mul(rise.div(reach).oneMinus())
        .mul(rise.greaterThan(0).and(rise.lessThanEqual(reach)).select(1, 0));
      sum = sum ? sum.add(part) : part;
    }
    return vec4(vec3(sum.mul(0.018)), 1);
  });
  const contactMaterial = new MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
  contactMaterial.colorNode = contact();
  const contactQuad = new QuadMesh(contactMaterial);

  /** The same shading as in mesh.js, for things that turn. */
  function litTint() {
    const base = attribute("tint", "vec3");
    const normal = normalWorld;
    const light = normal.dot(vec3(-0.47, 0.82, 0.33)).max(0);
    const shade = normal.y.mul(0.135).add(0.845).add(light.mul(0.108)).sub(normal.x.mul(0.055));
    return vec3(
      base.r.mul(shade),
      base.g.mul(shade.mul(0.87).add(0.13)),
      base.b.mul(shade.mul(0.72).add(0.28)),
    ).add(
      light
        .mul(vec3(9, 7, 3))
        .sub(vec3(5, 4, 2))
        .div(255),
    );
  }
  function paint(withContact) {
    const material = new MeshBasicNodeMaterial();
    const shaded = shadow(sun, sun.shadow).oneMinus();
    const tone = shaded.mul(0.135).oneMinus();
    const depth = withContact ? texture(contactTarget.texture, screenUV).r : 0;
    const red = tone.sub(depth);
    material.colorNode = (withContact ? attribute("tint", "vec3") : litTint()).mul(
      vec3(red, red.add(shaded.mul(0.016)), red.add(shaded.mul(0.04))),
    );
    return material;
  }
  const plain = new MeshBasicNodeMaterial();
  const main = new Mesh(geometryOf(scenery), paint(true));
  main.castShadow = main.receiveShadow = true;
  scene.add(main);
  const movingMaterial = paint(false);

  /** One instanced mesh per model; `picks` says what each copy stands for. */
  const copies = new Map();
  function copiesOf(model) {
    if (!copies.has(model)) {
      const mesh = new InstancedMesh(geometryOf(model, model.paint), movingMaterial, CAPACITY);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      scene.add(mesh);
      copies.set(model, { mesh, picks: [] });
    }
    return copies.get(model);
  }

  let yaw;
  let pitch;
  let zoomLevel;
  let panX;
  let panY;
  let view;
  let scale;
  let centreX;
  let centreY;
  let viewWidth = 0;
  let viewHeight = 0;
  let dirty = true;
  let fit = null; // how the camera frames the scenery, see camera.js
  const geometries = new Map([[scenery, main.geometry]]);
  /** Another plant to stand still in the background. */
  function setScenery(next, nextFit = null) {
    scenery = next;
    fit = nextFit;
    if (!geometries.has(next)) {
      geometries.set(next, geometryOf(next));
    }
    main.geometry = geometries.get(next);
    const { reach, sunX, sunZ } = fit ?? { reach: 11, sunX: 0, sunZ: 0 };
    sun.target.position.set(sunX, 0, sunZ);
    sun.position.copy(SUN).multiplyScalar(25).add(sun.target.position);
    const far = fit ? 60 : 45;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, far });
    sun.shadow.camera.updateProjectionMatrix();
    dirty = true;
  }
  function home() {
    ({ yaw, pitch, zoomLevel, panX, panY } = START);
    dirty = true;
  }
  home();

  function project(x, y, z) {
    return [
      centreX + scale * (view[0] * x + view[2] * z),
      centreY - scale * (view[3] * x + view[4] * y + view[5] * z),
    ];
  }

  function resize() {
    viewWidth = canvas.clientWidth;
    viewHeight = canvas.clientHeight;
    if (!viewWidth || !viewHeight) {
      return;
    }
    const ratio = Math.min(2, devicePixelRatio);
    renderer.setPixelRatio(ratio);
    renderer.setSize(viewWidth, viewHeight, false);
    const { x, y } = renderer.getDrawingBufferSize(new Vector2());
    depthTarget.setSize(x, y);
    contactTarget.setSize(x, y);
    texel.value.set(1 / x, 1 / y);
    dirty = true;
  }

  /** Moves the camera and redraws what depends on it. */
  function render() {
    if (!viewWidth || !viewHeight) {
      resize();
    }
    if (!dirty || !viewWidth || !viewHeight) {
      return;
    }
    dirty = false;
    view = viewMatrix(yaw, pitch);
    ({ scale, centreX, centreY } = frameOf({ zoomLevel, panX, panY }, view, viewWidth, viewHeight, fit));
    const [right, up, back] = [0, 3, 6].map((k) => new Vector3(view[k], view[k + 1], view[k + 2]));
    camera.matrix.makeBasis(right, up, back).setPosition(back.clone().multiplyScalar(FAR / 2));
    camera.matrixWorldNeedsUpdate = true;
    camera.left = -centreX / scale;
    camera.right = (viewWidth - centreX) / scale;
    camera.top = centreY / scale;
    camera.bottom = (centreY - viewHeight) / scale;
    camera.updateProjectionMatrix();

    unit.value = scale * renderer.getPixelRatio();
    samples.array.forEach((sample, k) => {
      const radius = Math.max(1, unit.value * (0.02 + 0.48 * ((k + 1) / AO_SAMPLES) ** 2));
      const angle = k * 2.399;
      sample.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 1 / radius);
    });
    for (const { mesh } of copies.values()) {
      mesh.visible = false;
    }
    const material = main.material;
    main.material = plain;
    renderer.setRenderTarget(depthTarget);
    renderer.render(scene, camera);
    main.material = material;
    renderer.setRenderTarget(contactTarget);
    contactQuad.render(renderer);
    renderer.setRenderTarget(null);
    for (const { mesh } of copies.values()) {
      mesh.visible = true;
    }
    const outline = outlineOf(fit)
      .map(([x, z]) =>
        project(x, -0.64, z)
          .map((value) => Math.round(value) + "px")
          .join(" "),
      )
      .join(",");
    outlineEl.firstElementChild.style.clipPath = "polygon(" + outline + ")";
  }

  const matrix = new Matrix4();
  /** Draws a frame. Each item is [model, x, y, z, what a click finds, stretch, turn]. */
  function animate(moving, stored = []) {
    if (!view) {
      return;
    }
    for (const entry of copies.values()) {
      entry.picks.length = 0;
    }
    for (const list of [moving, stored]) {
      for (const item of list) {
        const { mesh, picks } = copiesOf(item[0]);
        if (picks.length < CAPACITY) {
          mesh.setMatrixAt(picks.length, placement(matrix, item));
          picks.push(item[4]);
        }
      }
    }
    for (const { mesh, picks } of copies.values()) {
      mesh.count = picks.length;
      mesh.visible = picks.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null; // clicks look for the copies where they are now
    }
    renderer.render(scene, camera);
  }

  const ray = new Raycaster();
  function pick(x, y) {
    ray.setFromCamera(new Vector2((2 * x) / viewWidth - 1, 1 - (2 * y) / viewHeight), camera);
    const [hit] = ray.intersectObjects([main, ...[...copies.values()].map(({ mesh }) => mesh)], false);
    if (!hit) {
      return 0;
    }
    if (hit.object === main) {
      return scenery.tags[hit.faceIndex];
    }
    return [...copies.values()].find(({ mesh }) => mesh === hit.object).picks[hit.instanceId];
  }

  return {
    name: renderer.backend.isWebGPUBackend ? "WebGPU" : "WebGL",
    pick,
    project,
    render,
    animate,
    setScenery,
    home,
    resize,
    /** Where the camera is; give a view to move it there. */
    camera(next) {
      if (next) {
        ({ yaw, pitch, zoomLevel, panX, panY } = next);
        dirty = true;
      }
      return { yaw, pitch, zoomLevel, panX, panY };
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
