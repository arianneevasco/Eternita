import { useRouter } from "expo-router";
import { SignInScreen } from "../screens/SignInScreen";
import { getFirebaseAuth } from "../features/account/firebase";
import { signInWithEmailAndPassword } from "firebase/auth";
import { getCurrentProfile, isProfileNotRegistered } from "../features/account/api";

export default function SignInRoute() {
  const router = useRouter();
  return (
    <SignInScreen
      onSignIn={async (email, password) => {
        const credential = await signInWithEmailAndPassword(
          getFirebaseAuth(),
          email,
          password,
        );
        let profile;
        try {
          profile = await getCurrentProfile(await credential.user.getIdToken());
        } catch (error) {
          if (isProfileNotRegistered(error)) {
            router.replace("/register?role=recipient");
            return;
          }
          throw error;
        }
        router.dismissAll();
        router.replace(profile.role === "owner" ? "/owner" : "/asker");
      }}
      onRegister={() => router.push("/register")}
      onJoinInvite={() => router.push("/register?role=recipient")}
    />
  );
}
