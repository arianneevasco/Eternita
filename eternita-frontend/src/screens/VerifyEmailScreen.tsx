import { Feather } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { EternitaButton } from "../components/EternitaButton";
import { EternitaFrame } from "../components/EternitaFrame";

type Props = {
  username: string;
  email: string;
  onConfirm: () => Promise<void>;
  onAutoCheck: () => Promise<void>;
  onResend: () => Promise<void>;
  onSignOut: () => Promise<void>;
};

export function VerifyEmailScreen({
  username,
  email,
  onConfirm,
  onAutoCheck,
  onResend,
  onSignOut,
}: Props) {
  const [busyAction, setBusyAction] = useState<"confirm" | "resend" | "signOut">();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const { height, width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const isCompact = !isDesktop && height < 760;
  const autoCheckRunning = useRef(false);

  useEffect(() => {
    let active = true;
    const checkVerification = async () => {
      if (autoCheckRunning.current) return;
      autoCheckRunning.current = true;
      try {
        await onAutoCheck();
      } catch (actionError) {
        if (active) {
          setError(actionError instanceof Error ? actionError.message : "Email verification failed. Please try again.");
        }
      } finally {
        autoCheckRunning.current = false;
      }
    };

    void checkVerification();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void checkVerification();
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [onAutoCheck]);

  async function runAction(
    action: "confirm" | "resend" | "signOut",
    callback: () => Promise<void>,
    successMessage?: string,
  ) {
    setBusyAction(action);
    setMessage("");
    setError("");
    try {
      await callback();
      if (successMessage) setMessage(successMessage);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Email verification failed. Please try again.");
    } finally {
      setBusyAction(undefined);
    }
  }

  return (
    <EternitaFrame>
      <View
        style={[
          styles.content,
          isDesktop && styles.desktopContent,
          isCompact && styles.compactContent,
        ]}
      >
        <View
          style={[
            styles.hero,
            isDesktop && styles.desktopHero,
            isCompact && styles.compactHero,
          ]}
        >
          <Text
            style={[
              styles.brand,
              isDesktop && styles.desktopBrand,
              isCompact && styles.compactBrand,
            ]}
          >
            Eternita
          </Text>
          <View style={[styles.mailIcon, isCompact && styles.compactMailIcon]}>
            <Feather
              name="mail"
              size={isCompact ? 28 : 36}
              color="#E29A48"
            />
          </View>
          <Text style={[styles.title, isCompact && styles.compactTitle]}>
            Confirm Your Email
          </Text>
          <Text style={[styles.sentMessage, isCompact && styles.compactSentMessage]}>
            Verify this email address{"\n"}
            <Text style={styles.email}>{email || "your email address"}</Text>
          </Text>
          <Text style={[styles.description, isCompact && styles.compactDescription]}>
            Open the verification email and tap its link. When you return here,
            we will check your verification automatically.
          </Text>
        </View>

        <View
          style={[
            styles.actions,
            isDesktop && styles.desktopActions,
            isCompact && styles.compactActions,
          ]}
        >
          <Text style={[styles.inboxBody, isCompact && styles.compactInboxBody]}>
            Hi {username || "there"}, your account stays locked until this email
            address is verified.
          </Text>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          {message ? <Text accessibilityRole="status" style={styles.resendMessage}>{message}</Text> : null}
          <EternitaButton
            title={busyAction === "confirm" ? "Checking..." : "I've verified my email"}
            onPress={() => void runAction("confirm", onConfirm)}
            disabled={Boolean(busyAction)}
          />
          <EternitaButton
            title={busyAction === "resend" ? "Sending..." : "Resend verification email"}
            onPress={() => void runAction("resend", onResend, "Verification email sent. Check your inbox and spam folder.")}
            variant="secondary"
            disabled={Boolean(busyAction)}
          />
          <EternitaButton
            title={busyAction === "signOut" ? "Signing out..." : "Use a different account"}
            onPress={() => void runAction("signOut", onSignOut)}
            variant="secondary"
            disabled={Boolean(busyAction)}
          />
        </View>
      </View>
    </EternitaFrame>
  );
}

const styles = StyleSheet.create({
  content: {
    width: "100%",
    justifyContent: "center",
    gap: 16,
  },
  compactContent: {
    gap: 8,
  },
  desktopContent: {
    maxWidth: 1120,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 72,
  },
  hero: {
    gap: 16,
  },
  compactHero: {
    gap: 8,
  },
  desktopHero: {
    flex: 1,
  },
  actions: {
    gap: 16,
  },
  compactActions: {
    gap: 8,
  },
  desktopActions: {
    flex: 1,
    maxWidth: 560,
  },
  brand: {
    color: "#FFF7EA",
    fontFamily: "EternitaDisplay",
    fontSize: 54,
    textAlign: "center",
  },
  compactBrand: {
    fontSize: 44,
  },
  desktopBrand: {
    fontSize: 80,
    textAlign: "left",
  },
  title: {
    color: "#FFF7EA",
    fontFamily: "EternitaDisplay",
    fontSize: 22,
    textAlign: "center",
  },
  compactTitle: {
    fontSize: 18,
  },
  sentMessage: {
    color: "#FFF7EA",
    fontFamily: "Georgia",
    fontSize: 16,
    fontWeight: "600",
    lineHeight: 24,
    textAlign: "center",
  },
  compactSentMessage: {
    fontSize: 14,
    lineHeight: 20,
  },
  email: {
    color: "#F4B86E",
  },
  mailIcon: {
    alignItems: "center",
    marginTop: 4,
  },
  compactMailIcon: {
    marginTop: 0,
  },
  description: {
    color: "#FFF1DD",
    fontFamily: "Georgia",
    fontSize: 15,
    lineHeight: 21,
    textAlign: "center",
  },
  compactDescription: {
    fontSize: 13,
    lineHeight: 17,
  },
  inboxBody: {
    color: "#FFF7EA",
    fontFamily: "Georgia",
    fontSize: 15,
    lineHeight: 20,
    marginVertical: 6,
  },
  compactInboxBody: {
    fontSize: 12,
    lineHeight: 16,
    marginVertical: 2,
  },
  error: {
    color: "#FFD1C8",
    fontSize: 13,
    textAlign: "center",
  },
  resendMessage: {
    color: "#FFF1DD",
    fontSize: 13,
    textAlign: "center",
  },
});
