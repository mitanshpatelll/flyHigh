import { useState } from "react";
import { usePanGesture } from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

// Turns finger drags into steering values for the plane
export function usePanSteering() {
  // Where the last drag ended, so the next one continues from there
  const [lastLocation, setLastLocation] = useState({ X: 0, Y: 0 });

  const positionX = useSharedValue(lastLocation.X);
  const positionY = useSharedValue(lastLocation.Y);

  const panGesture = usePanGesture({
    // Swapped on purpose: dragging up/down rotates around X, left/right around Y
    onUpdate: (e) => {
      positionX.value = e.translationY + lastLocation.X;
      positionY.value = e.translationX + lastLocation.Y;
    },
    onDeactivate: () => {
      scheduleOnRN(setLastLocation, {
        X: positionX.value,
        Y: positionY.value,
      });
    },
  });

  return { panGesture, positionX, positionY };
}
