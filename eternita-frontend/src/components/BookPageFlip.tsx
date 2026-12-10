import type { Animated as AnimatedType } from "react-native";
import { Animated, StyleSheet, View, useWindowDimensions } from "react-native";
import type { ReactNode } from "react";

type Props = { progress: AnimatedType.Value; children?: ReactNode; top?: number; bottom?: number };

export function BookPageFlip({ progress, children, top = 0, bottom = 0 }: Props) {
  const { width, height } = useWindowDimensions();
  const angle = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: ["0deg", "-90deg", "-180deg"] });
  const slide = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0, -(width / 2)] });
  const shade = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0.32, 0] });
  const fadeOut = progress.interpolate({ inputRange: [0, 0.78, 1], outputRange: [1, 1, 0] });

  return (
    <View pointerEvents="none" style={[styles.overlay, { top, bottom }]}>
      <Animated.View
        style={[
          styles.sheet,
          {
            width: "50%",
            opacity: fadeOut,
            transformOrigin: "left center",
            transform: [{ perspective: 1200 }, { translateX: slide }, { rotateY: angle }],
          },
        ]}
      >
        <View style={styles.paper}>
          <View style={[styles.previousPage, { width, height: height - top - bottom, left: -width / 2 }]}>
            {children}
          </View>
          <Animated.View style={[styles.foldShade, { opacity: shade }]} />
          <View style={styles.foldEdge} />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
    overflow: "hidden",
  },
  sheet: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
  },
  paper: {
    flex: 1,
    borderTopLeftRadius: 3,
    borderBottomLeftRadius: 3,
    borderLeftWidth: 1,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: "#C88843",
    backgroundColor: "rgba(244, 211, 169, 0.08)",
  },
  previousPage: {
    position: "absolute",
    top: 0,
  },
  foldShade: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: 24,
    backgroundColor: "#5A3217",
  },
  foldEdge: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    width: 2,
    backgroundColor: "#A76327",
  },
});
