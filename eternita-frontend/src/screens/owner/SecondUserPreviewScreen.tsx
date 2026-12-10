import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { getFirebaseAuth } from "../../features/account/firebase";
import { createInvite, type Invite } from "../../features/people/api";
import { listEntries, type DiaryEntry } from "../../features/diary/api";

const ink = "#48280E";

export function SecondUserPreviewScreen() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<Invite>();
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [access, setAccess] = useState<Record<string, string>>({});
  const tags = useMemo(() => [...new Set(entries.flatMap((entry) => entry.tags ?? []))], [entries]);

  useEffect(() => {
    const user = getFirebaseAuth().currentUser;
    if (!user) return;
    let active = true;
    void user.getIdToken().then(listEntries).then((result) => {
      if (active) setEntries(result.filter((entry) => !entry.isHidden));
    }).catch(() => {
      if (active) setMessage("Could not load your entries for the access preview.");
    });
    return () => { active = false; };
  }, []);

  async function registerPerson() {
    const user = getFirebaseAuth().currentUser;
    if (!user) { setMessage("Sign in to the owner account before creating an invite."); return; }
    if (!name.trim() || !contact.trim()) { setMessage("Enter the person’s name and email or phone."); return; }
    setBusy(true); setMessage("");
    try {
      const idToken = await user.getIdToken();
      const result = await createInvite(idToken, { name: name.trim(), handle: contact.trim().replace(/^@/, "").toLowerCase() });
      setInvite(result);
      setMessage("Invite created. Share the code; after they join, use Edit access to apply these choices.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the invite.");
    } finally { setBusy(false); }
  }

  return <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text style={styles.kicker}>Second User</Text>
    <Text style={styles.title}>Register a trusted person</Text>
    <TextInput value={name} onChangeText={setName} placeholder="Full name (use an invented name)" placeholderTextColor="#765334" style={styles.input} />
    <TextInput value={contact} onChangeText={setContact} placeholder="Email or Phone" placeholderTextColor="#765334" style={styles.input} />
    <Text style={styles.sample}>Fill sample: Maria Dela Cruz</Text>
    <Text style={styles.label}>Relationship</Text>
    <View style={styles.relationship}><Text style={styles.relationshipText}>Trusted person</Text></View>
    <View style={styles.card}><Text style={styles.cardTitle}>SUGGESTED ACCESS</Text><Text style={styles.body}>Start with the least access. They can learn an entry exists and read summaries of family entries. Business notes stay hidden. You can add access later.</Text></View>
    <Text style={styles.label}>What they may see</Text>
    <View style={styles.card}><Text style={styles.cardTitle}>Choose Specific Notes</Text><Text style={styles.body}>Choose an access level for each topic. Deny rules take priority.</Text>
      {entries.length ? entries.slice(0, 8).map((entry) => { const tag = entry.tags[0] ?? "Personal"; const key = tag.toLowerCase().replace(/[^a-z0-9_]/g, "_"); return <View key={entry.entryId} style={styles.entry}><Text style={styles.entryTitle}>{entry.entryDate} ({tag})</Text><Text numberOfLines={2} style={styles.entryText}>{entry.title || entry.finalText || entry.originalText}</Text><View style={styles.accessChoices}>{["HIDE", "EXISTENCE", "SUMMARY", "READ"].map((level) => <Pressable key={level} onPress={() => setAccess((current) => ({ ...current, [key]: level }))} style={[styles.accessChoice, (access[key] ?? (key === "family" ? "SUMMARY" : "HIDE")) === level && styles.accessSelected]}><Text style={styles.accessLabel}>{level === "EXISTENCE" ? "EXIST" : level}</Text></Pressable>)}</View></View>; }) : <Text style={styles.body}>Your tagged entries will appear here when available.</Text>}
    </View>
    <View style={styles.card}><Text style={styles.cardTitle}>POLICY PREVIEW</Text><Text style={styles.body}>Suggested access. Save the policy from Edit access after the person joins.</Text>{tags.length ? <Text style={styles.preview}>{tags.map((tag) => { const key = tag.toLowerCase().replace(/[^a-z0-9_]/g, "_"); return `${tag}: ${access[key] ?? (key === "family" ? "SUMMARY" : "HIDE")}`; }).join("\n")}</Text> : null}</View>
    <View style={styles.actions}><Pressable disabled={busy} onPress={registerPerson} style={styles.primary}><Text style={styles.primaryText}>{busy ? "Creating…" : "Register Second User"}</Text></Pressable><Pressable onPress={() => router.canGoBack() ? router.back() : router.replace("/owner")} style={styles.back}><Text style={styles.backText}>Back</Text></Pressable></View>
    {invite ? <View style={styles.card}><Text style={styles.cardTitle}>INVITE CODE</Text><Text style={styles.body}>{invite.code}</Text></View> : null}
    {message ? <Text style={styles.message}>{message}</Text> : null}
  </ScrollView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#FFAB58" },
  content: { flexGrow: 1, paddingHorizontal: 10, paddingTop: 14, paddingBottom: 30, gap: 6 },
  kicker: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 15, lineHeight: 20 },
  title: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 23, lineHeight: 28 },
  input: { minHeight: 35, borderWidth: 1, borderColor: "#805326", borderRadius: 10, paddingHorizontal: 11, backgroundColor: "#C99866", color: ink, fontFamily: "Georgia", fontSize: 11 },
  sample: { color: ink, fontFamily: "Georgia", fontSize: 11, marginTop: -3 },
  label: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 14, lineHeight: 17 },
  relationship: { alignSelf: "flex-start", paddingHorizontal: 14, paddingVertical: 5, backgroundColor: "#A76520", borderRadius: 16, marginTop: -5, marginBottom: 0 },
  relationshipText: { color: "#F8D9B8", fontFamily: "Georgia", fontSize: 10 },
  card: { paddingHorizontal: 13, paddingVertical: 11, gap: 5, borderWidth: 1, borderColor: "#684016", borderRadius: 10, backgroundColor: "#E09A4D", marginBottom: 3 },
  cardTitle: { color: ink, fontFamily: "Georgia", fontSize: 9, fontWeight: "700" },
  body: { color: ink, fontFamily: "Georgia", fontSize: 11, lineHeight: 15 },
  entry: { paddingTop: 6, borderTopWidth: 1, borderColor: "#A96831", gap: 3 },
  entryTitle: { color: ink, fontFamily: "Georgia", fontSize: 9, fontWeight: "700" },
  entryText: { color: "#654629", fontFamily: "Georgia", fontSize: 9, lineHeight: 12 },
  accessChoices: { flexDirection: "row", gap: 3, marginBottom: 2 },
  accessChoice: { flex: 1, minHeight: 22, justifyContent: "center", alignItems: "center", borderRadius: 12, backgroundColor: "#D39A60" },
  accessSelected: { backgroundColor: "#995D1F" },
  accessLabel: { color: ink, fontFamily: "Georgia", fontSize: 7, fontWeight: "700" },
  preview: { color: ink, fontFamily: "Georgia", fontSize: 9, lineHeight: 12, marginTop: 4 },
  actions: { flexDirection: "row", gap: 8, marginTop: 4 },
  primary: { flex: 1, minHeight: 38, justifyContent: "center", alignItems: "center", borderRadius: 20, backgroundColor: "#A75905", borderWidth: 1, borderColor: "#B16B20" },
  primaryText: { color: "#FFF6EA", fontFamily: "EternitaDisplayBold", fontSize: 14 },
  back: { minWidth: 80, minHeight: 38, justifyContent: "center", alignItems: "center", borderRadius: 20, borderWidth: 1, borderColor: "#684016" },
  backText: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 14 },
  message: { color: ink, fontFamily: "Georgia", fontSize: 11, textAlign: "center" },
});
