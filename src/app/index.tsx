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

      renderer.setAnimationLoop((time) => {
        renderer?.render(scene, camera);
        if (plane) {
          plane.rotation.x = positionX.value * 0.002;
          plane.rotation.y = positionY.value * 0.002;
        }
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
