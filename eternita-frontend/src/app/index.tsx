import { useCallback, useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { onAuthStateChanged } from "firebase/auth";
import { ActivityIndicator, Text, View } from "react-native";
import { EternitaButton } from "../components/EternitaButton";
import { EternitaFrame } from "../components/EternitaFrame";
import { EternitaIntro } from "../components/EternitaIntro";
import { WelcomeScreen } from "../screens/WelcomeScreen";
import { getCurrentProfile, isProfileNotRegistered } from "../features/account/api";
import { getFirebaseAuth } from "../features/account/firebase";

export default function WelcomeRoute() {
  const router = useRouter();
  const [showIntro, setShowIntro] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);
  const [startupError, setStartupError] = useState("");
  const finishIntro = useCallback(() => setShowIntro(false), []);

  // Authentication check runs every render so auth state is tracked consistently.
  // The intro animation is shown after all hooks run, so hook order stays stable.
  useEffect(() => {
    let active = true;
    const auth = getFirebaseAuth();
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!active) return;
      if (!user) {
        setAuthChecked(true);
        return;
      }

      void (async () => {
        try {
          await user.reload();
          if (!active) return;
          const currentUser = auth.currentUser;
          if (!currentUser) {
            setAuthChecked(true);
            return;
          }
          if (!currentUser.emailVerified) {
            router.replace("/verify-email");
            return;
          }

          const profile = await getCurrentProfile(await currentUser.getIdToken(true));
          if (active) router.replace(profile.role === "owner" ? "/owner" : "/asker");
        } catch (error) {
          if (!active) return;
          if (isProfileNotRegistered(error)) {
            router.replace("/register?role=recipient");
            return;
          }
          console.error("Could not restore the signed-in account on app startup.", error);
          setStartupError("We couldn't open your account. Check your connection, then sign in again.");
          setAuthChecked(true);
        }
      })();
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [router]);

  // Show the Eternita opening animation first, then check authentication
  if (showIntro) return <EternitaIntro onFinish={finishIntro} />;

  if (!authChecked) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F3E6D1" }}>
        <ActivityIndicator />
      </View>
    );
  }

  if (startupError) {
    return (
      <EternitaFrame>
        <View style={{ flex: 1, justifyContent: "center", gap: 16 }}>
          <Text style={{ color: "#FFF7EA", fontFamily: "Georgia", fontSize: 16, textAlign: "center" }}>
            {startupError}
          </Text>
          <EternitaButton title="Continue to sign in" onPress={() => router.replace("/sign-in")} />
        </View>
      </EternitaFrame>
    );
  }

  return (
    <WelcomeScreen
      onGetStarted={() => router.push("/register")}
      onSignIn={() => router.push("/sign-in")}
    />
  );
}
