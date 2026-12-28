import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { Canvas, type CanvasRef } from "react-native-webgpu";
import * as THREE from "three/webgpu";

import { loadAirplane } from "@/lib/load-airplane";
import { makeWebGPURenderer } from "@/lib/make-webgpu-renderer";
import {
    GestureDetector,
    GestureHandlerRootView,
    useLongPressGesture,
    usePanGesture,
} from "react-native-gesture-handler";
import { Easing, useSharedValue, withTiming } from "react-native-reanimated";

export default function AirplaneScreen() {
  const ref = useRef<CanvasRef>(null);
  const [supported, setSupported] = useState(true);
  const [lastLocation, setLastLocauseState] = useState<{
    X: number;
    Y: number;
  }>({ X: 0, Y: 0 });

  let plane: THREE.Group | undefined;
  const easing = Easing.bezier(0.31, 0.04, 0.03, 1.04);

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

  const turningLeftZ = useSharedValue(plane?.position?.z);
  const longPressGesture = useLongPressGesture({
    onBegin: (e) => {
      turningLeftZ.value = withTiming(2, {
        duration: 500,
        easing: easing,
      });
    },
    onDeactivate: (e) => {
      if (!e.canceled) {
        console.log(`Long pressed for ${e.duration} ms!`);
      }
    },
  });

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

  useEffect(() => {
    if (plane) plane?.rotateZ(turningLeftZ.value);
  }, [turningLeftZ]);

  if (!supported) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          backgroundColor: "#111827",
        }}
      >
        <Text style={{ color: "white", fontSize: 16, textAlign: "center" }}>
          WebGPU is not supported on this browser or device.
        </Text>
      </View>
    );
  }

  return (
    <GestureHandlerRootView>
      <GestureDetector gesture={panGesture}>
        <View style={{ flex: 1 }}>
          <Canvas ref={ref} style={{ flex: 1 }} />
          <GestureDetector gesture={longPressGesture}>
            <View
              style={{
                position: "absolute",
                width: 100,
                height: 100,
                bottom: 20,
                left: 20,
                backgroundColor: "red",
              }}
            ></View>
          </GestureDetector>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}
