import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Pressable, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Props = { onPress: () => void };

export function AssistantLauncher({ onPress }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.button, { bottom: 86 + insets.bottom }]}
      accessibilityRole="button"
      accessibilityLabel="Open Eternita AI assistant"
      hitSlop={8}
    >
      <MaterialCommunityIcons name="infinity" size={34} color="#F17800" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    position: "absolute",
    right: 14,
    bottom: 86,
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 28,
    borderWidth: 4,
    borderColor: "#9D3F00",
    backgroundColor: "#FFC27E",
    zIndex: 20,
    elevation: 5,
    shadowColor: "#51260A",
    shadowOpacity: 0.25,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
});
