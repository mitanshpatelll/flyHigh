import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Canvas, type CanvasRef } from "react-native-webgpu";
import * as THREE from "three/webgpu";

import { loadAirplane } from "@/lib/load-airplane";
import { makeWebGPURenderer } from "@/lib/make-webgpu-renderer";
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";

export default function AirplaneScreen() {
  const ref = useRef<CanvasRef>(null);
  const [lastLocation, setLastLocauseState] = useState<{
    X: number;
    Y: number;
  }>({ X: 0, Y: 0 });
  const positionX = useSharedValue(lastLocation.X);
  const positionY = useSharedValue(lastLocation.Y);

  const panGesture = usePanGesture({
    onUpdate: (e) => {
      positionX.value = e.translationY + lastLocation.X;
      positionY.value = e.translationX + lastLocation.Y;
    },
    onDeactivate: () => {
      setLastLocauseState({ X: positionX.value, Y: positionY.value });
    },
  });

  useEffect(() => console.log(lastLocation), [lastLocation]);

  useEffect(() => {
    let cancelled = false;
    let initialized = false;
    let renderer: THREE.WebGPURenderer | undefined;
    const SPEED = 0.8; // units per second
    let last = 0;
    void (async () => {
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

      let plane: THREE.Group | undefined;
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
      grid.position.y = 0;
      scene.add(grid);

      renderer.setAnimationLoop((time) => {
        const dt = last ? Math.min((time - last) / 1000, 0.05) : 0;
        last = time;

        if (plane) {
          // turn first, then move
          plane.rotation.x = 0 + positionX.value * 0.002;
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
        context.present();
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
  return (
    <GestureHandlerRootView>
      <View style={{ flex: 1 }}>
        <GestureDetector gesture={panGesture}>
          <Canvas ref={ref} style={{ flex: 1 }} />
        </GestureDetector>
      </View>
    </GestureHandlerRootView>
  );
}
