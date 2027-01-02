import { useEffect, useState, type RefObject } from "react";
import { type SharedValue } from "react-native-reanimated";
import type { CanvasRef } from "react-native-webgpu";
import * as THREE from "three/webgpu";

import { createAirport } from "@/lib/airport";
import { Airplane } from "@/lib/airplane";
import { makeWebGPURenderer } from "@/lib/make-webgpu-renderer";
import { createTerrain, GROUND_Y } from "@/lib/terrain";

// Height of the plane when its wheels touch the runway
const RUNWAY_Y = GROUND_Y + 0.04 + Airplane.WHEEL_BOTTOM;

// Builds the 3D scene and draws every frame. Returns false if WebGPU is missing.
export function useAirplaneScene(
  ref: RefObject<CanvasRef | null>,
  positionX: SharedValue<number>,
  positionY: SharedValue<number>,
  turningLeftZ: SharedValue<number>,
  SPEED: SharedValue<number>,
  gearOpen: SharedValue<boolean>,
) {
  const [supported, setSupported] = useState(true);
  const SKY = 0xa8d0f0;
  useEffect(() => {
    let cancelled = false;
    let initialized = false;
    let plane: Airplane | undefined;
    let renderer: THREE.WebGPURenderer | undefined;
    // const SPEED = 0.8; // units per second
    let last = 0;
    const CAMERA_OFFSET = new THREE.Vector3(0, 0.3, -1.2); // height, distance behind
    const UP = new THREE.Vector3(0, 1, 0);
    const cameraTarget = new THREE.Vector3();
    const TURN_SPEED = 0.2; // higher turns faster
    let heading = 0;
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

      plane = new Airplane();
      plane.position.set(0, RUNWAY_Y, 0); // start on the runway
      scene.add(plane);

      renderer = makeWebGPURenderer(context);
      await renderer.init();
      initialized = true;

      if (cancelled) {
        renderer.dispose();
        return;
      }

      renderer.setAnimationLoop((time) => {
        const dt = last ? Math.min((time - last) / 1000, 0.05) : 0;
        last = time;
        if (plane) {
          if (gearOpen.get()) plane.openGear();
          else plane.closeGear();
          plane.update(dt);

          // turn first, then move
          const bank = turningLeftZ.get();
          heading -= bank * TURN_SPEED * dt;
          plane.rotation.x = positionX.value * 0.002;
          plane.rotation.y = -(3.1 - positionY.value * 0.002) + heading;
          plane.rotation.z = bank;
          plane.position.y = Math.max(plane.position.y, RUNWAY_Y);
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
    })();

    return () => {
      cancelled = true;
      plane?.dispose();
      if (initialized) {
        renderer?.setAnimationLoop(null);
        renderer?.dispose();
      }
    };
  }, []);

  return supported;
}
