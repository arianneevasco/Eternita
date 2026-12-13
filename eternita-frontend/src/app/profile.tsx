import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { ApiError } from "../api/client";
import { getCurrentProfile, updateProfile } from "../features/account/api";
import { getFirebaseAuth, onIdTokenChanged, signOut } from "../features/account/firebase";

export default function ProfileSettingsRoute() {
  const router = useRouter();
  const [idToken, setIdToken] = useState<string>();
  const [displayName, setDisplayName] = useState("");
  const [reminderTime, setReminderTime] = useState("20:00");
  const [autoLockMinutes, setAutoLockMinutes] = useState("5");
  const [autoLockDuration, setAutoLockDuration] = useState(5);
  const [lastActivity, setLastActivity] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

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
        if (profile.role !== "owner") {
          router.replace("/asker");
          return;
        }
        if (!active) return;
        setIdToken(token);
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
    if (loading || !idToken || !lastActivity) return;
    const timeout = setTimeout(() => {
      void signOut(getFirebaseAuth())
        .then(() => router.replace("/sign-in"))
        .catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not end the inactive session."));
    }, autoLockDuration * 60_000);
    return () => clearTimeout(timeout);
  }, [autoLockDuration, idToken, lastActivity, loading, router]);

  async function save() {
    if (!idToken) return;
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
      router.back();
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

  if (loading) return <View style={styles.center}><ActivityIndicator color="#48280E" /></View>;

  return <ScrollView onTouchStart={() => setLastActivity(Date.now())} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text style={styles.title}>Profile settings</Text>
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
    {message ? <Text accessibilityRole="alert" style={styles.error}>{message}</Text> : null}
    <View style={styles.actions}>
      <Pressable onPress={() => router.back()} disabled={saving} style={[styles.button, styles.cancel]}><Text style={styles.buttonText}>Cancel</Text></Pressable>
      <Pressable onPress={save} disabled={saving || !idToken} style={styles.button}><Text style={styles.buttonText}>{saving ? "Saving..." : "Save"}</Text></Pressable>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F3E6D1" },
  content: { flexGrow: 1, padding: 24, gap: 12, backgroundColor: "#F3E6D1" },
  title: { color: "#48280E", fontFamily: "EternitaDisplayBold", fontSize: 28, marginBottom: 8 },
  label: { color: "#48280E", fontWeight: "700" },
  input: { borderWidth: 1, borderColor: "#9B7048", borderRadius: 10, padding: 12, color: "#48280E", backgroundColor: "#FFF9EF" },
  help: { color: "#684016", lineHeight: 20 },
  error: { color: "#8B241C" },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 12 },
  button: { backgroundColor: "#A75905", borderRadius: 18, paddingHorizontal: 20, paddingVertical: 11 },
  cancel: { backgroundColor: "#795638" },
  buttonText: { color: "#FFF6EA", fontWeight: "700" },
});
