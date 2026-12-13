import { useFocusEffect, useIsFocused, useRouter } from "expo-router";
import { OwnerHomeScreen } from "../screens/owner/OwnerHomeScreen";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import {
  getFirebaseAuth,
  onIdTokenChanged,
  signOut,
} from "../features/account/firebase";
import { getCurrentProfile } from "../features/account/api";

export default function OwnerHomeRoute() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const [idToken, setIdToken] = useState<string>();
  const [uid, setUid] = useState<string>();
  const [authReady, setAuthReady] = useState(false);
  const [autoLockMinutes, setAutoLockMinutes] = useState(5);
  const [lastActivity, setLastActivity] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    const user = getFirebaseAuth().currentUser;
    if (user) {
      void user.getIdToken().then(getCurrentProfile).then((profile) => {
        if (active && profile.role === "owner") {
          setAutoLockMinutes(profile.settings?.autoLockMinutes ?? 5);
          setLastActivity(Date.now());
        }
      }).catch((error: unknown) => {
        if (active) console.error("Could not refresh owner profile settings.", error);
      });
    }
    return () => { active = false; };
  }, []));

  useEffect(() => {
    if (!authReady || !isFocused || !lastActivity) return;
    const timeout = setTimeout(() => {
      void signOut(getFirebaseAuth()).then(() => router.replace("/sign-in"));
    }, autoLockMinutes * 60_000);
    return () => clearTimeout(timeout);
  }, [autoLockMinutes, authReady, isFocused, lastActivity, router]);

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
    <View style={{ flex:  1 }} onTouchStart={() => setLastActivity(Date.now())}>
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
        onOpenProfile={() => router.push("/profile")}
      />
    </View>
  );
}
