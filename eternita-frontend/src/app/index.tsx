import { useCallback, useState } from "react";
import { useRouter } from "expo-router";
import { EternitaIntro } from "../components/EternitaIntro";
import { WelcomeScreen } from "../screens/WelcomeScreen";

export default function WelcomeRoute() {
  const router = useRouter();
  const [showIntro, setShowIntro] = useState(true);
  const finishIntro = useCallback(() => setShowIntro(false), []);

  if (showIntro) return <EternitaIntro onFinish={finishIntro} />;

  return (
    <WelcomeScreen
      onGetStarted={() => router.push("/register")}
      onSignIn={() => router.push("/sign-in")}
    />
  );
}
