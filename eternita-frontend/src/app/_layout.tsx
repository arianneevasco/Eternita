import { BodoniModa_400Regular, BodoniModa_700Bold } from "@expo-google-fonts/bodoni-moda";
import { Caveat_400Regular } from "@expo-google-fonts/caveat";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    EternitaDisplay: BodoniModa_400Regular,
    EternitaDisplayBold: BodoniModa_700Bold,
    EternitaScript: Caveat_400Regular,
  });

  if (fontError) {
    throw fontError;
  }

  if (!fontsLoaded) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }} />
    </SafeAreaProvider>
  );
}
