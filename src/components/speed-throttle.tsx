import { View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";

export function SpeedThrottle() {
  const speedGesture = usePanGesture({
    onUpdate: () => {},
  });
  return (
    <GestureDetector gesture={speedGesture}>
      <View
        style={{
          position: "absolute",
          width: 100,
          height: 100,
          bottom: 20,
          right: 20,
          backgroundColor: "red",
        }}
      />
    </GestureDetector>
  );
}
