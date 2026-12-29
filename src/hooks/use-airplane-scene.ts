import { type RefObject, useEffect, useState } from "react";
import type { SharedValue } from "react-native-reanimated";
import type { CanvasRef } from "react-native-webgpu";
import * as THREE from "three/webgpu";

import { loadAirplane } from "@/lib/load-airplane";
import { makeWebGPURenderer } from "@/lib/make-webgpu-renderer";

// Builds the 3D scene and draws every frame. Returns false if WebGPU is missing.
export function useAirplaneScene(
  ref: RefObject<CanvasRef | null>,
  positionX: SharedValue<number>,
  positionY: SharedValue<number>,
  turningLeftZ: SharedValue<number>,
) {
  const [supported, setSupported] = useState(true);
  let plane: THREE.Group | undefined;

  useEffect(() => {
    let cancelled = false;
    let initialized = false;
    let renderer: THREE.WebGPURenderer | undefined;
    const SPEED = 0.8; // units per second
    let last = 0;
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

      const { width, height } = context.canvas;
      const camera = new THREE.PerspectiveCamera(70, width / height, 0.01, 10);
      camera.position.z = 1;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#111827");

      scene.add(new THREE.AmbientLight(0xffffff, 1.5));
      const sun = new THREE.DirectionalLight(0xffffff, 3);
      sun.position.set(2, 3, 4);
      scene.add(sun);

      loadAirplane()
        .then((p) => {
          if (cancelled) return;
          p.position.set(0, 3.1, 0);
          plane = p;
          scene.add(p);
        })
        .catch((e) => console.error("Airplane failed to load", e));

      renderer = makeWebGPURenderer(context);
      await renderer.init();
      initialized = true;

      if (cancelled) {
        renderer.dispose();
        return;
      }
      const grid = new THREE.GridHelper(100, 100);
      grid.position.y = -1;
      scene.add(grid);

      renderer.setAnimationLoop((time) => {
        const dt = last ? Math.min((time - last) / 1000, 0.05) : 0;
        last = time;

        if (plane) {
          // turn first, then move
          plane.rotation.x = positionX.value * 0.002;
          plane.rotation.y = -(3.1 - positionY.value * 0.002);
          plane.translateZ(SPEED * dt);

          // camera follows the plane
          camera.position.set(
            plane.position.x,
            plane.position.y + 0.3,
            plane.position.z + 1.2,
          );
          camera.lookAt(plane.position);
        }

        renderer?.render(scene, camera);
        context.present(); // without this, nothing shows on screen
      });
    })();

    return () => {
      cancelled = true;
      if (initialized) {
        renderer?.setAnimationLoop(null);
        renderer?.dispose();
      }
    };
  }, []);

  // Not finished: this runs once, before the plane has loaded, so it does nothing yet
  useEffect(() => {
    if (plane) plane.rotateZ(turningLeftZ.value);
  }, [turningLeftZ]);

  return supported;
}
