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
import { ApiError } from "../api/client";

type Props = {
  onCreateAccount: (username: string, email: string, password: string, role: "owner" | "recipient", inviteCode: string) => Promise<void>;
  onBack: () => void;
  initialRole?: "owner" | "recipient";
};

export function RegisterScreen({ onCreateAccount, onBack, initialRole = "owner" }: Props) {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [role, setRole] = useState<"owner" | "recipient">(initialRole);
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { height, width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const isCompact = !isDesktop && (width < 560 || height < 900);

  async function submit() {
    const cleanUsername = username.trim();
    const cleanEmail = email.trim();

    if (!cleanUsername || !cleanEmail || !password || !confirmPassword) {
      setError("Complete all fields to continue.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (role === "recipient" && !inviteCode.trim()) {
      setError("Enter the invitation code shared by the owner.");
      return;
    }

    setError("");
    setIsSubmitting(true);
    try {
      await onCreateAccount(cleanUsername, cleanEmail, password, role, inviteCode.trim().toUpperCase());
    } catch (registerError) {
      const code = (registerError as { code?: string })?.code;
      const accountAlreadyExists =
        code === "auth/email-already-in-use"
        || (registerError instanceof ApiError && registerError.status === 409);
      setError(
        accountAlreadyExists
          ? "An account already uses this email. Please sign in."
          : registerError instanceof Error
            ? registerError.message
            : "We could not create your account. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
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
          <Text style={[styles.title, isCompact && styles.compactTitle]}>
            {role === "owner" ? "Register" : "Join as Asker"}
          </Text>
          {isDesktop ? (
            <>
              <Text style={styles.note}>
                {role === "owner" ? "Use an invented name and fiction details. The PIN is only a backup if your face not recognized." : "Use the invitation code shared by the owner to connect your account."}
              </Text>
              <Text style={styles.demoNote}>
                Your account is created with Firebase secure sign-in.
              </Text>
            </>
          ) : null}
        </View>

        <View
          style={[
            styles.form,
            isDesktop && styles.desktopForm,
            isCompact && styles.compactForm,
          ]}
        >
          <View style={styles.rolePicker} accessibilityRole="radiogroup">
            <Pressable accessibilityRole="radio" accessibilityState={{ selected: role === "owner" }} onPress={() => { setRole("owner"); setError(""); }} style={[styles.roleOption, role === "owner" && styles.roleSelected]}>
              <Text style={[styles.roleText, role === "owner" && styles.roleTextSelected]}>OWNER</Text>
            </Pressable>
            <Pressable accessibilityRole="radio" accessibilityState={{ selected: role === "recipient" }} onPress={() => { setRole("recipient"); setError(""); }} style={[styles.roleOption, role === "recipient" && styles.roleSelected]}>
              <Text style={[styles.roleText, role === "recipient" && styles.roleTextSelected]}>ASKER</Text>
            </Pressable>
          </View>
          <TextInput
            accessibilityLabel="Username"
            autoCapitalize="words"
            onChangeText={setUsername}
            placeholder="Username"
            placeholderTextColor="#FFF1DD"
            style={[styles.input, isCompact && styles.compactInput]}
            value={username}
          />
          <TextInput
            accessibilityLabel="Email"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="Email"
            placeholderTextColor="#FFF1DD"
            style={[styles.input, isCompact && styles.compactInput]}
            value={email}
          />
          {role === "recipient" ? <TextInput
            accessibilityLabel="Invitation code"
            autoCapitalize="characters"
            autoCorrect={false}
            onChangeText={setInviteCode}
            placeholder="Invitation code from the owner"
            placeholderTextColor="#FFF1DD"
            style={[styles.input, isCompact && styles.compactInput]}
            value={inviteCode}
          /> : null}
          <View
            style={[
              styles.passwordField,
              isCompact && styles.compactPasswordField,
            ]}
          >
            <TextInput
              accessibilityLabel="Password (Atleast 8 Character)"
              autoComplete="new-password"
              onChangeText={setPassword}
              placeholder="Password (Atleast 8 Character)"
              placeholderTextColor="#FFF1DD"
              secureTextEntry={!showPasswords}
              style={[
                styles.passwordInput,
                isCompact && styles.compactPasswordInput,
              ]}
              value={password}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                showPasswords ? "Hide passwords" : "Show passwords"
              }
              hitSlop={8}
              onPress={() => setShowPasswords((visible) => !visible)}
            >
              <Feather
                name={showPasswords ? "eye-off" : "eye"}
                size={20}
                color="#FFF7EA"
              />
            </Pressable>
          </View>
          <View
            style={[
              styles.passwordField,
              isCompact && styles.compactPasswordField,
            ]}
          >
            <TextInput
              accessibilityLabel="Confirm password"
              autoComplete="new-password"
              onChangeText={setConfirmPassword}
              placeholder="Confirm password"
              placeholderTextColor="#FFF1DD"
              secureTextEntry={!showConfirmPassword}
              style={[
                styles.passwordInput,
                isCompact && styles.compactPasswordInput,
              ]}
              value={confirmPassword}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                showConfirmPassword ? "Hide confirm password" : "Show confirm password"
              }
              hitSlop={8}
              onPress={() => setShowConfirmPassword((visible) => !visible)}
            >
              <Feather
                name={showConfirmPassword ? "eye-off" : "eye"}
                size={20}
                color="#FFF7EA"
              />
            </Pressable>
          </View>

          {!isDesktop ? (
            <Text style={[styles.note, isCompact && styles.compactNote]}>
              {role === "owner" ? "Use an invented name and fiction details. The PIN is only a backup if your face not recognized." : "Use the invitation code shared by the owner to connect your account."}
            </Text>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <EternitaButton
            title={isSubmitting ? "Creating account..." : "Create Account"}
            onPress={submit}
            disabled={isSubmitting}
          />
          {!isDesktop ? (
            <Text
              style={[styles.demoNote, isCompact && styles.compactDemoNote]}
            >
              Your account is created with Firebase secure sign-in.
            </Text>
          ) : null}
          <EternitaButton title="Back" onPress={onBack} variant="secondary" />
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
  compactContent: {
    gap: 8,
  },
  hero: {
    gap: 14,
  },
  desktopHero: {
    flex: 1,
  },
  compactHero: {
    gap: 8,
  },
  form: {
    gap: 14,
  },
  desktopForm: {
    flex: 1,
    maxWidth: 560,
  },
  compactForm: {
    gap: 8,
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
  compactBrand: {
    fontSize: 46,
  },
  title: {
    color: "#FFF7EA",
    fontFamily: "EternitaDisplay",
    fontSize: 22,
    marginBottom: 8,
    textAlign: "center",
  },
  compactTitle: {
    fontSize: 18,
    marginBottom: 0,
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
  rolePicker: {
    flexDirection: "row",
    alignSelf: "center",
    borderWidth: 1.5,
    borderColor: "#48280E",
    borderRadius: 7,
    overflow: "hidden",
  },
  roleOption: {
    minWidth: 104,
    paddingHorizontal: 16,
    paddingVertical: 7,
    alignItems: "center",
    backgroundColor: "#FFAB58",
    borderWidth: 2,
    borderColor: "transparent",
  },
  roleSelected: {
    backgroundColor: "#995D1F",
    borderColor: "#080604",
  },
  roleText: {
    color: "#48280E",
    fontFamily: "Georgia",
    fontSize: 12,
    fontWeight: "700",
  },
  roleTextSelected: {
    color: "#FFF7EA",
  },
  compactInput: {
    minHeight: 44,
    fontSize: 14,
  },
  passwordField: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#965316",
    borderRadius: 14,
    backgroundColor: "#B8752F",
    paddingHorizontal: 16,
  },
  compactPasswordField: {
    minHeight: 44,
  },
  passwordInput: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
    minHeight: 48,
    color: "#FFF7EA",
    fontSize: 14,
  },
  compactPasswordInput: {
    minHeight: 40,
    fontSize: 12,
  },
  note: {
    color: "#FFF1DD",
    fontFamily: "Georgia",
    fontSize: 14,
    lineHeight: 19,
  },
  compactNote: {
    fontSize: 12,
    lineHeight: 16,
  },
  error: {
    color: "#FFD1C8",
    fontSize: 14,
    textAlign: "center",
  },
  demoNote: {
    color: "#D8BE9E",
    fontSize: 12,
    lineHeight: 17,
    textAlign: "center",
  },
  compactDemoNote: {
    fontSize: 11,
    lineHeight: 14,
  },
});
