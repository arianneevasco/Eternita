import { Feather } from "@expo/vector-icons";
import { useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { EternitaButton } from "../components/EternitaButton";
import { EternitaFrame } from "../components/EternitaFrame";

type Props = {
  onSendReset: (email: string) => Promise<void>;
  onBack: () => void;
};

export function ForgotPasswordScreen({ onSendReset, onBack }: Props) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [message, setMessage] = useState("");
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;

  async function sendReset() {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError("Enter your email address first.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    setError("");
    setMessage("");
    setIsSending(true);
    try {
      await onSendReset(cleanEmail);
      setMessage("Password reset link sent. If it's not in your inbox, please check your spam folder.");
      setEmail("");
    } catch (resetError) {
      setError("We couldn’t send a reset email. Please try again.");
    } finally {
      setIsSending(false);
    }
  }

  return (
    <EternitaFrame>
      <View style={[styles.content, isDesktop && styles.desktopContent]}>
        <View style={[styles.hero, isDesktop && styles.desktopHero]}>
          <Text style={[styles.brand, isDesktop && styles.desktopBrand]}>
            Eternita
          </Text>
          <Text style={styles.title}>Forgot Password</Text>
          <Text style={[styles.note, isDesktop && styles.desktopNote]}>
            Enter your email and we’ll send a reset link to your inbox.
          </Text>
        </View>

        <View style={[styles.form, isDesktop && styles.desktopForm]}>
          <TextInput
            accessibilityLabel="Email"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="Email"
            placeholderTextColor="#FFF1DD"
            style={[styles.input, isDesktop && styles.desktopInput]}
            value={email}
          />
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          {message ? (
            <Text accessibilityLiveRegion="polite" style={styles.messageText}>
              {message}
            </Text>
          ) : null}
          <EternitaButton
            title={isSending ? "Sending..." : "Send reset link"}
            onPress={sendReset}
            disabled={isSending}
          />
          <EternitaButton title="Back to sign in" onPress={onBack} variant="secondary" />
        </View>
      </View>
    </EternitaFrame>
  );
}

const styles = StyleSheet.create({
  content: {
    width: "100%",
    justifyContent: "center",
    gap: 14,
  },
  desktopContent: {
    maxWidth: 1120,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 72,
  },
  hero: {
    gap: 14,
  },
  desktopHero: {
    flex: 1,
  },
  form: {
    gap: 14,
  },
  desktopForm: {
    flex: 1,
    maxWidth: 520,
  },
  brand: {
    color: "#FFF7EA",
    fontFamily: "EternitaDisplay",
    fontSize: 54,
    textAlign: "center",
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
  note: {
    color: "#D8BE9E",
    fontFamily: "Georgia",
    fontSize: 14,
    lineHeight: 19,
    textAlign: "center",
  },
  desktopNote: {
    textAlign: "left",
    marginTop: 16,
  },
  input: {
    minHeight: 52,
    borderWidth: 2,
    borderColor: "#965316",
    borderRadius: 14,
    backgroundColor: "#B8752F",
    color: "#FFF7EA",
    fontSize: 16,
    paddingHorizontal: 16,
  },
  desktopInput: {
    fontSize: 15,
  },
  error: {
    color: "#FFD1C8",
    fontSize: 14,
    textAlign: "center",
  },
  messageText: {
    color: "#D8BE9E",
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
});