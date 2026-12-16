import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from "react-native";
import { confirmPasswordReset, verifyPasswordResetCode } from "firebase/auth";
import { EternitaButton } from "../components/EternitaButton";
import { EternitaFrame } from "../components/EternitaFrame";
import { getFirebaseAuth } from "../features/account/firebase";

type ResetPasswordParams = {
  mode?: string | string[];
  oobCode?: string | string[];
};

function firstParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function getResetErrorMessage(error: unknown) {
  const code = error && typeof error === "object" && "code" in error
    && typeof error.code === "string" ? error.code : "";
  if (code === "auth/expired-action-code" || code === "auth/invalid-action-code") {
    return "This reset link is invalid or expired. Request a new password reset email.";
  }
  if (code === "auth/weak-password") {
    return "Choose a stronger password with at least 8 characters.";
  }
  if (code === "auth/too-many-requests") {
    return "Too many attempts. Please wait and try again.";
  }
  return "Could not reset your password. Request a new reset email and try again.";
}

export default function ResetPasswordRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<ResetPasswordParams>();
  const mode = firstParam(params.mode);
  const actionCode = firstParam(params.oobCode);
  const validLink = mode === "resetPassword" && Boolean(actionCode);
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [verifying, setVerifying] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!validLink || !actionCode) return () => { active = false; };

    void verifyPasswordResetCode(getFirebaseAuth(), actionCode)
      .then((accountEmail) => {
        if (active) setEmail(accountEmail);
      })
      .catch((reason: unknown) => {
        if (active) setError(getResetErrorMessage(reason));
      })
      .finally(() => {
        if (active) setVerifying(false);
      });
    return () => { active = false; };
  }, [actionCode, validLink]);

  async function submit() {
    setError("");
    if (!newPassword || !confirmPassword) {
      setError("Enter and confirm your new password.");
      return;
    }
    if (newPassword.length < 8) {
      setError("Your new password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }
    if (!actionCode) {
      setError("This password reset link is invalid. Request a new one.");
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(getFirebaseAuth(), actionCode, newPassword);
      setNewPassword("");
      setConfirmPassword("");
      setComplete(true);
    } catch (reason) {
      setError(getResetErrorMessage(reason));
    } finally {
      setSubmitting(false);
    }
  }

  const displayedError = validLink
    ? error
    : "This password reset link is invalid. Request a new one.";
  const isVerifying = validLink && verifying;

  return <EternitaFrame>
    <View style={styles.content}>
      <Text style={styles.brand}>Eternita</Text>
      <Text style={styles.title}>Reset password</Text>
      {isVerifying ? <ActivityIndicator color={COLORS.accent} /> : null}
      {!isVerifying && email ? <Text style={styles.copy}>Set a new password for {email}.</Text> : null}
      {!isVerifying && !displayedError && !complete ? <>
        <Text style={styles.copy}>Use at least 8 characters, then enter it again to confirm.</Text>
        <TextInput
          value={newPassword}
          onChangeText={setNewPassword}
          placeholder="New password"
          placeholderTextColor={COLORS.muted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          maxLength={128}
          style={styles.input}
          accessibilityLabel="New password"
        />
        <TextInput
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          placeholder="Confirm new password"
          placeholderTextColor={COLORS.muted}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          maxLength={128}
          style={styles.input}
          accessibilityLabel="Confirm new password"
        />
      </> : null}
      {displayedError ? <Text accessibilityRole="alert" style={styles.error}>{displayedError}</Text> : null}
      {complete ? <Text accessibilityRole="status" style={styles.success}>Your password has been reset. Sign in with your new password.</Text> : null}
      {!isVerifying && !displayedError && !complete ? <EternitaButton
        title={submitting ? "Updating password..." : "Set new password"}
        onPress={() => void submit()}
        disabled={submitting}
      /> : null}
      {!isVerifying && (displayedError || complete) ? <EternitaButton
        title="Back to sign in"
        onPress={() => router.replace("/sign-in")}
        variant="secondary"
      /> : null}
    </View>
  </EternitaFrame>;
}

const COLORS = {
  accent: "#B96B1D",
  ink: "#3B1E08",
  light: "#FFF7EA",
  muted: "#6B4728",
};

const styles = StyleSheet.create({
  content: { flex: 1, justifyContent: "center", gap: 14, paddingVertical: 28 },
  brand: { color: COLORS.ink, fontFamily: "EternitaDisplay", fontSize: 24, textAlign: "center" },
  title: { color: COLORS.ink, fontFamily: "EternitaDisplayBold", fontSize: 30, textAlign: "center" },
  copy: { color: COLORS.ink, lineHeight: 21, textAlign: "center" },
  input: { borderWidth: 1, borderColor: "#7B4A1A", borderRadius: 10, padding: 12, color: COLORS.ink, backgroundColor: COLORS.light },
  error: { color: "#7A1D12", lineHeight: 20, textAlign: "center" },
  success: { color: "#245C2B", lineHeight: 20, textAlign: "center" },
});
