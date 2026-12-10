import type { ReactNode } from "react";
import {
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";

type Props = {
  children: ReactNode;
};

export function EternitaFrame({ children }: Props) {
  const { height, width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const frameHeight = Math.max(height, 480);

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isDesktop && styles.desktopScrollContent,
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={[
            styles.outerFrame,
            { height: frameHeight, flexGrow: 0 },
            isDesktop
              ? null
              : styles.mobileOuterFrame,
          ]}
        >
          <View
            style={[
              styles.innerFrame,
              !isDesktop && styles.mobileInnerFrame,
            ]}
          >
            <ScrollView
              style={styles.contentViewport}
              contentContainerStyle={styles.contentViewportContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#48280E",
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: "center",
    padding: 0,
  },
  desktopScrollContent: {
    padding: 0,
  },
  outerFrame: {
    width: "100%",
    maxWidth: "100%",
    flexGrow: 1,
    padding: 12,
    borderWidth: 2,
    borderColor: "#A95F1C",
    backgroundColor: "#48280E",
  },
  innerFrame: {
    flex: 1,
    minHeight: 0,
    justifyContent: "center",
    padding: 24,
    borderWidth: 2,
    borderColor: "#D18232",
  },
  contentViewport: {
    flex: 1,
    minHeight: 0,
    width: "100%",
    overflow: "hidden",
  },
  contentViewportContent: {
    flexGrow: 1,
    justifyContent: "center",
  },
  mobileOuterFrame: {
    maxWidth: 480,
    padding: 6,
  },
  mobileInnerFrame: {
    padding: 12,
  },
});
