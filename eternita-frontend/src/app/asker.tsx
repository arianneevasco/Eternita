import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AskerHomeScreen } from "../screens/asker/AskerHomeScreen";
import { getCurrentProfile } from "../features/account/api";
import { getFirebaseAuth, onIdTokenChanged, signOut } from "../features/account/firebase";

export default function AskerHomeRoute() {
  const router = useRouter();
  const [credentials, setCredentials] = useState<{ idToken: string; ownerUid: string }>();
  const [routeError, setRouteError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    try {
      unsubscribe = onIdTokenChanged(getFirebaseAuth(), async (user) => {
        if (!user) { router.replace("/sign-in"); return; }
        try {
          const idToken = await user.getIdToken();
          const profile = await getCurrentProfile(idToken);
          if (!active) return;
          if (profile.role === "owner") { router.replace("/owner"); return; }
          const ownerUid = profile.ownerUid ?? await AsyncStorage.getItem(`eternita:recipient-owner:${user.uid}`);
          if (!ownerUid) {
            setRouteError("Your Asker account is signed in, but the backend did not return its owner link. Ask the backend developer to include ownerUid in GET /auth/me for recipient accounts.");
            return;
          }
          setCredentials({ idToken, ownerUid });
          setRouteError("");
        } catch (error) {
          if (active) setRouteError(error instanceof Error ? error.message : "Could not load your Asker profile.");
        }
      });
    } catch { router.replace("/sign-in"); }
    return () => { active = false; unsubscribe(); };
  }, [retryCount, router]);

  if (!credentials && routeError) return <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 14, backgroundColor: "#F4A455" }}>
    <Text style={{ color: "#3B1E08", fontFamily: "EternitaDisplayBold", fontSize: 24 }}>Could not open Asker</Text>
    <Text accessibilityRole="alert" style={{ maxWidth: 520, color: "#3B1E08", textAlign: "center", lineHeight: 21 }}>{routeError}</Text>
    <Pressable onPress={() => { setRouteError(""); setCredentials(undefined); setRetryCount((value) => value + 1); }} style={{ paddingHorizontal: 20, paddingVertical: 11, borderRadius: 20, backgroundColor: "#A75905" }}><Text style={{ color: "#FFF6EA", fontWeight: "700" }}>Retry</Text></Pressable>
    <Pressable onPress={async () => { await signOut(getFirebaseAuth()); router.replace("/sign-in"); }}><Text style={{ color: "#3B1E08", textDecorationLine: "underline" }}>Sign out</Text></Pressable>
  </View>;
  if (!credentials) return <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}><ActivityIndicator /></View>;
  return <AskerHomeScreen
    {...credentials}
    onSignOut={async () => { await signOut(getFirebaseAuth()); router.replace("/sign-in"); }}
    onNavigateToOwner={() => router.replace("/owner")}
    onOpenAssistant={() => router.push("/assistant")}
  />;
}
