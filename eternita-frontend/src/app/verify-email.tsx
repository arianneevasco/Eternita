import { useCallback } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { VerifyEmailScreen } from "../screens/VerifyEmailScreen";
import { getCurrentProfile } from "../features/account/api";
import { getFirebaseAuth, signOut } from "../features/account/firebase";
import { sendEmailVerification } from "firebase/auth";

export default function VerifyEmailRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ username?: string; email?: string }>();
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  const username = user?.displayName
    || (typeof params.username === "string" ? params.username : "");
  const email = user?.email
    || (typeof params.email === "string" ? params.email : "");

  const checkVerification = useCallback(async (showUnverifiedError: boolean) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      if (showUnverifiedError) throw new Error("Your sign-in session expired. Please sign in again.");
      return;
    }

    await currentUser.reload();
    const refreshedUser = auth.currentUser;
    if (!refreshedUser?.emailVerified) {
      if (showUnverifiedError) {
        throw new Error("Your email is not verified yet. Open the link in your email, then try again.");
      }
      return;
    }

    const profile = await getCurrentProfile(await refreshedUser.getIdToken(true));
    if (router.canGoBack()) router.dismissAll();
    router.replace(profile.role === "owner" ? "/owner" : "/asker");
  }, [auth, router]);

  return (
    <VerifyEmailScreen
      username={username}
      email={email}
      onConfirm={() => checkVerification(true)}
      onAutoCheck={() => checkVerification(false)}
      onResend={async () => {
        const currentUser = auth.currentUser;
        if (!currentUser) throw new Error("Your sign-in session expired. Please sign in again.");
        if (currentUser.emailVerified) throw new Error("This email is already verified.");
        await sendEmailVerification(currentUser);
      }}
      onSignOut={async () => {
        await signOut(auth);
        if (router.canGoBack()) router.dismissAll();
        router.replace("/sign-in");
      }}
    />
  );
}
