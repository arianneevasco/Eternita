import { useRouter } from "expo-router";
import { OwnerHomeScreen } from "../screens/owner/OwnerHomeScreen";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import {
  getFirebaseAuth,
  onIdTokenChanged,
  signOut,
} from "../features/account/firebase";
import { getCurrentProfile } from "../features/account/api";

export default function OwnerHomeRoute() {
  const router = useRouter();
  const [idToken, setIdToken] = useState<string>();
  const [uid, setUid] = useState<string>();
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    try {
      unsubscribe = onIdTokenChanged(getFirebaseAuth(), async (user) => {
        if (!user) {
          router.replace("/sign-in");
          return;
        }
        try {
          const token = await user.getIdToken();
          const profile = await getCurrentProfile(token);
          if (profile.role !== "owner") {
            router.replace("/asker");
            return;
          }
          if (!active) return;
          setIdToken(token);
          setUid(user.uid);
          setAuthReady(true);
        } catch {
          await signOut(getFirebaseAuth());
          router.replace("/sign-in");
        }
      });
    } catch {
      router.replace("/sign-in");
    }
    return () => {
      active = false;
      unsubscribe();
    };
  }, [router]);

  if (!authReady) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F3E6D1" }}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <OwnerHomeScreen
      idToken={idToken}
      ownerUid={uid}
      onSignOut={async () => {
        await signOut(getFirebaseAuth());
        router.replace("/sign-in");
      }}
      onNavigateToAsker={() => router.replace("/asker")}
      onOpenRegister={() => router.push("/second-user-preview")}
      onOpenAssistant={() => router.push("/assistant")}
    />
  );
}
