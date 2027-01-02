import { useRef } from "react";
import { View } from "react-native";
import {
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import { Canvas, type CanvasRef } from "react-native-webgpu";

import { GearButton } from "@/components/gear-button";
import { SpeedThrottle } from "@/components/speed-throttle";
import { TurnLeftButton } from "@/components/turn-left-button";
import { WebGPUUnsupported } from "@/components/webgpu-unsupported";
import { useAirplaneScene } from "@/hooks/use-airplane-scene";
import { usePanSteering } from "@/hooks/use-pan-steering";

// Home screen: only puts the pieces together
export default function AirplaneScreen() {
  const ref = useRef<CanvasRef>(null);
  const { panGesture, positionX, positionY } = usePanSteering();
  const turningLeftZ = useSharedValue(0);
  const SPEED = useSharedValue(0);
  const gearOpen = useSharedValue(true);
  const supported = useAirplaneScene(
    ref,
    positionX,
    positionY,
    turningLeftZ,
    SPEED,
    gearOpen,
  );

  if (!supported) return <WebGPUUnsupported />;

  return (
    <GestureHandlerRootView>
      <GestureDetector gesture={panGesture}>
        <View style={{ flex: 1 }}>
          <Canvas ref={ref} style={{ flex: 1 }} />
          <TurnLeftButton turningLeftZ={turningLeftZ} button={"left"} />
          <TurnLeftButton turningLeftZ={turningLeftZ} button={"right"} />
          <SpeedThrottle SPEED={SPEED} />
          <GearButton gearOpen={gearOpen} />
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}
