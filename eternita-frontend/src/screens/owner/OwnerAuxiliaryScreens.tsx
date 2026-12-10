import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { askBackend, getMoodCalendar, getOnThisDay, type AskResult, type MoodDay, type OnThisDayEntry } from "../../features/api-auxiliary";
import { checkOwnerEntryChain } from "../../features/diary/api";
import { LegacyModeScreen } from "./LegacyModeScreen";
import type { DiaryEntryItem } from "./OwnerHomeScreen";

type Screen = "Ask" | "Star" | "Legacy" | "Vault";
type Props = { screen: Screen; entries: DiaryEntryItem[]; idToken?: string; ownerUid?: string; onOpenRegister?: () => void };
const ink = "#48280E";
const edge = "#684016";
const orange = "#FFAB58";
const card = "#E09A4D";
function recentMonths(count = 12) {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  });
}
const moods = [
  { label: "Soft care", icon: "star-four-points" as const },
  { label: "Happiness", icon: "weather-sunny" as const },
  { label: "Pride", icon: null },
  { label: "Peace", icon: "moon-waning-crescent" as const },
];

function Saturn({ small = false }: { small?: boolean }) {
  return <View style={[styles.saturn, small && styles.saturnSmall]}><View style={[styles.saturnRing, small && styles.saturnRingSmall]} /><View style={[styles.saturnBody, small && styles.saturnBodySmall]} /></View>;
}

function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function OwnerAuxiliaryScreen({ screen, entries, idToken, ownerUid }: Props) {
  const { width } = useWindowDimensions();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [month, setMonth] = useState(recentMonths(1)[0]);
  const [selectedDay, setSelectedDay] = useState(11);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [pretendDate, setPretendDate] = useState("2027-12-01");
  const [aiResult, setAiResult] = useState<AskResult>();
  const [moodDays, setMoodDays] = useState<MoodDay[]>([]);
  const [onThisDay, setOnThisDay] = useState<OnThisDayEntry[]>([]);
  const [calendarError, setCalendarError] = useState("");
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultMessage, setVaultMessage] = useState("");
  const [vaultDemoTampered, setVaultDemoTampered] = useState(false);
  const [vaultRemoteTampered, setVaultRemoteTampered] = useState(false);

  const availableMonths = useMemo(() => {
    const entryMonths = entries.map((entry) => entry.date.slice(0, 7)).filter((value) => /^\d{4}-\d{2}$/.test(value));
    return [...new Set([...entryMonths, ...recentMonths()])].sort((a, b) => b.localeCompare(a));
  }, [entries]);
  const calendarMonth = availableMonths.includes(month) ? month : availableMonths[0] ?? month;
  const chainEntries = useMemo(() => entries.filter((entry) => !entry.isDraft).sort((a, b) => (a.sequence ?? Number.MAX_SAFE_INTEGER) - (b.sequence ?? Number.MAX_SAFE_INTEGER)), [entries]);


  useEffect(() => {
    if (!idToken || screen !== "Star") return;
    const [year, monthNumber] = calendarMonth.split("-").map(Number);
    const start = `${calendarMonth}-01`;
    const end = `${calendarMonth}-${String(new Date(year, monthNumber, 0).getDate()).padStart(2, "0")}`;
    let current = true;
    void Promise.all([getMoodCalendar(idToken, start, end), getOnThisDay(idToken)])
      .then(([calendar, memories]) => {
        if (!current) return;
        setCalendarError("");
        setMoodDays(calendar.days);
        setOnThisDay(memories.entries);
      })
      .catch((error: unknown) => {
        if (current) setCalendarError(error instanceof Error ? error.message : "Could not load mood insights.");
      });
    return () => { current = false; };
  }, [calendarMonth, idToken, screen]);

  const firstOfMonth = useMemo(() => {
    const [year, mon] = calendarMonth.split("-").map(Number);
    return new Date(year, mon - 1, 1);
  }, [calendarMonth]);
  const days = useMemo(() => {
    const firstDay = firstOfMonth.getDay();
    const count = new Date(firstOfMonth.getFullYear(), firstOfMonth.getMonth() + 1, 0).getDate();
    const previousCount = new Date(firstOfMonth.getFullYear(), firstOfMonth.getMonth(), 0).getDate();
    const cellCount = Math.ceil((firstDay + count) / 7) * 7;
    return Array.from({ length: cellCount }, (_, index) => {
      const date = index - firstDay + 1;
      if (date < 1) return { date: previousCount + date, outside: true };
      if (date > count) return { date: date - count, outside: true };
      return { date, outside: false };
    });
  }, [firstOfMonth]);

  async function verifyVault() {
    if (!idToken) { setVaultMessage("Sign in to verify the hash chain."); return; }
    if (!chainEntries.length) { setVaultMessage("There are no published entries to verify yet."); return; }
    setVaultBusy(true); setVaultMessage("");
    try {
      const latest = chainEntries[chainEntries.length - 1];
      const result = await checkOwnerEntryChain(idToken, latest.id);
      if ("accessGranted" in result && result.accessGranted === false) {
        setVaultRemoteTampered(true);
        setVaultMessage("The backend could not verify this chain. It is locked for safety; this screen cannot restore a real chain.");
      } else {
        setVaultRemoteTampered(false);
        setVaultMessage("Chain intact. Nothing was changed.");
      }
    } catch (error) {
      setVaultMessage(error instanceof Error ? error.message : "Could not verify the hash chain.");
    } finally { setVaultBusy(false); }
  }

  function runVaultTamperDemo() {
    setVaultRemoteTampered(false);
    setVaultDemoTampered(true);
    setVaultMessage("Demo only: Block #1 does not match its hash. No saved entry was changed.");
  }

  function restoreVaultDemo() {
    setVaultDemoTampered(false);
    setVaultMessage("Demo restored. No saved entry was changed.");
  }

  if (screen === "Ask") {
    async function askQuestion() {
      if (!question.trim()) return;
      if (!idToken || !ownerUid) { setMessage("Sign in to the owner account and connect the backend to ask."); return; }
      setBusy(true); setMessage("");
      try { const result = await askBackend(idToken, ownerUid, question.trim()); setAiResult(result); setAnswer(result.status === "success" ? result.answer : result.error?.message ?? "No permitted memory was available to answer this question."); setQuestion(""); }
      catch (error) { setMessage(error instanceof Error ? error.message : "Could not ask Eternita. Try again."); }
      finally { setBusy(false); }
    }
    return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Ask Eternita</Text>
      <View style={styles.legal}><MaterialCommunityIcons name="scale-balance" size={15} color="#8E2118" /><Text style={styles.legalText}>Not a legal will. Philippine law has formal requirements for wills.</Text></View>
      <Text style={styles.asking}>Asking as the <Text style={{ color: "#438BD5" }}>owner</Text> vault is <Text style={{ color: "#8951A2" }}>Sealed</Text>. Pretend today is:</Text>
      <View style={styles.dateSwitch}>{["2027-12-01", "2028-03-01"].map((date) => <Pressable key={date} onPress={() => setPretendDate(date)} style={[styles.dateOption, pretendDate === date && styles.dateSelected]}><Text style={[styles.body, pretendDate === date && styles.dateSelectedText]}>{date}</Text></Pressable>)}</View>
      <Card style={styles.answerCard}><Text style={styles.body}>{answer || "I answer only from entries you are allowed to see, cite their dates, and never pretend to be someone else."}</Text></Card>
      <Pressable onPress={() => setQuestion("Did he think about me?")} style={styles.suggestion}><Text style={styles.body}>Did he think about me?</Text></Pressable>
      <View style={styles.askInputRow}><TextInput value={question} onChangeText={setQuestion} placeholder="Ask question....." placeholderTextColor="#755332" style={styles.askInput} onSubmitEditing={askQuestion} returnKeyType="send"/><Pressable onPress={askQuestion} disabled={busy} accessibilityLabel="Send question"><MaterialCommunityIcons name="send" size={18} color={ink} /></Pressable></View>
      {busy ? <Text style={styles.caption}>Asking Eternita…</Text> : null}{message ? <Text accessibilityRole="alert" style={styles.caption}>{message}</Text> : null}
      {aiResult?.citations?.length ? <Text style={styles.caption}>Sources: {aiResult.citations.join(" ")}</Text> : null}
      <View style={styles.speechRow}><View style={styles.mic}><MaterialCommunityIcons name="microphone" size={17} color={ink} /></View><Text style={styles.caption}>Speech-to-text keeps the raw transcript and a cleaned copy.</Text></View>
    </ScrollView>;
  }

  if (screen === "Star") {
    return <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>Constellation</Text>
      <View style={[styles.starfield, width >= 760 && styles.starfieldWide]}>
        {[["9%", "19%", 3], ["21%", "13%", 2], ["44%", "19%", 2], ["66%", "11%", 3], ["84%", "31%", 2], ["38%", "63%", 2], ["73%", "76%", 2], ["12%", "79%", 2], ["53%", "43%", 3], ["90%", "64%", 2], ["29%", "47%", 2], ["60%", "88%", 2]].map(([left, top, size], i) => <View key={i} style={[styles.starDot, { left: left as `${number}%`, top: top as `${number}%`, width: size as number, height: size as number }]} />)}
        <View style={styles.constellationLine} />
        <View style={styles.planet}><Saturn /></View>
        <MaterialCommunityIcons name="moon-waning-crescent" size={27} color="#168EE8" style={styles.moon} />
        <MaterialCommunityIcons name="star-four-points" size={25} color="#66C9FF" style={styles.constellationStar} />
      </View>
      <View style={styles.symbolCaption}><Text style={styles.body}>Top a symbol.</Text></View>
      <Text style={styles.sectionTitle}>Emotion Symbol</Text>
      <View style={styles.emotionCard}>{moods.map((mood) => <Pressable key={mood.label} style={styles.emotionItem}>{mood.icon ? <MaterialCommunityIcons name={mood.icon} size={23} color={ink} /> : <Saturn small />}<Text style={styles.emotionLabel}>{mood.label}</Text></Pressable>)}</View>
      <Text style={[styles.title, styles.moodTitle]}>Mood Insight</Text>
      <Text style={styles.sectionTitle}>Monthly Mood Calendar</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.months}>{availableMonths.map((item) => <Pressable key={item} onPress={() => { setMonth(item); setSelectedDay(11); }} style={[styles.monthChip, calendarMonth === item && styles.monthChipSelected]}><Text style={styles.monthText}>{item}</Text></Pressable>)}</ScrollView>
      <View style={styles.calendar}>{["Sun", "Mon", "Tues", "Wed", "Thur", "Fri", "Sat"].map((day) => <View key={day} style={styles.weekday}><Text style={styles.weekdayText}>{day}</Text></View>)}{days.map((day, index) => { const dateKey = `${calendarMonth}-${String(day.date).padStart(2, "0")}`; const hasMood = !day.outside && (idToken ? moodDays.some((item) => item.date === dateKey && item.entries.length > 0) : entries.some((item) => item.date === dateKey)); const mood = moodDays.find((item) => item.date === dateKey)?.entries[0]?.mood ?? entries.find((item) => item.date === dateKey)?.mood; return <Pressable key={index} disabled={day.outside} onPress={() => setSelectedDay(day.date)} style={[styles.calendarDay, !day.outside && selectedDay === day.date && styles.calendarDaySelected]}><Text style={[styles.calendarDate, day.outside && styles.calendarOutside]}>{day.date}</Text>{hasMood ? <MaterialCommunityIcons name={mood !== undefined && mood <= 2 ? "moon-waning-crescent" : "star-four-points"} size={15} color="#65C8FF" style={styles.dayMoodIcon} /> : null}</Pressable>; })}</View>
      {calendarError ? <Text accessibilityRole="alert" style={styles.caption}>{calendarError}</Text> : null}
      {onThisDay.length ? <Card><Text style={styles.sectionTitle}>On This Day</Text>{onThisDay.map((item) => <Text key={item.entryId} style={styles.body}>{item.entryDate} · {item.title || "A memory"}{item.journal ? ` · ${item.journal}` : ""}</Text>)}</Card> : null}
    </ScrollView>;
  }

  if (screen === "Legacy") return <LegacyModeScreen entries={entries} idToken={idToken} ownerUid={ownerUid} />;

  return <ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.title}>Vault</Text>
    <Card style={styles.hashCard}>
      <Text style={styles.sectionTitle}>Hash chain: {chainEntries.length} blocks</Text>
      <Text style={styles.body}>Entries are append-only. An edit adds a new version and a delete adds a tombstone, so the original stays in the chain.</Text>
      <View style={styles.hashRows}>
        {chainEntries.slice(0, 6).map((entry, index) => {
          const blockNumber = entry.sequence ?? index + 1;
          const hash = entry.entryHash ?? "hash unavailable";
          const shownHash = vaultDemoTampered && index === 0 ? `${hash.slice(0, 8)}...` : hash.slice(0, 14);
          return <View key={entry.id} style={styles.hashRow}><Text numberOfLines={1} style={styles.hashLabel}>#{blockNumber} {entry.date} ({entry.category.toUpperCase()})</Text><Text style={[styles.hashValue, vaultDemoTampered && index === 0 && styles.hashCorrupt]}>{shownHash}</Text></View>;
        })}
        {chainEntries.length > 6 ? <Text style={styles.caption}>Showing 6 of {chainEntries.length} published blocks.</Text> : null}
        {!chainEntries.length ? <Text style={styles.caption}>Published blocks will appear here.</Text> : null}
      </View>
    </Card>
    <View style={styles.vaultActions}>
      <Pressable disabled={vaultBusy} onPress={verifyVault} style={[styles.verifyButton, vaultBusy && styles.vaultDisabled]}><Text style={styles.buttonText}>{vaultBusy ? "Verifying..." : "Verify"}</Text></Pressable>
      <Pressable onPress={runVaultTamperDemo} style={styles.tamperButton}><Text style={styles.buttonText}>Tamper test</Text></Pressable>
    </View>
    {vaultMessage ? <View style={[styles.vaultNotice, (vaultDemoTampered || vaultRemoteTampered) && styles.vaultNoticeError]}><Text style={styles.body}>{vaultMessage}</Text>{vaultDemoTampered ? <Pressable onPress={restoreVaultDemo} style={styles.restoreButton}><Text style={styles.buttonText}>Restore</Text></Pressable> : null}</View> : null}
    <Text style={styles.sectionTitle}>The 3 parts of the AI</Text>
    <Card style={styles.aiCard}><Text style={styles.body}><Text style={styles.bold}>Model</Text> · Gemini 2.5 Flash{"\n"}<Text style={styles.bold}>Tools</Text> · search_entries, check_access, fetch_entry, cite_formatter{"\n"}<Text style={styles.bold}>Instructions</Text> · use only permitted entries, cite dates, quote real words, never pretend to be Ramon, say so when there is no record</Text></Card>
    <Text style={styles.sectionTitle}>Paradigm per component</Text>
    <Card style={styles.paradigmCard}><Text style={styles.body}>Diary model: object-oriented{"\n"}Entry pipeline: functional{"\n"}Writing modes: object-oriented{"\n"}Access rules: logic (Prolog){"\n"}Legacy Policy: language design{"\n"}Grounded Q&amp;A: scripting</Text></Card>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { width: "100%", maxWidth: 1120, alignSelf: "center", paddingHorizontal: 12, paddingTop: 10, paddingBottom: 106, gap: 7 },
  title: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 30, lineHeight: 38 },
  titleSmall: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 23, lineHeight: 29 },
  sectionTitle: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 15, lineHeight: 19 },
  body: { color: ink, fontFamily: "Georgia", fontSize: 12, lineHeight: 16 },
  bold: { fontFamily: "Georgia", fontWeight: "700" },
  caption: { color: "#755332", fontFamily: "Georgia", fontSize: 11, lineHeight: 15 },
  captionLight: { color: "#F8D9B8", fontFamily: "Georgia", fontSize: 11 },
  card: { padding: 12, gap: 9, backgroundColor: card, borderWidth: 1, borderColor: edge, borderRadius: 10 },
  legal: { minHeight: 39, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, borderWidth: 1, borderColor: "#AA291B", borderRadius: 10, backgroundColor: "#E39B54" },
  legalText: { color: "#FAE3D0", fontFamily: "EternitaScript", fontSize: 14, flexShrink: 1 },
  asking: { color: "#593817", fontFamily: "Georgia", fontSize: 12, lineHeight: 18, paddingHorizontal: 5 },
  dateSwitch: { flexDirection: "row", borderWidth: 2, borderColor: edge, borderRadius: 20, overflow: "hidden" },
  dateOption: { flex: 1, minHeight: 32, justifyContent: "center", alignItems: "center", backgroundColor: "#FFB362" },
  dateSelected: { backgroundColor: "#995D1F" },
  dateSelectedText: { color: "#FFF4E4" },
  answerCard: { minHeight: 66, justifyContent: "center", borderRadius: 18, backgroundColor: "#FFB362", marginTop: 5, paddingHorizontal: 18 },
  suggestion: { alignSelf: "flex-start", paddingHorizontal: 15, paddingVertical: 8, borderWidth: 1, borderColor: "#A66624", backgroundColor: "#FFB362", borderRadius: 18, marginTop: 2 },
  askInputRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 45, borderRadius: 9, backgroundColor: "#C99866" },
  askInput: { flex: 1, paddingVertical: 10, fontFamily: "Georgia", fontSize: 13, color: ink },
  speechRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 5 },
  mic: { width: 30, height: 30, borderRadius: 16, backgroundColor: "#D79A54", alignItems: "center", justifyContent: "center" },
  starfield: { height: 220, borderRadius: 18, borderWidth: 1, borderColor: "#28170C", backgroundColor: "#020203", overflow: "hidden", position: "relative", marginTop: 1 },
  starfieldWide: { height: 290 },
  starDot: { position: "absolute", borderRadius: 4, backgroundColor: "#FFF", shadowColor: "#FFF", shadowOpacity: 0.9, shadowRadius: 7 },
  constellationLine: { position: "absolute", top: "50%", left: "15%", width: "69%", borderTopWidth: 1.5, borderColor: "#04D8F4", borderStyle: "dashed", transform: [{ rotate: "20deg" }] },
  planet: { position: "absolute", left: "14%", top: "18%" },
  saturn: { width: 34, height: 29, alignItems: "center", justifyContent: "center" },
  saturnRing: { position: "absolute", width: 34, height: 13, borderRadius: 12, borderWidth: 2, borderColor: "#CAD1DC", transform: [{ rotate: "-16deg" }] },
  saturnBody: { width: 18, height: 18, borderRadius: 10, backgroundColor: "#D6DCE5", borderWidth: 1, borderColor: "#69727F" },
  saturnSmall: { width: 28, height: 24 },
  saturnRingSmall: { width: 27, height: 11, borderColor: ink, borderWidth: 1.5 },
  saturnBodySmall: { width: 14, height: 14, backgroundColor: "#9B6A35", borderColor: "#593817" },
  moon: { position: "absolute", left: "43%", top: "48%" },
  constellationStar: { position: "absolute", right: "28%", bottom: "23%" },
  symbolCaption: { minHeight: 35, justifyContent: "center", paddingHorizontal: 14, borderWidth: 1, borderColor: edge, borderRadius: 10, backgroundColor: card },
  emotionCard: { minHeight: 68, flexDirection: "row", justifyContent: "space-around", alignItems: "center", borderWidth: 1, borderColor: edge, borderRadius: 10, backgroundColor: card, paddingVertical: 7 },
  emotionItem: { alignItems: "center", gap: 3, minWidth: 60 },
  emotionLabel: { color: ink, fontFamily: "Georgia", fontSize: 10 },
  moodTitle: { marginTop: 1, fontSize: 29, lineHeight: 34 },
  months: { gap: 9, paddingRight: 8 },
  monthChip: { minWidth: 70, height: 22, alignItems: "center", justifyContent: "center", paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, borderColor: edge, backgroundColor: "#EAA259" },
  monthChipSelected: { backgroundColor: "#995D1F" },
  monthText: { color: ink, fontFamily: "Georgia", fontSize: 9 },
  calendar: { flexDirection: "row", flexWrap: "wrap", backgroundColor: "#EAA259", borderRadius: 4, overflow: "hidden" },
  weekday: { width: `${100 / 7}%`, height: 29, justifyContent: "center", alignItems: "center", backgroundColor: "#DC954A" },
  weekdayText: { color: ink, fontFamily: "Georgia", fontWeight: "700", fontSize: 10 },
  calendarDay: { width: `${100 / 7}%`, height: 38, alignItems: "center", justifyContent: "center", borderRightWidth: 1, borderBottomWidth: 1, borderColor: "#AD6A2F", position: "relative" },
  calendarDaySelected: { backgroundColor: "#FFB76E" },
  calendarDate: { color: ink, fontFamily: "Georgia", fontWeight: "700", fontSize: 11 },
  calendarOutside: { color: "#9E6637" },
  dayMoodIcon: { position: "absolute", right: 5, top: 7 },
  statusCard: { minHeight: 39, justifyContent: "center", paddingHorizontal: 14, borderWidth: 1, borderColor: edge, borderRadius: 10, backgroundColor: card },
  italic: { color: "#F8E5D1", fontFamily: "EternitaScript", fontSize: 14, fontStyle: "italic" },
  registerButton: { minHeight: 36, justifyContent: "center", alignItems: "center", borderRadius: 18, backgroundColor: "#A75905", borderColor: "#B16B20", borderWidth: 2 },
  buttonText: { color: "#FFF6EA", fontFamily: "EternitaDisplayBold", fontSize: 14 },
  buttonTextDark: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 13 },
  safetyCard: { padding: 11 },
  outlineButton: { height: 29, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: edge, borderRadius: 14, backgroundColor: orange, marginTop: 4 },
  policyHeading: { backgroundColor: "#AE6D2B", padding: 10, borderColor: edge, borderWidth: 1, borderTopLeftRadius: 7, borderTopRightRadius: 7, gap: 4 },
  policyPanel: { padding: 10, gap: 6, backgroundColor: "#AE6D2B", borderColor: edge, borderWidth: 1, marginTop: -7 },
  policyInput: { minHeight: 88, padding: 9, backgroundColor: "#C99866", color: ink, borderWidth: 1, borderColor: "#805326", borderRadius: 5, fontFamily: "Georgia", textAlignVertical: "top" },
  compileButton: { height: 34, alignItems: "center", justifyContent: "center", borderRadius: 17, backgroundColor: "#895017" },
  formInput: { minHeight: 36, paddingHorizontal: 10, borderWidth: 1, borderColor: "#805326", borderRadius: 9, backgroundColor: "#C99866", color: ink, fontFamily: "Georgia", fontSize: 11 },
  relationship: { alignSelf: "flex-start", paddingHorizontal: 14, paddingVertical: 5, backgroundColor: "#A76520", borderRadius: 14 },
  smallLabel: { color: ink, fontFamily: "Georgia", fontWeight: "700", fontSize: 9 },
  hashCard: { minHeight: 116 },
  hashRows: { gap: 0, marginTop: 2, borderTopWidth: 1, borderColor: "#A96D31" },
  hashRow: { minHeight: 19, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 3, borderBottomWidth: 1, borderColor: "#A96D31" },
  hashLabel: { flex: 1, color: ink, fontFamily: "Georgia", fontSize: 9 },
  hashValue: { color: "#7B3C17", fontFamily: "Georgia", fontSize: 8 },
  hashCorrupt: { color: "#C02D21", textDecorationLine: "line-through" },
  vaultActions: { flexDirection: "row", gap: 10 },
  verifyButton: { flex: 1, minHeight: 35, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#466EC0", borderRadius: 14, backgroundColor: "#A76020" },
  tamperButton: { flex: 1, minHeight: 35, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#B5261D", borderRadius: 14, backgroundColor: "#E94743" },
  restoreButton: { minHeight: 35, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: "#466EC0", borderRadius: 14, backgroundColor: "#A76020", marginTop: 3 },
  vaultDisabled: { opacity: 0.55 },
  vaultNotice: { padding: 10, gap: 7, borderWidth: 1, borderColor: edge, borderRadius: 10, backgroundColor: card },
  vaultNoticeError: { borderColor: "#B52D23", backgroundColor: "#E79B58" },
  aiCard: { paddingHorizontal: 16 },
  paradigmCard: { minHeight: 113 },
});
