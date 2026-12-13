import { useLocalSearchParams, useRouter } from "expo-router";
import { RegisterScreen } from "../screens/RegisterScreen";
import { getCurrentProfile, isProfileNotRegistered, registerOwner } from "../features/account/api";
import { getFirebaseAuth } from "../features/account/firebase";
import { createUserWithEmailAndPassword, sendEmailVerification, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { InviteJoinError, joinWithInvite } from "../features/people/api";
import AsyncStorage from "@react-native-async-storage/async-storage";

export default function RegisterRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ role?: string }>();
  const initialRole = params.role === "recipient" ? "recipient" : "owner";

  return (
    <RegisterScreen
      initialRole={initialRole}
      onCreateAccount={async (displayName, email, password, role, inviteCode) => {
        if (role === "recipient") {
          const auth = getFirebaseAuth();
          let user = auth.currentUser;
          if (!user || user.email?.toLowerCase() !== email.trim().toLowerCase()) {
            if (user) await signOut(auth);
            user = (await createUserWithEmailAndPassword(auth, email.trim(), password)).user;
          }
          const idToken = await user.getIdToken();
          if (user.emailVerified) {
            try {
              const existingProfile = await getCurrentProfile(idToken);
              if (existingProfile.role === "recipient") {
                if (existingProfile.ownerUid) await AsyncStorage.setItem(`eternita:recipient-owner:${existingProfile.uid}`, existingProfile.ownerUid);
                if (router.canGoBack()) router.dismissAll();
                router.replace("/asker"); return;
              }
              throw new Error("This Firebase account is already registered as an owner.");
            } catch (error) {
              if (!isProfileNotRegistered(error)) throw error;
            }
          }
          try {
            const linkedProfile = await joinWithInvite(idToken, { code: inviteCode.trim().toUpperCase(), name: displayName.trim() });
            if (linkedProfile.ownerUid) {
              await AsyncStorage.setItem(`eternita:recipient-owner:${linkedProfile.uid}`, linkedProfile.ownerUid);
            }
          } catch (error) {
            if (!(error instanceof InviteJoinError && error.reason === "duplicate")) {
              throw error;
            }
          }
          if (!user.emailVerified) {
            await sendEmailVerification(user);
            if (router.canGoBack()) router.dismissAll();
            router.replace("/verify-email");
          } else {
            if (router.canGoBack()) router.dismissAll();
            router.replace("/asker");
          }
          return;
        }

        await registerOwner({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
        });
        // The backend creates the Firebase Auth account and Firestore profile.
        // Sign in only after registration succeeds, then verify the authenticated
        // profile through the protected API before entering the owner area.
        const credential = await signInWithEmailAndPassword(
          getFirebaseAuth(),
          email.trim(),
          password,
        );
        await sendEmailVerification(credential.user);
        if (router.canGoBack()) router.dismissAll();
        router.replace("/verify-email");
      }}
      onBack={() => router.canGoBack() ? router.back() : router.replace("/")}
    />
  );
}
