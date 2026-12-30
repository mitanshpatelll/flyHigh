# flyHigh application flow

This document follows the app from launch to the picture on screen, one flow at a time, with the code for each step.

It describes the code as it was on 30 December 2026, including the airport changes that were not committed yet. Line numbers move when the files are edited, so search for the function name if a line no longer matches.

## Contents

1. [The whole app in one view](#1-the-whole-app-in-one-view)
2. [App start and navigation](#2-app-start-and-navigation)
3. [Home screen](#3-home-screen)
4. [WebGPU check](#4-webgpu-check)
5. [Scene setup](#5-scene-setup)
6. [Renderer](#6-renderer)
7. [Airplane loading](#7-airplane-loading)
8. [Terrain](#8-terrain)
9. [Airport](#9-airport)
10. [Drag steering](#10-drag-steering)
11. [Turn buttons](#11-turn-buttons)
12. [Speed throttle](#12-speed-throttle)
13. [Frame loop](#13-frame-loop)
14. [Leaving the screen](#14-leaving-the-screen)
15. [Current limits](#15-current-limits)
16. [Where to change things](#16-where-to-change-things)

## 1. The whole app in one view

```
App opens
  └─ _layout.tsx            navigation and touch support
      └─ index.tsx          home screen
          ├─ creates the shared values (the controls write them)
          ├─ use-airplane-scene.ts
          │    1. check WebGPU ── missing ──> "not supported" message
          │    2. sky, fog, camera, terrain, airport, lights
          │    3. start loading the airplane (finishes later)
          │    4. start the renderer
          │    5. run the frame loop
          └─ shows the canvas, two turn buttons and the throttle
```

The touch controls and the 3D scene never call each other. They communicate through four **shared values** from Reanimated. A control writes a number, and the frame loop reads it on the next frame. Changing a shared value does not re-render the React screen.

| Shared value | Written by | Range | Effect on the plane |
| --- | --- | --- | --- |
| `positionX` | Dragging up or down | No limit | Pitch (nose up or down) |
| `positionY` | Dragging left or right | No limit | Direction of the nose |
| `turningLeftZ` | Turn buttons | -π/8 to π/8 | Bank, which also turns the plane over time |
| `SPEED` | Throttle | 0 to 1 | Forward speed in units per second |

Despite its name, `turningLeftZ` handles both directions: negative is left and positive is right.

## 2. App start and navigation

The entry point is Expo Router, which turns the files in `src/app/` into screens.

[`package.json:4`](../package.json#L4)

```json
"main": "expo-router/entry",
```

`app.json` locks the app to landscape, and sets the splash screen:

[`app.json:6`](../app.json#L6)

```json
"orientation": "landscape",
```

Expo Router loads the layout first. It wraps the app in `GestureHandlerRootView`, which touch gestures need, and shows `index` as the only screen, without a header.

[`src/app/_layout.tsx:3-16`](../src/app/_layout.tsx#L3-L16)

```tsx
export { ErrorBoundary } from "expo-router";
export default function RootLayout() {
  return (
    <GestureHandlerRootView>
      <Stack
        screenOptions={{
          headerShown: false,
        }}
      >
        <Stack.Screen name="index" options={{ title: "WebGPU examples" }} />
      </Stack>
    </GestureHandlerRootView>
  );
}
```

Line 3 exports Expo Router's `ErrorBoundary`, which shows an error screen if a component crashes while rendering.

**How Three.js is bundled.** Metro needs two extra rules: treat `.glb` model files as assets, and point both `three` and `three/webgpu` to the same file. That way the app has only one copy of Three.js.

[`metro.config.js:8-17`](../metro.config.js#L8-L17)

```js
config.resolver.assetExts.push("glb");
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "three" || moduleName === "three/webgpu") {
    return {
      type: "sourceFile",
      filePath: path.resolve(threePath, "build/three.webgpu.js"),
    };
  }
  return context.resolveRequest(context, moduleName, platform);
};
```

## 3. Home screen

`AirplaneScreen` contains no 3D code. It creates the shared values and passes them to the scene and the controls.

[`src/app/index.tsx:18-30`](../src/app/index.tsx#L18-L30)

```tsx
const ref = useRef<CanvasRef>(null);
const { panGesture, positionX, positionY } = usePanSteering();
const turningLeftZ = useSharedValue(0);
const SPEED = useSharedValue(0);
const supported = useAirplaneScene(
  ref,
  positionX,
  positionY,
  turningLeftZ,
  SPEED,
);

if (!supported) return <WebGPUUnsupported />;
```

1. `ref` will point to the native canvas.
2. `usePanSteering` returns the drag gesture and its two values.
3. `turningLeftZ` and `SPEED` start at 0, so the plane stands still at launch.
4. `useAirplaneScene` starts the 3D scene and returns whether WebGPU is available.

Then it shows the canvas with the controls on top. The drag gesture covers the whole area.

[`src/app/index.tsx:32-43`](../src/app/index.tsx#L32-L43)

```tsx
return (
  <GestureHandlerRootView>
    <GestureDetector gesture={panGesture}>
      <View style={{ flex: 1 }}>
        <Canvas ref={ref} style={{ flex: 1 }} />
        <TurnLeftButton turningLeftZ={turningLeftZ} button={"left"} />
        <TurnLeftButton turningLeftZ={turningLeftZ} button={"right"} />
        <SpeedThrottle SPEED={SPEED} />
      </View>
    </GestureDetector>
  </GestureHandlerRootView>
);
```

## 4. WebGPU check

The scene code runs once, when the screen first appears. Its first step is to ask for a graphics adapter.

[`src/hooks/use-airplane-scene.ts:33-45`](../src/hooks/use-airplane-scene.ts#L33-L45)

```ts
void (async () => {
  // three's WebGL2 fallback crashes on the WebGPU context we pass it, so stop here
  const adapter = await navigator.gpu?.requestAdapter({
    featureLevel: "compatibility",
  });
  if (cancelled) return;
  if (!adapter) {
    setSupported(false);
    return;
  }

  const context = ref.current?.getContext("webgpu");
  if (!context) return;
```

- **No adapter:** `supported` becomes `false`, and the home screen shows [`WebGPUUnsupported`](../src/components/webgpu-unsupported.tsx) instead of the game.
- **Adapter found:** the code gets a WebGPU context from the canvas and continues.
- **No context:** the function stops at line 45 without a message, so the canvas stays empty.

## 5. Scene setup

[`src/hooks/use-airplane-scene.ts:47-60`](../src/hooks/use-airplane-scene.ts#L47-L60)

```ts
const { width, height } = context.canvas;
const camera = new THREE.PerspectiveCamera(70, width / height, 0.01, 100);
camera.position.z = 1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 15, 40); // hides the far edge
const terrain = createTerrain(scene);
createAirport(scene);

scene.add(new THREE.AmbientLight(0xffffff, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.position.set(2, 3, 4);
scene.add(sun);
```

| Lines | What is created |
| --- | --- |
| 47-49 | Camera with a 70 degree view that sees from 0.01 to 100 units |
| 51-53 | Scene with a light blue sky. Fog of the same color starts at 15 units and hides everything past 40 |
| 54 | Terrain ([section 8](#8-terrain)) |
| 55 | Airport ([section 9](#9-airport)) |
| 57-60 | Soft light from all sides, plus a sun that gives the shapes their shading |

After that, the airplane starts loading ([section 7](#7-airplane-loading)) and the renderer starts ([section 6](#6-renderer)).

## 6. Renderer

[`src/hooks/use-airplane-scene.ts:71-80`](../src/hooks/use-airplane-scene.ts#L71-L80)

```ts
renderer = makeWebGPURenderer(context);
await renderer.init();
initialized = true;

if (cancelled) {
  renderer.dispose();
  return;
}

if (plane) plane.position.set(0, GROUND_Y + 0.25, 0);
```

Three.js expects a browser canvas, but the app has a native one. `ReactNativeCanvas` wraps it: it passes the width and height through, and provides empty versions of browser functions such as `addEventListener`.

[`src/lib/make-webgpu-renderer.ts:40-54`](../src/lib/make-webgpu-renderer.ts#L40-L54)

```ts
  addEventListener(_type: string, _listener: EventListener) {}
  removeEventListener(_type: string, _listener: EventListener) {}
  dispatchEvent(_event: Event) {}
  setPointerCapture() {}
  releasePointerCapture() {}
}

export const makeWebGPURenderer = (context: GPUCanvasContext) =>
  new THREE.WebGPURenderer({
    antialias: true,
    canvas: new ReactNativeCanvas(
      context.canvas as unknown as NativeCanvas,
    ) as unknown as HTMLCanvasElement,
    context,
  });
```

`renderer.init()` is asynchronous. If the user leaves the screen while it runs, lines 75-78 clean up and stop.

## 7. Airplane loading

**Step 1: load the file.** `loadAirplane` finds `assets/models/airplane.glb` (about 11 MB) and loads it. On phones it first registers a helper for the textures.

[`src/lib/load-airplane.ts:36-43`](../src/lib/load-airplane.ts#L36-L43)

```ts
export async function loadAirplane() {
  const url = Asset.fromModule(
    require("@/assets/models/airplane.glb"),
  ).uri;
  const loader = new GLTFLoader();
  // Browsers can unpack the textures themselves; only phones need this
  if (Platform.OS !== "web") loader.register(embeddedTextures);
  const { scene: model } = await loader.loadAsync(url);
```

**Step 2: decode the textures (phones only).** Three.js normally wraps embedded images in a `Blob`, which React Native cannot create from raw bytes. The helper reads the bytes and decodes them with `createImageBitmap`.

[`src/lib/load-airplane.ts:19-32`](../src/lib/load-airplane.ts#L19-L32)

```ts
return (async () => {
  const bytes: ArrayBuffer = await parser.getDependency(
    "bufferView",
    bufferView,
  );
  const bitmap = await createImageBitmap(bytes, {
    premultiplyAlpha: "none",
  });
  const texture = new THREE.Texture(bitmap);
  texture.flipY = false;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
})();
```

**Step 3: resize and center.** The longest side becomes 0.8 units. The model then goes inside a group, so moving or rotating the group does not undo the centering.

[`src/lib/load-airplane.ts:45-55`](../src/lib/load-airplane.ts#L45-L55)

```ts
// Resize and center it, since models come in very different sizes
const box = new THREE.Box3().setFromObject(model);
const size = box.getSize(new THREE.Vector3());
const center = box.getCenter(new THREE.Vector3());
const scale = 0.8 / Math.max(size.x, size.y, size.z);
model.scale.setScalar(scale);
model.position.copy(center).multiplyScalar(-scale);

const plane = new THREE.Group();
plane.add(model);
return plane;
```

**Step 4: add it to the scene.** Loading runs next to the renderer start, and the frame loop skips the plane until it is ready.

[`src/hooks/use-airplane-scene.ts:62-69`](../src/hooks/use-airplane-scene.ts#L62-L69)

```ts
loadAirplane()
  .then((p) => {
    if (cancelled) return;
    p.position.set(0, 3.1, 0);
    plane = p;
    scene.add(p);
  })
  .catch((e) => console.error("Airplane failed to load", e));
```

> **The start height depends on which finishes first.** The plane is placed at height 3.1 when it loads. Line 80 moves it down to the runway, but only if the plane loaded before the renderer was ready. If the renderer is ready first, the plane starts in the air, about 8 units above the ground.

## 8. Terrain

The ground is a 5 by 5 grid of tiles. Each tile is 20 units wide, so the grid covers 100 by 100 units.

[`src/lib/terrain.ts:4-11`](../src/lib/terrain.ts#L4-L11)

```ts
const SIZE = 20; // tile width
const SEGMENTS = 32; // detail per tile
const GRID = 5; // 5 x 5 tiles
export const GROUND_Y = -5;
const PEAK = 4; // tallest mountain

const noise = new SimplexNoise();
const mod = (n: number, m: number) => ((n % m) + m) % m;
```

**Height of each point.** `heightAt` mixes two layers of noise: large hills (70%) and smaller detail (30%). Anything below 0 becomes flat ground. The noise is random, so the landscape is different each time the app starts.

[`src/lib/terrain.ts:13-21`](../src/lib/terrain.ts#L13-L21)

```ts
function heightAt(x: number, z: number) {
  const n =
    noise.noise(x * 0.05, z * 0.05) * 0.7 +
    noise.noise(x * 0.15, z * 0.15) * 0.3;
  // 0 at the airport, rising to full mountains 15 units away
  const edge = Math.max(Math.abs(x) - 7, Math.abs(z + 6) - 11);
  const flat = THREE.MathUtils.smoothstep(edge, 0, 15);
  return Math.pow(Math.max(0, n), 1.5) * PEAK * flat;
}
```

Lines 18-20 keep the airport area flat, then raise the mountains gradually over the next 15 units.

**Creating the tiles.** All 25 tiles share one green material and are laid flat.

[`src/lib/terrain.ts:29-35`](../src/lib/terrain.ts#L29-L35)

```ts
const tiles = Array.from({ length: GRID * GRID }, (_, k) => {
  const geometry = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  scene.add(mesh);
  return { mesh, i: k % GRID, j: Math.floor(k / GRID), gx: NaN, gz: NaN };
});
```

**Making it endless.** Every frame, `update` receives the plane's position. When the plane has moved far enough, tiles left behind move to the front and get new heights. Only one tile is rebuilt per frame, to avoid stutter.

[`src/lib/terrain.ts:38-60`](../src/lib/terrain.ts#L38-L60)

```ts
function update(x: number, z: number, limit = 1) {
  const startX = Math.round(x / SIZE) - Math.floor(GRID / 2);
  const startZ = Math.round(z / SIZE) - Math.floor(GRID / 2);

  for (const t of tiles) {
    const gx = startX + mod(t.i - startX, GRID);
    const gz = startZ + mod(t.j - startZ, GRID);
    if (gx === t.gx && gz === t.gz) continue;

    t.gx = gx;
    t.gz = gz;
    t.mesh.position.set(gx * SIZE, GROUND_Y, gz * SIZE);

    const pos = t.mesh.geometry.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      pos.setY(v, heightAt(pos.getX(v) + gx * SIZE, pos.getZ(v) + gz * SIZE));
    }
    pos.needsUpdate = true;
    t.mesh.geometry.computeBoundingSphere();

    if (--limit <= 0) return;
  }
}
```

At startup, line 62 builds all 25 tiles at once.

## 9. Airport

The airport is made of 13 simple boxes in one group, placed at ground level and centered 6 units ahead of the plane's start.

[`src/lib/airport.ts:5-6`](../src/lib/airport.ts#L5-L6)

```ts
const airport = new THREE.Group();
airport.position.set(0, GROUND_Y, -6);
```

A small `box` helper takes width, height, depth, position and color:

[`src/lib/airport.ts:25-34`](../src/lib/airport.ts#L25-L34)

```ts
box(2, 0.04, 16, 0, 0.02, 0, 0x33363b); // runway
for (let z = -7; z <= 7; z += 2) {
  box(0.1, 0.02, 1, 0, 0.05, z, 0xffffff); // center line
}
box(3, 0.04, 6, 2.5, 0.02, 0, 0x55595f); // parking area
box(1.5, 1, 4, 4.8, 0.5, 0, 0xd8dde3); // terminal
box(0.4, 2, 0.4, 4.8, 1, 3.2, 0xc2c8d0); // control tower
box(0.8, 0.4, 0.8, 4.8, 2.2, 3.2, 0x3b6f96); // tower windows

scene.add(airport);
```

The runway is 16 units long. The plane starts 2 units from its near end, with 14 units of runway ahead. The boxes are only visual, with no collision.

## 10. Drag steering

[`src/hooks/use-pan-steering.ts:7-29`](../src/hooks/use-pan-steering.ts#L7-L29)

```ts
export function usePanSteering() {
  // Where the last drag ended, so the next one continues from there
  const [lastLocation, setLastLocation] = useState({ X: 0, Y: 0 });

  const positionX = useSharedValue(lastLocation.X);
  const positionY = useSharedValue(lastLocation.Y);

  const panGesture = usePanGesture({
    // Swapped on purpose: dragging up/down rotates around X, left/right around Y
    onUpdate: (e) => {
      positionX.value = e.translationY + lastLocation.X;
      positionY.value = e.translationX + lastLocation.Y;
    },
    onDeactivate: () => {
      scheduleOnRN(setLastLocation, {
        X: positionX.value,
        Y: positionY.value,
      });
    },
  });

  return { panGesture, positionX, positionY };
}
```

1. While the finger moves, `onUpdate` adds the drag distance to where the last drag ended.
2. When the finger lifts, `onDeactivate` saves the final position. `scheduleOnRN` is needed because gesture code runs on the UI thread, while React state lives on the React Native thread.

X and Y are swapped on purpose, because an up or down drag rotates the plane around its X axis.

The frame loop turns the values into angles: 100 points of drag is 0.2 radians, or about 11.5 degrees.

| Drag | Result at the start heading |
| --- | --- |
| Down | Nose up, so the plane climbs when it has speed |
| Up | Nose down |
| Right | Nose turns left |
| Left | Nose turns right |

The plane keeps its angle when the finger lifts. It does not level itself.

## 11. Turn buttons

One component draws both red squares. The `button` prop decides the side and the direction.

[`src/components/turn-left-button.tsx:16-26`](../src/components/turn-left-button.tsx#L16-L26)

```tsx
const longPressGesture = useLongPressGesture({
  onBegin: () => {
    turningLeftZ.value = withTiming(
      button == "right" ? Math.PI / 8 : -Math.PI / 8,
      { duration: 3000 },
    );
  },
  onFinalize: () => {
    turningLeftZ.value = withTiming(0, { duration: 2500 });
  },
});
```

1. **Touch:** `onBegin` runs right away and tilts the plane towards 22.5 degrees (π/8) over 3 seconds.
2. **Release:** `onFinalize` brings it back to level over 2.5 seconds. This also happens if the finger slides too far.
3. **Turning:** the frame loop adds a little to `heading` each frame while the plane is tilted. More tilt means a faster turn, up to about 4.5 degrees per second.

The plane keeps its new direction after it levels out. Turning does not depend on speed, so the plane also turns while standing still.

## 12. Speed throttle

The blue handle slides up inside the green box, for at most 160 points.

[`src/components/speed-throttle.tsx:18-34`](../src/components/speed-throttle.tsx#L18-L34)

```tsx
const calculateThrottle = () => {
  "worklet";
  const speed = Math.round((Math.abs(positionY.value) / MAX_TRAVEL) * 100);
  SPEED.value = speed / 100;
  scheduleOnRN(setPercentage, speed);
};

const speedGesture = usePanGesture({
  onActivate: () => {
    startY.value = positionY.value;
  },
  onUpdate: (e) => {
    const next = startY.value + e.translationY;
    positionY.value = Math.min(0, Math.max(-MAX_TRAVEL, next));
    calculateThrottle();
  },
});
```

1. `onActivate` remembers where the handle was.
2. `onUpdate` moves it and keeps it between 0 (bottom) and -160 (top). Up is negative on screen.
3. `calculateThrottle` turns the position into a percentage and writes `SPEED` as 0 to 1.
4. `setPercentage` updates the number on the handle.

The handle stays where it is released, so the speed stays too. For example, half way up shows 50, `SPEED` is 0.5, and the plane moves half a unit per second. At full speed it crosses one terrain tile in 20 seconds.

## 13. Frame loop

This is where all the flows meet. It runs for every frame.

[`src/hooks/use-airplane-scene.ts:82-114`](../src/hooks/use-airplane-scene.ts#L82-L114)

```ts
renderer.setAnimationLoop((time) => {
  const dt = last ? Math.min((time - last) / 1000, 0.05) : 0;
  last = time;
  if (plane) {
    // turn first, then move
    const bank = turningLeftZ.get();
    heading -= bank * TURN_SPEED * dt;
    plane.rotation.x = positionX.value * 0.002;
    plane.rotation.y = -(3.1 - positionY.value * 0.002) + heading;
    plane.rotation.z = bank;
    plane.position.y = Math.max(plane.position.y, GROUND_Y + 0.25);
    plane.translateZ(SPEED.value * dt);

    //terrain load
    terrain.update(plane.position.x, plane.position.z);
    // camera follows the plane
    camera.position.set(
      plane.position.x,
      plane.position.y + 0.3,
      plane.position.z + 1.2,
    );
    cameraTarget
      .copy(CAMERA_OFFSET)
      .applyAxisAngle(UP, plane.rotation.y) // swing behind the tail
      .add(plane.position);

    camera.position.copy(cameraTarget);
    camera.lookAt(plane.position);
  }

  renderer?.render(scene, camera);
  context.present(); // without this, nothing shows on screen
});
```

| Step | Lines | What happens |
| --- | --- | --- |
| 1 | 83-84 | Measure the time since the last frame, at most 0.05 seconds, so a pause does not make the plane jump |
| 2 | 87-88 | Read the bank and add to the heading |
| 3 | 89-91 | Set the plane's rotation from the drag, the heading and the bank |
| 4 | 92 | Lift the plane back up if it is below the ground level |
| 5 | 93 | Move the plane forward along its nose: speed × time |
| 6 | 96 | Let the terrain follow the plane |
| 7 | 98-109 | Put the camera 1.2 units behind and 0.3 above the plane, looking at it |
| 8 | 112 | Draw the scene |
| 9 | 113 | Show the result. Without `present()` nothing appears |

Movement is multiplied by `dt`, so the speed is the same on slow and fast phones, down to 20 frames per second. Below that, the game slows down.

Lines 98-102 have no effect, because line 108 replaces the camera position before anything is drawn.

## 14. Leaving the screen

[`src/hooks/use-airplane-scene.ts:117-123`](../src/hooks/use-airplane-scene.ts#L117-L123)

```ts
return () => {
  cancelled = true;
  if (initialized) {
    renderer?.setAnimationLoop(null);
    renderer?.dispose();
  }
};
```

`cancelled` stops any loading that is still running, and the frame loop and renderer are shut down. If the renderer is still starting, the code in [section 6](#6-renderer) disposes of it instead.

## 15. Current limits

These come from reading the code. They have not been tested on a phone.

| Limit | Where |
| --- | --- |
| The plane can start in the air instead of on the runway, depending on loading order | [`use-airplane-scene.ts:65`](../src/hooks/use-airplane-scene.ts#L65) and [`:80`](../src/hooks/use-airplane-scene.ts#L80) |
| Climbing depends on direction. After a 90 degree turn, dragging down barely changes the height, and after 180 degrees it makes the plane descend. The pitch is applied around the world's X axis, not the plane's own | [`use-airplane-scene.ts:89-91`](../src/hooks/use-airplane-scene.ts#L89-L91) |
| The plane flies through mountains and buildings. Only the flat ground level stops it | [`use-airplane-scene.ts:92`](../src/hooks/use-airplane-scene.ts#L92) |
| There is no gravity or takeoff speed. Height changes only when the nose points up or down and the plane is moving | [`use-airplane-scene.ts:93`](../src/hooks/use-airplane-scene.ts#L93) |
| The camera shape is set once, so it does not adapt if the canvas changes size | [`use-airplane-scene.ts:48`](../src/hooks/use-airplane-scene.ts#L48) |

## 16. Where to change things

| To change | Edit |
| --- | --- |
| Top speed | [`speed-throttle.tsx:21`](../src/components/speed-throttle.tsx#L21) |
| How fast the plane turns | `TURN_SPEED` in [`use-airplane-scene.ts:31`](../src/hooks/use-airplane-scene.ts#L31) |
| How far it tilts, and how quickly | [`turn-left-button.tsx:18-24`](../src/components/turn-left-button.tsx#L18-L24) |
| Drag sensitivity | `0.002` in [`use-airplane-scene.ts:89-90`](../src/hooks/use-airplane-scene.ts#L89-L90) |
| Camera distance and height | `CAMERA_OFFSET` in [`use-airplane-scene.ts:28`](../src/hooks/use-airplane-scene.ts#L28) |
| Sky color and fog | [`use-airplane-scene.ts:21`](../src/hooks/use-airplane-scene.ts#L21) and [`:53`](../src/hooks/use-airplane-scene.ts#L53) |
| Mountain height and ground level | `PEAK` and `GROUND_Y` in [`terrain.ts:7-8`](../src/lib/terrain.ts#L7-L8) |
| Airport layout | [`airport.ts:25-32`](../src/lib/airport.ts#L25-L32) |
| Airplane size | [`load-airplane.ts:49`](../src/lib/load-airplane.ts#L49) |
| Airplane model | Replace `assets/models/airplane.glb` |
