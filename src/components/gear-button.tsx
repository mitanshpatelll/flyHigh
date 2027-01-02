import { useState } from "react";
import { Pressable, Text } from "react-native";
import type { SharedValue } from "react-native-reanimated";

// Opens and closes the landing gear
export function GearButton({ gearOpen }: { gearOpen: SharedValue<boolean> }) {
  const [open, setOpen] = useState(true);

  const onPress = () => {
    gearOpen.set(!open);
    setOpen(!open);
  };

  return (
    <Pressable
      onPress={onPress}
      style={{
        position: "absolute",
        bottom: 140,
        left: 20,
        padding: 16,
        backgroundColor: "orange",
      }}
    >
      <Text>{open ? "Close gear" : "Open gear"}</Text>
    </Pressable>
  );
}
