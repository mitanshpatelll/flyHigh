import { Text, View } from "react-native";

// Shown instead of the game when there is no WebGPU
export function WebGPUUnsupported() {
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
