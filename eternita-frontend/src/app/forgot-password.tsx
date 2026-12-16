import { useRouter } from "expo-router";
import { ForgotPasswordScreen } from "../screens/ForgotPasswordScreen";
import { getFirebaseAuth } from "../features/account/firebase";
import { sendPasswordResetEmail } from "firebase/auth";

export default function ForgotPasswordRoute() {
  const router = useRouter();

  return (
    <ForgotPasswordScreen
      onSendReset={async (email) => {
        await sendPasswordResetEmail(getFirebaseAuth(), email);
      }}
      onBack={() => router.replace("/sign-in")}
    />
  );
}