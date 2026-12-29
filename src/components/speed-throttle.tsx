import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

const MAX_TRAVEL = 160; // 200-40

export function SpeedThrottle({ SPEED }: { SPEED: SharedValue<number> }) {
  const [percentage, setPercentage] = useState<number>(0);
  const positionY = useSharedValue(0);
  const startY = useSharedValue(0);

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

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: positionY.value }],
  }));

  return (
    <View
      style={{
        position: "absolute",
        width: 80,
        height: 210,
        bottom: 20,
        right: 20,
        backgroundColor: "green",
        padding: 5,
      }}
    >
      <GestureDetector gesture={speedGesture}>
        <Animated.View style={[styles.speedButton, animatedStyle]}>
          <Animated.Text>{percentage}</Animated.Text>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  speedButton: {
    position: "absolute",
    width: 70,
    height: 40,
    backgroundColor: "blue",
    bottom: 5,
  },
});
