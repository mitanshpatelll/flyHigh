import {
  mergeGeometries,
  mergeVertices,
} from "three/addons/utils/BufferGeometryUtils.js";
import * as THREE from "three/webgpu";

// A business jet made only from code. Sizes are in real meters, then shrunk to
// fit the game. The nose points to +Z, up is +Y and the left wing is +X.
const SCALE = 0.8 / 26;
const GEAR_SECONDS = 3.5; // time to open or close the landing gear
const WHEELS_Y = -3.17; // bottom of the tires, in meters

const WHITE = 0xc6cbd1;
const NAVY = 0x14284b;
const GOLD = 0xb8924a;
const GLASS = 0x10181f;
const LINE = 0x7d848c; // panel gaps
const STEEL = 0xc9ced4;
const DARK = 0x15171a;

const { lerp, clamp, smoothstep } = THREE.MathUtils;
const PI = Math.PI;
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------- Geometry helpers ----------

type Surface = (u: number, v: number) => THREE.Vector3;

// Turns a surface function (u and v go from 0 to 1) into a mesh shape
function patch(fn: Surface, nu: number, nv: number, weld = false) {
  const points: THREE.Vector3[] = [];
  const index: number[] = [];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      points.push(fn(i / nu, j / nv));
      if (i === nu || j === nv) continue;
      const a = i * (nv + 1) + j;
      const b = a + nv + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  let geometry = new THREE.BufferGeometry().setFromPoints(points);
  geometry.setIndex(index);
  if (weld) geometry = mergeVertices(geometry); // smooth over the seam
  geometry.computeVertexNormals();
  return geometry;
}

// Copies a part to the other side of the plane
function mirror(geometry: THREE.BufferGeometry) {
  const copy = geometry.clone().scale(-1, 1, 1);
  const index = copy.index!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  return copy;
}

// A round shape around the Z axis, from [radius, z] pairs
function turned(profile: [number, number][], segments = 32) {
  return new THREE.LatheGeometry(
    profile.map(([r, z]) => new THREE.Vector2(r, z)),
    segments,
  ).rotateX(PI / 2);
}

// A rod between two points
function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number) {
  const dir = b.clone().sub(a);
  const turn = new THREE.Quaternion().setFromUnitVectors(
    vec(0, 1, 0),
    dir.clone().normalize(),
  );
  return new THREE.CylinderGeometry(radius, radius, dir.length(), 12)
    .applyQuaternion(turn)
    .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

function blob(x: number, y: number, z: number, w: number, h: number, d: number) {
  return new THREE.SphereGeometry(1, 16, 12).scale(w, h, d).translate(x, y, z);
}

// ---------- Materials ----------

// A small painted sky, so the paint and metal have something to reflect
function createSkyReflection() {
  const w = 128;
  const h = 64;
  const data = new Uint8Array(w * h * 4);
  const color = new THREE.Color();
  const ground = new THREE.Color(0x66735f);
  const horizon = new THREE.Color(0xf2f7fb);
  const sky = new THREE.Color(0x6fa3d4);
  for (let y = 0; y < h; y++) {
    const up = (y / (h - 1)) * 2 - 1; // -1 is straight down, 1 is straight up
    if (up < 0) color.lerpColors(horizon, ground, smoothstep(-up, 0, 0.12));
    else color.lerpColors(horizon, sky, smoothstep(up, 0, 0.7));
    const rgb = color.getHex();
    for (let x = 0; x < w; x++) {
      data.set([rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255], (y * w + x) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, w, h);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function createMaterials() {
  const envMap = createSkyReflection();
  const make = (roughness: number, metalness: number, envMapIntensity: number) =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness,
      metalness,
      envMap,
      envMapIntensity,
    });
  return {
    gloss: make(0.28, 0.05, 0.3), // paint and glass
    metal: make(0.3, 0.85, 1),
    matte: make(0.85, 0, 0.3), // rubber and dark openings
  };
}

type Materials = ReturnType<typeof createMaterials>;

// Collects parts, then joins them into one mesh per material so drawing is fast
class Parts {
  private lists = new Map<
    keyof Materials,
    THREE.BufferGeometry[]
  >();

  add(
    material: keyof Materials,
    hex: number,
    geometry: THREE.BufferGeometry,
    bothSides = false,
  ) {
    const color = new THREE.Color(hex);
    const count = geometry.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.deleteAttribute("uv");

    const list = this.lists.get(material) ?? [];
    list.push(geometry);
    if (bothSides) list.push(mirror(geometry));
    this.lists.set(material, list);
  }

  build(materials: Materials, group = new THREE.Group()) {
    for (const [name, list] of this.lists) {
      group.add(new THREE.Mesh(mergeGeometries(list), materials[name]));
      list.forEach((g) => g.dispose());
    }
    return group;
  }
}

// ---------- Fuselage ----------

// [z, top, bottom, half width], from the nose to the tail
const BODY = [
  [12, -0.38, -0.38, 0],
  [11.95, -0.27, -0.49, 0.12],
  [11.7, -0.13, -0.62, 0.28],
  [11.2, 0.05, -0.77, 0.47],
  [10.5, 0.27, -0.93, 0.7],
  [9.9, 0.48, -1.03, 0.87],
  [9.3, 0.84, -1.1, 1],
  [8.7, 1.09, -1.15, 1.1],
  [8, 1.19, -1.19, 1.17],
  [7, 1.22, -1.2, 1.2],
  [-3.5, 1.22, -1.2, 1.2],
  [-6, 1.2, -0.92, 1.12],
  [-9, 1.1, -0.2, 0.8],
  [-11.2, 0.95, 0.38, 0.4],
  [-12.1, 0.8, 0.62, 0.1],
  [-12.15, 0.71, 0.71, 0],
];

// Reads one column of BODY at any z, curving smoothly between the rows
function bodyAt(z: number, column: number) {
  let i = 0;
  while (i < BODY.length - 2 && z < BODY[i + 1][0]) i++;
  const slope = (k: number) => {
    if (k < 1 || k > BODY.length - 2) return null;
    const before =
      (BODY[k][column] - BODY[k - 1][column]) / (BODY[k][0] - BODY[k - 1][0]);
    const after =
      (BODY[k + 1][column] - BODY[k][column]) / (BODY[k + 1][0] - BODY[k][0]);
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  const [a, b] = [BODY[i], BODY[i + 1]];
  const width = b[0] - a[0];
  const t = clamp((z - a[0]) / width, 0, 1);
  const line = (b[column] - a[column]) / width;
  const m0 = (slope(i) ?? line) * width;
  const m1 = (slope(i + 1) ?? line) * width;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * a[column] +
    (t3 - 2 * t2 + t) * m0 +
    (3 * t2 - 2 * t3) * b[column] +
    (t3 - t2) * m1
  );
}

// A point on the fuselage. angle 0 is the top, PI is the belly.
// lift moves it slightly outward, so windows and stripes sit on the skin.
function onBody(z: number, angle: number, lift = 0) {
  const top = bodyAt(z, 1);
  const bottom = bodyAt(z, 2);
  return vec(
    Math.sin(angle) * (bodyAt(z, 3) + lift),
    (top + bottom) / 2 + Math.cos(angle) * ((top - bottom) / 2 + lift),
    z,
  );
}

// Same, but picked by x on the underside
function underBody(x: number, z: number, lift = 0) {
  return onBody(z, PI - Math.asin(clamp(x / bodyAt(z, 3), -1, 1)), lift);
}

// The smooth bulge that joins the wings to the belly and holds the main wheels
function onFairing(z: number, angle: number) {
  const size = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z / 4.6), 2.6)), 0.6);
  const round = (n: number) => Math.sign(n) * Math.pow(Math.abs(n), 0.72);
  return vec(
    round(Math.sin(angle)) * 1.55 * size,
    -0.8 + round(Math.cos(angle)) * 0.66 * size,
    z,
  );
}

function underFairing(x: number, z: number, lift = 0) {
  const size = Math.pow(1 - Math.pow(Math.abs(z / 4.6), 2.6), 0.6);
  const n = 2 / 0.72;
  const y = Math.pow(1 - Math.pow(Math.abs(x) / (1.55 * size), n), 1 / n);
  return vec(x, -0.8 - y * 0.66 * size - lift, z);
}

type Corner = [z: number, angle: number];

// A four-cornered window pane that follows the curve of the nose
function pane(a: Corner, b: Corner, c: Corner, d: Corner, lift: number) {
  const mix = (k: 0 | 1, u: number, v: number) =>
    lerp(lerp(a[k], b[k], u), lerp(d[k], c[k], u), v);
  return patch((u, v) => onBody(mix(0, u, v), mix(1, u, v), lift), 8, 8);
}

function addFuselage(parts: Parts) {
  // More rings near the nose, where the shape changes quickly
  const skin: Surface = (u, v) =>
    onBody(12 - 24.15 * Math.pow(u, 1.5), v * PI * 2);
  parts.add("gloss", WHITE, patch(skin, 90, 48, true));
  parts.add(
    "gloss",
    WHITE,
    patch((u, v) => onFairing(lerp(4.6, -4.6, u), v * PI * 2), 40, 40, true),
  );

  // Stripes along each side, rising toward the tail
  const stripe = (from: number, to: number) =>
    patch(
      (u, v) => {
        const z = lerp(11.3, -11.6, u);
        const rise = smoothstep(-z, 3, 11.5) * 0.55;
        const taper = 1 - smoothstep(z, 8, 11.3); // thin at the nose
        const middle = (from + to) / 2;
        const half = ((to - from) / 2) * lerp(0.15, 1, taper);
        return onBody(z, middle - rise + lerp(-half, half, v), 0.018);
      },
      80,
      3,
    );
  parts.add("gloss", NAVY, stripe(1.68, 1.88), true);
  parts.add("gloss", GOLD, stripe(1.92, 1.96), true);

  // Cockpit windows
  const front = (lift: number, e: number) =>
    pane([9.93 + e, 0.05 - e], [9.68 + e, 0.72 + e], [8.97 - e, 0.56 + e], [9.1 - e, 0.05 - e], lift);
  const side = (lift: number, e: number) =>
    pane([9.6 + e, 0.79 - e], [9.05 + e, 1.17 + e], [8.55 - e, 0.98 + e], [8.9 - e, 0.63 - e], lift);
  const rear = (lift: number, e: number) =>
    pane([8.97 + e, 1.2 - e], [8.3 - e, 1.22 + e], [8.22 - e, 1.03 - e], [8.47 - e, 1.02 - e], lift);
  for (const shape of [front, side, rear]) {
    parts.add("matte", 0x3a3f45, shape(0.012, 0.035), true);
    parts.add("gloss", GLASS, shape(0.024, 0), true);
  }

  // Oval cabin windows
  const oval = (z: number, w: number, h: number, lift: number) =>
    patch(
      (u, v) =>
        onBody(
          z + Math.cos(v * PI * 2) * w * u,
          1.2 + Math.sin(v * PI * 2) * h * u,
          lift,
        ),
      2,
      24,
    );
  for (let i = 0; i < 7; i++) {
    const z = 5.4 - i * 1.15;
    parts.add("metal", STEEL, oval(z, 0.34, 0.215, 0.012), true);
    parts.add("gloss", GLASS, oval(z, 0.29, 0.175, 0.02), true);
  }

  // Thin lines where skin panels meet, and around the door on the left
  const ring = (z: number) =>
    patch((u, v) => onBody(z + (v - 0.5) * 0.025, u * PI * 2, 0.006), 48, 1);
  for (const z of [10.6, 7.9, 3.2, -2.2, -5.2, -9.6]) {
    parts.add("matte", LINE, ring(z));
  }
  const bar = (z0: number, z1: number, a0: number, a1: number) =>
    patch((u, v) => onBody(lerp(z0, z1, v), lerp(a0, a1, u), 0.02), 12, 2);
  parts.add("matte", 0x6d747c, bar(7.45, 7.42, 0.72, 2.0));
  parts.add("matte", 0x6d747c, bar(6.5, 6.47, 0.72, 2.0));
  parts.add("matte", 0x6d747c, bar(7.45, 6.47, 0.72, 0.745));
  parts.add("matte", 0x6d747c, bar(7.45, 6.47, 1.975, 2.0));
  parts.add("metal", STEEL, bar(6.75, 6.58, 1.38, 1.42));

  // Antennas, speed sensors and the red beacons
  for (const z of [5.6, 1.5]) {
    parts.add(
      "gloss",
      WHITE,
      foilShape([
        { x: 0, y: 1.18, z, chord: 0.5, thick: 0.12, tilt: PI / 2 },
        { x: 0, y: 1.58, z: z - 0.28, chord: 0.24, thick: 0.1, tilt: PI / 2 },
      ]),
    );
  }
  const sensor = onBody(10.3, 1.75);
  const sensorTip = sensor.clone().add(vec(0.1, -0.02, 0.05));
  parts.add("metal", STEEL, rod(sensor, sensorTip, 0.018), true);
  parts.add(
    "metal",
    STEEL,
    rod(sensorTip, sensorTip.clone().add(vec(0, 0, 0.25)), 0.015),
    true,
  );
  parts.add("gloss", 0xc01818, blob(0, 1.24, -0.6, 0.09, 0.1, 0.14));
  parts.add("gloss", 0xc01818, blob(0, -1.46, 1.8, 0.09, 0.08, 0.14));
}

// ---------- Wings and tail ----------

// One slice of a wing. x, y, z is its front edge. tilt leans it toward vertical.
type Slice = {
  x: number;
  y: number;
  z: number;
  chord: number; // front to back length
  thick: number; // thickness as a part of the chord
  tilt?: number;
};

// A point on a wing. s picks the slice, c goes from front (0) to back (1).
function onFoil(slices: Slice[], s: number, c: number, side: number, lift = 0) {
  const i = Math.min(Math.floor(s), slices.length - 2);
  const at = (key: keyof Slice) =>
    lerp(slices[i][key] ?? 0, slices[i + 1][key] ?? 0, s - i);
  const chord = at("chord");
  // Standard NACA airfoil curve
  const half =
    5 * at("thick") * chord *
    (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c +
      0.2843 * c ** 3 - 0.1036 * c ** 4);
  const out = side * (half + lift);
  const tilt = at("tilt");
  return vec(
    at("x") - Math.sin(tilt) * out,
    at("y") + Math.cos(tilt) * out,
    at("z") - c * chord,
  );
}

function foilShape(slices: Slice[]) {
  const end = slices[slices.length - 1];
  const closed = [...slices, { ...end, thick: 0 }]; // closes the tip
  return patch(
    (u, v) => {
      const around = v * 2 - 1; // back edge, over the top, front, under, back
      const c = 1 - Math.cos((Math.abs(around) * PI) / 2);
      return onFoil(closed, u * (closed.length - 1), c, around < 0 ? 1 : -1);
    },
    (closed.length - 1) * 4,
    32,
  );
}

const WING: Slice[] = [
  { x: 0, y: -0.95, z: 3.2, chord: 5.6, thick: 0.13 },
  { x: 3.6, y: -0.7, z: 1.1, chord: 3.9, thick: 0.12 },
  { x: 10.9, y: -0.19, z: -3.1, chord: 1.75, thick: 0.1 },
  { x: 11.35, y: -0.06, z: -3.45, chord: 1.5, thick: 0.09, tilt: 0.6 },
  { x: 11.6, y: 0.28, z: -3.8, chord: 1.25, thick: 0.08, tilt: 1.2 },
  { x: 11.9, y: 1.5, z: -4.75, chord: 0.65, thick: 0.08, tilt: 1.33 },
];

const FIN: Slice[] = [
  { x: 0, y: 0.95, z: -4.6, chord: 6.6, thick: 0.035, tilt: PI / 2 },
  { x: 0, y: 1.45, z: -6.9, chord: 4.6, thick: 0.09, tilt: PI / 2 },
  { x: 0, y: 4.7, z: -10.3, chord: 2.75, thick: 0.1, tilt: PI / 2 },
];

const STABILIZER: Slice[] = [
  { x: 0, y: 4.72, z: -10.5, chord: 2.4, thick: 0.1 },
  { x: 4.3, y: 4.62, z: -12.5, chord: 1.1, thick: 0.09 },
];

function addWings(parts: Parts) {
  // A thin strip lying on a wing, from (s0, c0) to (s1, c1)
  const strip = (
    slices: Slice[],
    [s0, s1]: [number, number],
    [c0, c1]: [number, number],
    side: number,
  ) =>
    patch(
      (u, v) => onFoil(slices, lerp(s0, s1, u), lerp(c0, c1, v), side, 0.008),
      16,
      4,
    );

  parts.add("gloss", WHITE, foilShape(WING), true);
  parts.add("gloss", NAVY, foilShape(FIN));
  parts.add("gloss", WHITE, foilShape(STABILIZER), true);
  parts.add("gloss", WHITE, blob(0, 4.74, -11.7, 0.2, 0.2, 1.6));

  // Bare metal front edges
  for (const side of [1, -1]) {
    parts.add("metal", STEEL, strip(WING, [0.45, 1], [0, 0.045], side), true);
    parts.add("metal", STEEL, strip(WING, [1, 2], [0, 0.06], side), true);
    parts.add("metal", STEEL, strip(STABILIZER, [0.05, 1], [0, 0.07], side), true);
    parts.add("metal", STEEL, strip(FIN, [1.1, 1.95], [0, 0.04], side));

    // Gaps around the flaps, ailerons, elevators and rudder
    parts.add("matte", LINE, strip(WING, [0.45, 1], [0.765, 0.772], side), true);
    parts.add("matte", LINE, strip(WING, [1, 1.95], [0.74, 0.75], side), true);
    for (const s of [0.95, 1.5, 1.95]) {
      parts.add("matte", LINE, strip(WING, [s, s + 0.006], [0.75, 0.995], side), true);
    }
    parts.add("matte", LINE, strip(STABILIZER, [0.08, 1], [0.68, 0.692], side), true);
    parts.add("matte", 0x3c4f74, strip(FIN, [1.05, 1.92], [0.7, 0.71], side));
  }
  // Spoilers on top of the wing
  for (const c of [0.6, 0.735]) {
    parts.add("matte", LINE, strip(WING, [1.05, 1.45], [c, c + 0.008], 1), true);
  }
  for (const s of [1.05, 1.18, 1.32, 1.45]) {
    parts.add("matte", LINE, strip(WING, [s, s + 0.005], [0.6, 0.74], 1), true);
  }

  // Covers for the flap rails
  for (const s of [0.9, 1.2, 1.46]) {
    const p = onFoil(WING, s, 0.86, -1);
    parts.add("gloss", WHITE, blob(p.x, p.y - 0.03, p.z, 0.08, 0.13, 0.75), true);
  }

  // Red light on the left wing tip, green on the right
  const light = onFoil(WING, 3, 0, 1);
  const shape = () => blob(light.x, light.y, light.z - 0.04, 0.07, 0.06, 0.16);
  parts.add("gloss", 0xff1a1a, shape());
  parts.add("gloss", 0x10d050, mirror(shape()));
  parts.add("gloss", 0xffffff, blob(0, 0.71, -12.13, 0.07, 0.07, 0.09));
}

// ---------- Engines ----------

const ENGINE = vec(2.05, 0.72, -4.5); // center of the left intake

function addEngines(parts: Parts) {
  const put = (g: THREE.BufferGeometry) => g.translate(ENGINE.x, ENGINE.y, ENGINE.z);
  const add = (
    material: keyof Materials,
    hex: number,
    profile: [number, number][],
  ) => parts.add(material, hex, put(turned(profile)), true);

  add("gloss", WHITE, [
    [0.66, -0.2], [0.71, -0.6], [0.735, -1.2], [0.73, -2], [0.68, -3], [0.58, -3.9],
  ]);
  add("metal", STEEL, [
    [0.53, -0.3], [0.535, -0.12], [0.56, -0.03], [0.59, 0], [0.62, -0.03], [0.645, -0.1], [0.662, -0.21],
  ]);
  add("matte", 0x4a4f55, [[0.53, -0.28], [0.56, -0.75]]); // intake
  add("matte", DARK, [[0, -0.95], [0.57, -0.95]]); // behind the fan
  add("metal", 0x8d8a86, [[0.585, -3.85], [0.52, -4.35], [0.5, -4.35], [0.5, -3.6]]);
  add("matte", DARK, [[0, -3.7], [0.52, -3.7]]);
  add("metal", 0x77736e, [[0.3, -3.7], [0.24, -4.2], [0, -4.65]]); // exhaust cone
  parts.add(
    "matte",
    LINE,
    put(turned([[0.744, -1.38], [0.744, -1.41]])),
    true,
  );

  // The arm that holds the engine
  parts.add(
    "gloss",
    WHITE,
    foilShape([
      { x: 0.7, y: 0.66, z: -5.3, chord: 3.1, thick: 0.1 },
      { x: 1.6, y: 0.72, z: -5.5, chord: 2.7, thick: 0.09 },
    ]),
    true,
  );
}

function createFan(materials: Materials) {
  const parts = new Parts();
  const blades = 22;
  for (let i = 0; i < blades; i++) {
    const blade = patch(
      (u, v) => {
        const r = lerp(0.14, 0.545, u);
        const twist = lerp(0.5, 1.05, u);
        const w = (v - 0.5) * 0.15;
        return vec(r, Math.sin(twist) * w, Math.cos(twist) * w);
      },
      4,
      1,
    );
    parts.add("metal", 0x8b929a, blade.rotateZ((i / blades) * PI * 2));
  }
  parts.add(
    "matte",
    0x2a2d31,
    turned([[0, 0.3], [0.07, 0.22], [0.13, 0.08], [0.16, -0.06]], 20),
  );
  // White mark that shows the fan is spinning
  parts.add("gloss", 0xffffff, blob(0.075, 0, 0.2, 0.035, 0.018, 0.05));
  return parts.build(materials);
}

// ---------- Landing gear ----------

type Leg = {
  pivot: THREE.Group; // turns the whole leg
  axis: "x" | "z";
  folded: number; // angle when tucked away
  brace: THREE.Group; // arm that pushes the leg
  braceOn: THREE.Vector3; // where the arm meets the leg
};

type Door = { hinge: THREE.Group; open: number; stays: boolean };

function addWheel(parts: Parts, x: number, y: number, radius: number, width: number) {
  const w = width / 2;
  const place = (g: THREE.BufferGeometry) => g.rotateY(PI / 2).translate(x, y, 0);
  const rim = radius * 0.56;
  parts.add(
    "matte",
    0x1b1c1e,
    place(
      turned([
        [rim, -w * 0.8], [radius * 0.85, -w], [radius * 0.97, -w * 0.7], [radius, 0],
        [radius * 0.97, w * 0.7], [radius * 0.85, w], [rim, w * 0.8],
      ], 28),
    ),
  );
  parts.add(
    "metal",
    STEEL,
    place(
      turned([
        [0, -w * 0.75], [rim * 0.35, -w * 0.75], [rim * 0.5, -w * 0.45], [rim, -w * 0.8],
        [rim, w * 0.8], [rim * 0.5, w * 0.45], [rim * 0.35, w * 0.75], [0, w * 0.75],
      ], 20),
    ),
  );
}

// A leg hanging down from (0, 0, 0)
function createLeg(
  materials: Materials,
  length: number,
  radius: number,
  nose: boolean,
) {
  const parts = new Parts();
  const thick = nose ? 0.085 : 0.11;
  const gap = nose ? 0.16 : 0.2;
  const middle = -length * 0.58;
  const axle = -length;

  parts.add("gloss", 0xaab0b6, rod(vec(0, 0.08, 0), vec(0, middle, 0), thick));
  parts.add("gloss", 0xaab0b6, rod(vec(0, middle + 0.1, 0), vec(0, middle, 0), thick * 1.25));
  parts.add("metal", 0xf0f2f4, rod(vec(0, middle, 0), vec(0, axle, 0), thick * 0.62)); // shock absorber
  parts.add("metal", STEEL, rod(vec(-gap, axle, 0), vec(gap, axle, 0), thick * 0.55));

  // Folding link behind the shock absorber
  const knee = vec(0, (middle + axle) / 2, -thick - 0.2);
  parts.add("metal", STEEL, rod(vec(0, middle + 0.05, -thick), knee, 0.03));
  parts.add("metal", STEEL, rod(knee, vec(0, axle + 0.08, -0.04), 0.03));

  const width = nose ? 0.17 : 0.23;
  addWheel(parts, -gap, axle, radius, width);
  addWheel(parts, gap, axle, radius, width);

  if (nose) {
    // Taxi light
    const lamp = turned([[0, 0.05], [0.09, 0.05], [0.1, 0.02], [0.05, -0.08], [0, -0.08]], 16);
    parts.add("gloss", 0xfffbe8, lamp.translate(0, middle + 0.25, thick + 0.1));
  } else {
    // Brake line and the door panel that moves with the leg
    parts.add("matte", DARK, rod(vec(0.05, -0.2, -thick), vec(0.05, axle + 0.1, -thick * 0.8), 0.015));
    parts.add(
      "gloss",
      WHITE,
      patch(
        (u, v) => vec(0.2 + 0.03 * Math.sin(v * PI), lerp(0.1, -1.15, u), lerp(-0.34, 0.34, v)),
        4,
        6,
      ),
    );
    for (const y of [-0.25, -0.85]) {
      parts.add("metal", STEEL, rod(vec(0, y, 0), vec(0.21, y, 0), 0.03));
    }
  }
  return parts.build(materials);
}

// ---------- The airplane ----------

export class Airplane extends THREE.Group {
  /** How far the bottom of the wheels is below the plane's center. */
  static readonly WHEEL_BOTTOM = -WHEELS_Y * SCALE;

  private gear = 1; // 0 is closed, 1 is fully open
  private gearTarget = 1;
  private materials = createMaterials();
  private model = new THREE.Group();
  private legs: Leg[] = [];
  private doors: Door[] = [];
  private fans: THREE.Group[] = [];

  constructor() {
    super();
    this.model.scale.setScalar(SCALE);
    this.add(this.model);

    const body = new Parts();
    addFuselage(body);
    addWings(body);
    addEngines(body);
    this.buildGear(body);
    body.build(this.materials, this.model);

    for (const side of [1, -1]) {
      const fan = createFan(this.materials);
      fan.position.set(ENGINE.x * side, ENGINE.y, ENGINE.z - 0.72);
      this.model.add(fan);
      this.fans.push(fan);
    }
    this.poseGear();
  }

  /** Opens the landing gear. */
  openGear() {
    this.gearTarget = 1;
  }

  /** Folds the landing gear away. */
  closeGear() {
    this.gearTarget = 0;
  }

  /** Opens the gear if it is closed, and closes it if it is open. */
  toggleGear() {
    this.gearTarget = this.gearTarget === 1 ? 0 : 1;
  }

  /** True once the gear is fully open. */
  get isGearOpen() {
    return this.gear === 1;
  }

  /** Call once per frame. dt is the time since the last frame, in seconds. */
  update(dt: number) {
    for (const fan of this.fans) fan.rotation.z -= dt * 14;

    if (this.gear === this.gearTarget) return;
    const step = dt / GEAR_SECONDS;
    this.gear = clamp(
      this.gear + clamp(this.gearTarget - this.gear, -step, step),
      0,
      1,
    );
    this.poseGear();
  }

  /** Frees the GPU memory. Call when the screen closes. */
  dispose() {
    this.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.materials.gloss.envMap?.dispose();
    Object.values(this.materials).forEach((m) => m.dispose());
  }

  private buildGear(body: Parts) {
    const addLeg = (
      position: THREE.Vector3,
      wheelRadius: number,
      axis: "x" | "z",
      folded: number,
      braceFrom: THREE.Vector3,
      braceOn: THREE.Vector3,
    ) => {
      const length = position.y - WHEELS_Y - wheelRadius;
      const pivot = new THREE.Group();
      pivot.position.copy(position);
      const leg = createLeg(this.materials, length, wheelRadius, axis === "x");
      if (position.x < 0) leg.rotation.y = PI; // door panel faces outward
      pivot.add(leg);

      const arm = new Parts();
      arm.add("metal", STEEL, rod(vec(0, 0, 0), vec(0, 1, 0), 0.045));
      const brace = arm.build(this.materials);
      brace.position.copy(braceFrom);

      this.model.add(pivot, brace);
      this.legs.push({ pivot, axis, folded, brace, braceOn });
    };

    // A door that lies on the skin and swings around its edge at hingeX
    const addDoor = (
      surface: typeof underBody,
      [x0, x1]: [number, number],
      [z0, z1]: [number, number],
      hingeX: number,
      open: number,
      stays: boolean,
    ) => {
      const shape = (lift: number) =>
        patch((u, v) => surface(lerp(x0, x1, u), lerp(z0, z1, v), lift), 8, 12);
      body.add("matte", DARK, shape(0.01)); // the dark wheel bay

      const edge = surface(hingeX, (z0 + z1) / 2, 0.022);
      const panel = new Parts();
      panel.add("gloss", WHITE, shape(0.022).translate(-edge.x, -edge.y, -edge.z));
      const hinge = panel.build(this.materials);
      hinge.position.copy(edge);
      this.model.add(hinge);
      this.doors.push({ hinge, open, stays });
    };

    // Nose leg folds forward
    addLeg(vec(0, -0.78, 7.3), 0.32, "x", -1.72, vec(0, -0.75, 8.5), vec(0, -1, 0.05));
    for (const s of [1, -1]) {
      addDoor(underBody, [0.008 * s, 0.34 * s], [7.15, 9.75], 0.34 * s, 1.5 * s, true);

      // Main legs fold inward, into the belly
      addLeg(vec(2.55 * s, -0.8, -1), 0.42, "z", -1.55 * s, vec(1.3 * s, -0.95, -1), vec(0, -0.95, 0));
      addDoor(underFairing, [0.03 * s, 1.15 * s], [-1.55, -0.45], 0.03 * s, -1.45 * s, false);
    }
  }

  // Places the legs and doors for the current gear value. Doors open first,
  // then the legs swing out, then the belly doors close again like a real jet.
  private poseGear() {
    const g = this.gear;
    const down = smoothstep(g, 0.2, 0.8);
    const opening = smoothstep(g, 0, 0.25);
    const closing = smoothstep(g, 0.8, 1);

    for (const { hinge, open, stays } of this.doors) {
      hinge.rotation.z = open * (stays ? opening : opening - closing);
    }

    const end = new THREE.Vector3();
    for (const { pivot, axis, folded, brace, braceOn } of this.legs) {
      pivot.rotation[axis] = folded * (1 - down);
      pivot.visible = brace.visible = g > 0; // hidden once the doors shut

      // Stretch the arm from the body to the leg
      end.copy(braceOn).applyEuler(pivot.rotation).add(pivot.position);
      end.sub(brace.position);
      brace.scale.y = Math.max(end.length(), 0.001);
      brace.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        end.normalize(),
      );
    }
  }
}
