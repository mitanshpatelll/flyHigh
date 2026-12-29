import { View } from "react-native";
import {
  GestureDetector,
  useLongPressGesture,
} from "react-native-gesture-handler";
import { withTiming, type SharedValue } from "react-native-reanimated";

// Red square in the bottom-left corner. Hold it to turn left.
export function TurnLeftButton({
  turningLeftZ,
  button,
}: {
  turningLeftZ: SharedValue<number>;
  button: String;
}) {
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

  return (
    <GestureDetector gesture={longPressGesture}>
      <View
        style={{
          position: "absolute",
          width: 100,
          height: 100,
          bottom: 20,
          left: button == "right" ? 140 : 20,
          backgroundColor: "red",
        }}
      />
    </GestureDetector>
  );
}
