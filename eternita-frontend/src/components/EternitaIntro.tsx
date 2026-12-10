import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";

type Props = { onFinish: () => void };

export function EternitaIntro({ onFinish }: Props) {
  const [pages] = useState(() => Array.from({ length: 4 }, () => new Animated.Value(0)));
  const [logoProgress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const animation = Animated.sequence([
      Animated.delay(180),
      Animated.stagger(
        470,
        pages.map((progress) => Animated.timing(progress, {
          toValue: 1,
          duration: 620,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: false,
        })),
      ),
      Animated.parallel([
        Animated.timing(logoProgress, {
          toValue: 1,
          duration: 450,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }),
      ]),
      Animated.delay(650),
    ]);

    animation.start(({ finished }) => {
      if (finished) onFinish();
    });
    return () => animation.stop();
  }, [logoProgress, onFinish, pages]);

  return (
    <View style={styles.screen} accessibilityLabel="Eternita opening animation">
      <View style={styles.book}>
        <View style={styles.leftPage} />
        <View style={styles.spine} />
        <View style={styles.rightPage} />
        {pages.map((progress, index) => {
          const rotateY = progress.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "-178deg"] });
          const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [0, -106] });
          const pageColor = progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: ["#FFF1DC", "#D7A46C", "#FFF1DC"] });
          return (
            <Animated.View
              key={index}
              style={[
                styles.flippingPage,
                {
                  zIndex: pages.length - index,
                  backgroundColor: pageColor,
                  transform: [{ perspective: 900 }, { translateX }, { rotateY }],
                },
              ]}
            >
              <View style={styles.pageLines}>
                <View style={styles.pageLine} />
                <View style={styles.pageLine} />
                <View style={[styles.pageLine, styles.shortPageLine]} />
                <View style={styles.pageLine} />
              </View>
            </Animated.View>
          );
        })}
      </View>

      <Animated.View
        style={[
          styles.brand,
          {
            opacity: logoProgress,
            transform: [{ scale: logoProgress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
          },
        ]}
      >
        <MaterialCommunityIcons name="book-open-page-variant-outline" size={42} color="#FFF2DE" />
        <Text style={styles.brandName}>Eternita</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 44,
    backgroundColor: "#48280E",
  },
  book: {
    width: 224,
    height: 150,
    flexDirection: "row",
    alignItems: "stretch",
    position: "relative",
  },
  leftPage: {
    width: 108,
    borderWidth: 2,
    borderColor: "#D18232",
    borderRightWidth: 0,
    borderTopLeftRadius: 10,
    borderBottomLeftRadius: 10,
    backgroundColor: "#F5D2A5",
  },
  spine: {
    width: 4,
    backgroundColor: "#A95F1C",
  },
  rightPage: {
    width: 108,
    borderWidth: 2,
    borderColor: "#D18232",
    borderLeftWidth: 0,
    borderTopRightRadius: 10,
    borderBottomRightRadius: 10,
    backgroundColor: "#F5D2A5",
  },
  flippingPage: {
    position: "absolute",
    top: 2,
    left: 112,
    width: 106,
    height: 146,
    borderWidth: 1,
    borderColor: "#C27C34",
    borderLeftColor: "#D9A365",
    borderTopRightRadius: 8,
    borderBottomRightRadius: 8,
    backgroundColor: "#FFF1DC",
    backfaceVisibility: "visible",
    elevation: 4,
  },
  pageLines: {
    flex: 1,
    justifyContent: "center",
    gap: 14,
    paddingHorizontal: 14,
    opacity: 0.48,
  },
  pageLine: {
    width: "100%",
    height: 1,
    backgroundColor: "#A76E37",
  },
  shortPageLine: {
    width: "68%",
  },
  brand: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  brandName: {
    color: "#FFF2DE",
    fontFamily: "EternitaDisplay",
    fontSize: 42,
  },
});
