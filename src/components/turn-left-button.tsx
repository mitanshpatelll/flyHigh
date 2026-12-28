import { View } from "react-native";
import {
  GestureDetector,
  useLongPressGesture,
} from "react-native-gesture-handler";
import { Easing, type SharedValue, withTiming } from "react-native-reanimated";

const easing = Easing.bezier(0.31, 0.04, 0.03, 1.04);

// Red square in the bottom-left corner. Hold it to turn left.
export function TurnLeftButton({
  turningLeftZ,
}: {
  turningLeftZ: SharedValue<number>;
}) {
  const longPressGesture = useLongPressGesture({
    onBegin: () => {
      turningLeftZ.value = withTiming(2, { duration: 500, easing });
    },
    onDeactivate: (e) => {
      if (!e.canceled) {
        console.log(`Long pressed for ${e.duration} ms!`);
      }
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
          left: 20,
          backgroundColor: "red",
        }}
      />
    </GestureDetector>
  );
}
