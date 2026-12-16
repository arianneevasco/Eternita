import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "firebase/auth";
import { ApiError } from "../api/client";
import { getCurrentProfile, updateProfile, type UserRole } from "../features/account/api";
import { getFirebaseAuth, onIdTokenChanged, signOut } from "../features/account/firebase";

export default function ProfileSettingsRoute() {
  const router = useRouter();
  const [idToken, setIdToken] = useState<string>();
  const [role, setRole] = useState<UserRole>();
  const [email, setEmail] = useState("");
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [reminderTime, setReminderTime] = useState("20:00");
  const [autoLockMinutes, setAutoLockMinutes] = useState("5");
  const [autoLockDuration, setAutoLockDuration] = useState(5);
  const [lastActivity, setLastActivity] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");

  useEffect(() => {
    let active = true;
    const unsubscribe = onIdTokenChanged(getFirebaseAuth(), async (user) => {
      if (!user) {
        router.replace("/sign-in");
        return;
      }
      try {
        const token = await user.getIdToken();
        const profile = await getCurrentProfile(token);
        if (!active) return;
        setIdToken(token);
        setRole(profile.role);
        setEmail(user.email ?? "");
        setHandle(profile.handle);
        setDisplayName(profile.name);
        setReminderTime(profile.settings?.reminderTime ?? "20:00");
        setAutoLockMinutes(String(profile.settings?.autoLockMinutes ?? 5));
        setAutoLockDuration(profile.settings?.autoLockMinutes ?? 5);
        setLastActivity(Date.now());
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Could not load profile settings.");
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [router]);

  useEffect(() => {
    if (role !== "owner" || loading || !idToken || !lastActivity) return;
    const timeout = setTimeout(() => {
      void signOut(getFirebaseAuth())
        .then(() => router.replace("/sign-in"))
        .catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not end the inactive session."));
    }, autoLockDuration * 60_000);
    return () => clearTimeout(timeout);
  }, [autoLockDuration, idToken, lastActivity, loading, role, router]);

  function goBack() {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(role === "owner" ? "/owner" : "/asker");
  }

  async function save() {
    if (!idToken || role !== "owner") return;
    const errors: Record<string, string> = {};
    const name = displayName.trim();
    const minutes = Number(autoLockMinutes);
    if (!name || name.length > 100) errors.displayName = "Enter a name between 1 and 100 characters.";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(reminderTime)) errors.reminderTime = "Use 24-hour time, such as 20:00.";
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) errors.autoLockMinutes = "Enter a whole number from 1 to 1440.";
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    setSaving(true);
    setMessage("");
    try {
      await updateProfile(idToken, { displayName: name, reminderTime, autoLockMinutes: minutes });
      await getCurrentProfile(idToken);
      goBack();
    } catch (error) {
      if (error instanceof ApiError && error.errors && typeof error.errors === "object") {
        const backendErrors = error.errors as Record<string, unknown>;
        setFieldErrors(Object.fromEntries(Object.entries(backendErrors).map(([field, value]) => [
          field,
          Array.isArray(value) ? value.join(", ") : String(value),
        ])));
      } else {
        setMessage(error instanceof Error ? error.message : "Could not save profile settings.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function changePassword() {
    setPasswordError("");
    setPasswordMessage("");
    if (!currentPassword || !newPassword || !confirmNewPassword) {
      setPasswordError("Complete all password fields.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("Your new password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("The new passwords do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("Your new password must be different from your current password.");
      return;
    }

    const user = getFirebaseAuth().currentUser;
    if (!user?.email || !user.providerData.some((provider) => provider.providerId === "password")) {
      setPasswordError("Password changes are unavailable for this sign-in method.");
      return;
    }

    setChangingPassword(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordMessage("Your password has been updated.");
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error
        && typeof error.code === "string" ? error.code : "";
      if (code === "auth/invalid-credential" || code === "auth/wrong-password") {
        setPasswordError("Your current password is incorrect.");
      } else if (code === "auth/weak-password") {
        setPasswordError("Choose a stronger password.");
      } else if (code === "auth/requires-recent-login") {
        setPasswordError("Please sign in again, then try changing your password.");
      } else if (code === "auth/too-many-requests") {
        setPasswordError("Too many attempts. Please wait and try again.");
      } else {
        setPasswordError(error instanceof Error ? error.message : "Could not update your password.");
      }
    } finally {
      setChangingPassword(false);
    }
  }

  if (loading) return <View style={styles.center}><ActivityIndicator color={COLORS.ink} /></View>;

  return <ScrollView onTouchStart={() => setLastActivity(Date.now())} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <View style={styles.header}>
      <Pressable onPress={goBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Go back">
        <MaterialCommunityIcons name="arrow-left" size={20} color={COLORS.ink} />
        <Text style={styles.backText}>Back</Text>
      </Pressable>
      <View style={styles.brand}>
        <MaterialCommunityIcons name="book-open-page-variant-outline" size={22} color={COLORS.ink} />
        <Text style={styles.brandText}>Eternita</Text>
      </View>
    </View>

    <Text style={styles.title}>Profile settings</Text>
    <Text style={styles.subtitle}>Your account information and preferences</Text>

    <View style={styles.card}>
      <View style={styles.cardHeading}>
        <MaterialCommunityIcons name="account-circle-outline" size={22} color={COLORS.accent} />
        <Text style={styles.cardTitle}>Account information</Text>
      </View>
      <ProfileField label="Name" value={displayName || "Not provided"} />
      <ProfileField label="Email" value={email || "Not available"} />
      <ProfileField label="Handle" value={handle || "Not provided"} />
      <ProfileField label="Account type" value={role === "owner" ? "Owner" : role === "recipient" ? "Asker" : "Unknown"} />
    </View>

    <View style={styles.card}>
      <View style={styles.cardHeading}>
        <MaterialCommunityIcons name="lock-reset" size={21} color={COLORS.accent} />
        <Text style={styles.cardTitle}>Change password</Text>
      </View>
      <Text style={styles.label}>Current password</Text>
      <TextInput
        value={currentPassword}
        onChangeText={setCurrentPassword}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={128}
        style={styles.input}
        accessibilityLabel="Current password"
      />
      <Text style={styles.label}>New password</Text>
      <TextInput
        value={newPassword}
        onChangeText={setNewPassword}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={128}
        style={styles.input}
        accessibilityLabel="New password"
      />
      <Text style={styles.label}>Confirm new password</Text>
      <TextInput
        value={confirmNewPassword}
        onChangeText={setConfirmNewPassword}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={128}
        style={styles.input}
        accessibilityLabel="Confirm new password"
      />
      <Text style={styles.help}>Use at least 8 characters. Your new password must differ from your current one.</Text>
      {passwordError ? <Text accessibilityRole="alert" style={styles.error}>{passwordError}</Text> : null}
      {passwordMessage ? <Text accessibilityRole="status" style={styles.success}>{passwordMessage}</Text> : null}
      <Pressable
        onPress={() => void changePassword()}
        disabled={changingPassword || !idToken}
        style={[styles.button, styles.save, (changingPassword || !idToken) && styles.disabled]}
        accessibilityRole="button"
      >
        <Text style={styles.buttonText}>{changingPassword ? "Updating..." : "Change password"}</Text>
      </Pressable>
    </View>

    {role === "owner" ? <View style={styles.card}>
      <View style={styles.cardHeading}>
        <MaterialCommunityIcons name="cog-outline" size={21} color={COLORS.accent} />
        <Text style={styles.cardTitle}>Owner preferences</Text>
      </View>
      <Text style={styles.label}>Display name</Text>
      <TextInput value={displayName} onChangeText={setDisplayName} maxLength={100} style={styles.input} accessibilityLabel="Display name" />
      {fieldErrors.displayName ? <Text style={styles.error}>{fieldErrors.displayName}</Text> : null}
      <Text style={styles.label}>Reminder time (24-hour)</Text>
      <TextInput value={reminderTime} onChangeText={setReminderTime} placeholder="20:00" style={styles.input} accessibilityLabel="Reminder time" />
      {fieldErrors.reminderTime ? <Text style={styles.error}>{fieldErrors.reminderTime}</Text> : null}
      <Text style={styles.label}>Auto-lock after inactivity (minutes)</Text>
      <TextInput value={autoLockMinutes} onChangeText={setAutoLockMinutes} keyboardType="number-pad" style={styles.input} accessibilityLabel="Auto-lock minutes" />
      {fieldErrors.autoLockMinutes ? <Text style={styles.error}>{fieldErrors.autoLockMinutes}</Text> : null}
      <Text style={styles.help}>The owner session signs out after this period without activity.</Text>
    </View> : role === "recipient" ? <View style={styles.infoCard}>
      <MaterialCommunityIcons name="information-outline" size={20} color={COLORS.accent} />
      <Text style={styles.infoText}>Your profile information is managed through your linked Asker account.</Text>
    </View> : null}

    {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
    {role === "owner" ? <View style={styles.actions}>
      <Pressable onPress={goBack} disabled={saving} style={[styles.button, styles.cancel]}><Text style={styles.buttonText}>Cancel</Text></Pressable>
      <Pressable onPress={save} disabled={saving || !idToken} style={[styles.button, styles.save, (saving || !idToken) && styles.disabled]}><Text style={styles.buttonText}>{saving ? "Saving..." : "Save settings"}</Text></Pressable>
    </View> : null}
  </ScrollView>;
}

function ProfileField({ label, value }: { label: string; value: string }) {
  return <View style={styles.profileField}>
    <Text style={styles.profileLabel}>{label}</Text>
    <Text selectable style={styles.profileValue}>{value}</Text>
  </View>;
}

const COLORS = {
  background: "#F4A455",
  card: "#FFCA8E",
  ink: "#3B1E08",
  muted: "#6B4728",
  accent: "#8C5219",
  border: "#7B4A1A",
  light: "#FFF7EA",
};

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: COLORS.background },
  content: { flexGrow: 1, padding: 16, paddingBottom: 32, gap: 14, backgroundColor: COLORS.background },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  backButton: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 8, paddingRight: 10 },
  backText: { color: COLORS.ink, fontWeight: "700" },
  brand: { flexDirection: "row", alignItems: "center", gap: 5 },
  brandText: { color: COLORS.ink, fontFamily: "EternitaDisplay", fontSize: 20 },
  title: { color: COLORS.ink, fontFamily: "EternitaDisplayBold", fontSize: 30 },
  subtitle: { color: COLORS.muted, marginTop: -10, marginBottom: 2 },
  card: { padding: 16, gap: 12, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, backgroundColor: COLORS.card },
  cardHeading: { flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 4 },
  cardTitle: { color: COLORS.ink, fontFamily: "EternitaDisplayBold", fontSize: 19 },
  profileField: { paddingVertical: 5, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.border },
  profileLabel: { color: COLORS.muted, fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.4 },
  profileValue: { color: COLORS.ink, fontSize: 16, marginTop: 3 },
  label: { color: COLORS.ink, fontWeight: "700", marginBottom: -6 },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 12, color: COLORS.ink, backgroundColor: COLORS.light },
  help: { color: COLORS.muted, lineHeight: 20 },
  infoCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: COLORS.card },
  infoText: { flex: 1, color: COLORS.ink, lineHeight: 20 },
  error: { color: "#7A1D12", lineHeight: 20 },
  success: { color: "#245C2B", lineHeight: 20 },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 4 },
  button: { borderRadius: 20, paddingHorizontal: 18, paddingVertical: 12 },
  save: { backgroundColor: COLORS.accent },
  cancel: { backgroundColor: "#795638" },
  disabled: { opacity: 0.55 },
  buttonText: { color: COLORS.light, fontWeight: "700" },
});
