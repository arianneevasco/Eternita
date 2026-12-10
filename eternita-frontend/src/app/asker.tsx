import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useRouter } from "expo-router";
import { AskerHomeScreen } from "../screens/asker/AskerHomeScreen";
import { getCurrentProfile } from "../features/account/api";
import { getFirebaseAuth, onIdTokenChanged, signOut } from "../features/account/firebase";

export default function AskerHomeRoute() {
  const router = useRouter();
  const [credentials, setCredentials] = useState<{ idToken: string; ownerUid: string }>();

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
          if (!profile.ownerUid) throw new Error("This account is not linked to an owner.");
          setCredentials({ idToken, ownerUid: profile.ownerUid });
        } catch {
          await signOut(getFirebaseAuth());
          router.replace("/sign-in");
        }
      });
    } catch { router.replace("/sign-in"); }
    return () => { active = false; unsubscribe(); };
  }, [router]);

  if (!credentials) return <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}><ActivityIndicator /></View>;
  return <AskerHomeScreen
    {...credentials}
    onSignOut={async () => { await signOut(getFirebaseAuth()); router.replace("/sign-in"); }}
    onNavigateToOwner={() => router.replace("/owner")}
    onOpenAssistant={() => router.push("/assistant")}
  />;
}
