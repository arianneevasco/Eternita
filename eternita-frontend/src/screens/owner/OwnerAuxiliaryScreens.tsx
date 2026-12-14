import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { Image } from "expo-image";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { askBackend, getMoodCalendar, getOnThisDay, type AskResult, type MoodDay, type OnThisDayEntry } from "../../features/api-auxiliary";
import {
  checkOwnerEntryChain,
  getConstellationPhoto,
  listConstellationEntries,
  removeConstellationPhoto,
  uploadConstellationPhoto,
} from "../../features/diary/api";
import { listPeople, type Person } from "../../features/people/api";
import { LegacyModeScreen } from "./LegacyModeScreen";
import { BucketListScreen } from "./BucketListScreen";
import type { DiaryEntryItem } from "./OwnerHomeScreen";

type Screen = "Ask" | "Star" | "Legacy" | "Vault" | "Bucket";
type Props = { screen: Screen; entries: DiaryEntryItem[]; idToken?: string; ownerUid?: string; refreshKey: number; onOpenEntry?: (entry: DiaryEntryItem) => void; onOpenRegister?: () => void };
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
  { label: "Soft care", icon: "star-four-points" as const, mood: 1 },
  { label: "Happiness", icon: "weather-sunny" as const, mood: 4 },
  { label: "Pride", icon: null, mood: 5 },
  { label: "Peace", icon: "moon-waning-crescent" as const, mood: 3 },
];
const STAR_POSITIONS = [
  { x: 0.1, y: 0.25 }, { x: 0.23, y: 0.15 }, { x: 0.43, y: 0.29 },
  { x: 0.66, y: 0.15 }, { x: 0.86, y: 0.31 }, { x: 0.35, y: 0.61 },
  { x: 0.71, y: 0.73 }, { x: 0.13, y: 0.79 }, { x: 0.54, y: 0.46 },
  { x: 0.9, y: 0.63 }, { x: 0.26, y: 0.44 }, { x: 0.61, y: 0.88 },
];
const BACKDROP_STARS = [
  { x: 0.06, y: 0.14, size: 2 }, { x: 0.14, y: 0.53, size: 2 },
  { x: 0.19, y: 0.83, size: 3 }, { x: 0.31, y: 0.39, size: 2 },
  { x: 0.37, y: 0.76, size: 2 }, { x: 0.49, y: 0.12, size: 3 },
  { x: 0.52, y: 0.57, size: 2 }, { x: 0.59, y: 0.34, size: 2 },
  { x: 0.68, y: 0.84, size: 3 }, { x: 0.73, y: 0.45, size: 2 },
  { x: 0.79, y: 0.18, size: 2 }, { x: 0.84, y: 0.72, size: 2 },
  { x: 0.94, y: 0.17, size: 3 }, { x: 0.96, y: 0.51, size: 2 },
  { x: 0.42, y: 0.91, size: 2 }, { x: 0.05, y: 0.91, size: 2 },
  { x: 0.28, y: 0.08, size: 2 }, { x: 0.91, y: 0.91, size: 2 },
];

function Saturn({ small = false }: { small?: boolean }) {
  return <View style={[styles.saturn, small && styles.saturnSmall]}><View style={[styles.saturnRing, small && styles.saturnRingSmall]} /><View style={[styles.saturnBody, small && styles.saturnBodySmall]} /></View>;
}

function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function OwnerAuxiliaryScreen({ screen, entries, idToken, ownerUid, refreshKey, onOpenEntry }: Props) {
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
  const [selectedMood, setSelectedMood] = useState<number>();
  const [people, setPeople] = useState<Person[]>([]);
  const [constellationEntry, setConstellationEntry] = useState<DiaryEntryItem>();
  const [constellationPhotoUrl, setConstellationPhotoUrl] = useState<string | null>(null);
  const [constellationPhotoLoading, setConstellationPhotoLoading] = useState(false);
  const [constellationPhotoBusy, setConstellationPhotoBusy] = useState(false);
  const [constellationPhotoRemoving, setConstellationPhotoRemoving] = useState(false);
  const [constellationPhotoError, setConstellationPhotoError] = useState("");
  const [selectedPersonHandle, setSelectedPersonHandle] = useState("");
  const [showAllConstellations, setShowAllConstellations] = useState(false);
  const [groupedConstellationEntries, setGroupedConstellationEntries] = useState<DiaryEntryItem[]>([]);
  const [constellationLoading, setConstellationLoading] = useState(false);
  const [starfieldSize, setStarfieldSize] = useState({ width: 0, height: 0 });
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultMessage, setVaultMessage] = useState("");
  const [vaultDemoTampered, setVaultDemoTampered] = useState(false);
  const [vaultRemoteTampered, setVaultRemoteTampered] = useState(false);
  const [vaultTechnicalOpen, setVaultTechnicalOpen] = useState(false);

  const availableMonths = useMemo(() => {
    const entryMonths = entries.map((entry) => entry.date.slice(0, 7)).filter((value) => /^\d{4}-\d{2}$/.test(value));
    return [...new Set([...entryMonths, ...recentMonths()])].sort((a, b) => b.localeCompare(a));
  }, [entries]);
  const calendarMonth = availableMonths.includes(month) ? month : availableMonths[0] ?? month;
  const chainEntries = useMemo(() => entries.filter((entry) => !entry.isDraft).sort((a, b) => (a.sequence ?? Number.MAX_SAFE_INTEGER) - (b.sequence ?? Number.MAX_SAFE_INTEGER)), [entries]);
  const constellationEntries = useMemo(
    () => selectedPersonHandle && !showAllConstellations
      ? groupedConstellationEntries
      : entries.filter((entry) => !entry.isDraft).slice(0, STAR_POSITIONS.length),
    [entries, groupedConstellationEntries, selectedPersonHandle, showAllConstellations],
  );
  const moodEntries = useMemo(
    () => entries.filter((entry) => !entry.isDraft && (selectedMood === undefined || entry.mood === selectedMood)),
    [entries, selectedMood],
  );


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
  }, [calendarMonth, idToken, refreshKey, screen]);

  useEffect(() => {
    if (!idToken || screen !== "Star") return;
    let current = true;
    void listPeople(idToken)
      .then((result) => {
        if (current) {
          setPeople(result.people);
          if (!selectedPersonHandle && !showAllConstellations && result.people[0]?.handle) {
            setSelectedPersonHandle(result.people[0].handle);
          }
        }
      })
      .catch((error: unknown) => {
        if (current) setCalendarError(error instanceof Error ? error.message : "Could not load trusted people.");
      });
    return () => { current = false; };
  }, [idToken, refreshKey, screen, selectedPersonHandle, showAllConstellations]);

  useEffect(() => {
    if (!idToken || screen !== "Star" || !selectedPersonHandle || showAllConstellations) return;
    let current = true;
    void Promise.resolve().then(() => {
      if (!current) return;
      setConstellationLoading(true);
      return listConstellationEntries(idToken, selectedPersonHandle, ownerUid)
        .then((result) => {
          if (!current) return;
          setGroupedConstellationEntries(result.map((entry) => ({
            id: entry.entryId,
            title: entry.title ?? undefined,
            date: entry.entryDate ?? "",
            time: entry.entryTime ?? undefined,
            category: entry.journal ?? "Personal",
            source: "TEXT",
            excerpt: entry.title ?? `${entry.entryDate ?? "A"} memory`,
            aiTone: (entry.mood ?? 3) <= 2 ? "moon" : "sparkle",
            tags: entry.tags,
            people: entry.people,
            starred: false,
            isDraft: false,
            mood: entry.mood ?? undefined,
          })));
          setCalendarError("");
        })
        .catch((error: unknown) => {
          if (current) setCalendarError(error instanceof Error ? error.message : "Could not load this constellation.");
        })
        .finally(() => {
          if (current) setConstellationLoading(false);
        });
    });
    return () => { current = false; };
  }, [idToken, ownerUid, refreshKey, screen, selectedPersonHandle, showAllConstellations]);

  useEffect(() => {
    if (!idToken || !constellationEntry || screen !== "Star") return;
    let current = true;
    void Promise.resolve().then(() => {
      if (!current) return;
      setConstellationPhotoLoading(true);
      setConstellationPhotoError("");
      return getConstellationPhoto(idToken, constellationEntry.id)
        .then((result) => {
          if (current) setConstellationPhotoUrl(result.photoUrl);
        })
        .catch((error: unknown) => {
          if (current) setConstellationPhotoError(error instanceof Error ? error.message : "Could not load the entry photo.");
        })
        .finally(() => {
          if (current) setConstellationPhotoLoading(false);
        });
    });
    return () => { current = false; };
  }, [constellationEntry, idToken, refreshKey, screen]);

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
    if (!idToken) { setVaultMessage("Sign in to check your records."); return; }
    if (!chainEntries.length) { setVaultMessage("There are no published records to check yet."); return; }
    setVaultBusy(true); setVaultMessage("");
    try {
      const latest = chainEntries[chainEntries.length - 1];
      const result = await checkOwnerEntryChain(idToken, latest.id);
      if ("accessGranted" in result && result.accessGranted === false) {
        setVaultRemoteTampered(true);
        setVaultMessage("The records could not be verified. For safety, they have been locked and no saved record was restored.");
      } else {
        setVaultRemoteTampered(false);
        setVaultMessage("Your records are intact. No changes were detected.");
      }
    } catch (error) {
      setVaultMessage(error instanceof Error ? error.message : "Could not check your records.");
    } finally { setVaultBusy(false); }
  }

  function runVaultTamperDemo() {
    setVaultRemoteTampered(false);
    setVaultDemoTampered(true);
    setVaultMessage("Protection test: a sample copy was changed. No saved entry was changed.");
  }

  function restoreVaultDemo() {
    setVaultDemoTampered(false);
    setVaultMessage("Protection test reset. No saved entry was changed.");
  }

  async function addConstellationPhoto() {
    if (!idToken || !constellationEntry) return;
    setConstellationPhotoBusy(true);
    setConstellationPhotoError("");
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setConstellationPhotoError("Allow photo-library access to attach a picture.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.85,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const mimeType = asset.mimeType
        ?? (asset.uri.toLowerCase().endsWith(".png") ? "image/png"
          : asset.uri.toLowerCase().endsWith(".webp") ? "image/webp"
            : "image/jpeg");
      if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
        setConstellationPhotoError("Choose a JPEG, PNG, or WebP image.");
        return;
      }
      const uploaded = await uploadConstellationPhoto(
        idToken,
        constellationEntry.id,
        asset.uri,
        mimeType,
        asset.fileName ?? `memory.${mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg"}`,
      );
      setConstellationPhotoUrl(uploaded.photoUrl);
    } catch (error) {
      setConstellationPhotoError(error instanceof Error ? error.message : "Could not upload the photo.");
    } finally {
      setConstellationPhotoBusy(false);
    }
  }

  async function removeSelectedConstellationPhoto() {
    if (!idToken || !constellationEntry) return;
    setConstellationPhotoBusy(true);
    setConstellationPhotoRemoving(true);
    setConstellationPhotoError("");
    try {
      await removeConstellationPhoto(idToken, constellationEntry.id);
      setConstellationPhotoUrl(null);
    } catch (error) {
      setConstellationPhotoError(error instanceof Error ? error.message : "Could not remove the photo.");
    } finally {
      setConstellationPhotoBusy(false);
      setConstellationPhotoRemoving(false);
    }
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
      {people.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.personPicker}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show all published memories"
          accessibilityState={{ selected: showAllConstellations }}
          onPress={() => {
            setShowAllConstellations(true);
            setSelectedPersonHandle("");
            setConstellationLoading(false);
            setConstellationEntry(undefined);
            setConstellationPhotoUrl(null);
          }}
          style={[styles.personChip, showAllConstellations && styles.personChipSelected]}
        >
          <Text style={[styles.personChipText, showAllConstellations && styles.personChipTextSelected]}>
            All
          </Text>
        </Pressable>
        {people.map((person) => <Pressable
          key={person.uid}
          accessibilityRole="button"
          accessibilityState={{ selected: selectedPersonHandle === person.handle }}
          onPress={() => {
            setShowAllConstellations(false);
            setSelectedPersonHandle(person.handle);
            setConstellationEntry(undefined);
            setConstellationPhotoUrl(null);
          }}
          style={[styles.personChip, selectedPersonHandle === person.handle && styles.personChipSelected]}
        >
          <Text style={[styles.personChipText, selectedPersonHandle === person.handle && styles.personChipTextSelected]}>
            {person.name || person.handle}
          </Text>
        </Pressable>)}
      </ScrollView> : null}
      {constellationLoading ? <Text style={styles.caption}>Loading this person&apos;s constellation…</Text> : null}
      <View
        onLayout={(event) => setStarfieldSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
        style={[styles.starfield, width >= 760 && styles.starfieldWide]}
      >
        <View pointerEvents="none" style={styles.nebulaGlow} />
        <View pointerEvents="none" style={styles.nebulaGlowSecond} />
        <View pointerEvents="none" style={styles.starfieldHaze} />
        {BACKDROP_STARS.map((star, index) => <View
          key={`backdrop-${index}`}
          pointerEvents="none"
          style={[styles.backdropStar, {
            left: `${star.x * 100}%`,
            top: `${star.y * 100}%`,
            width: star.size,
            height: star.size,
          }]}
        />)}
        <View pointerEvents="none" style={styles.starfieldHeader}>
          <View>
            <Text style={styles.starfieldEyebrow}>MEMORY SKY</Text>
            <Text style={styles.starfieldCaption}>A constellation of your moments</Text>
          </View>
          <View style={styles.starfieldBadge}>
            <MaterialCommunityIcons name="star-four-points" size={11} color="#A7E9FF" />
            <Text style={styles.starfieldCount}>{constellationEntries.length}</Text>
          </View>
        </View>
        {constellationEntries.slice(1).map((entry, index) => {
          const from = STAR_POSITIONS[index];
          const to = STAR_POSITIONS[index + 1];
          const x1 = from.x * starfieldSize.width;
          const y1 = from.y * starfieldSize.height;
          const x2 = to.x * starfieldSize.width;
          const y2 = to.y * starfieldSize.height;
          const length = Math.hypot(x2 - x1, y2 - y1);
          return <View key={`link-${entry.id}`} pointerEvents="none" style={[styles.constellationLine, { left: (x1 + x2) / 2 - length / 2, top: (y1 + y2) / 2, width: length, transform: [{ rotate: `${Math.atan2(y2 - y1, x2 - x1)}rad` }] }]} />;
        })}
        {constellationEntries.map((entry, index) => {
          const position = STAR_POSITIONS[index];
          return <Pressable
            key={entry.id}
            accessibilityRole="button"
            accessibilityLabel={`Select memory from ${entry.date}`}
            accessibilityState={{ selected: constellationEntry?.id === entry.id }}
            onPress={() => {
              if (constellationEntry?.id === entry.id) {
                onOpenEntry?.(entry);
                return;
              }
              setConstellationPhotoUrl(null);
              setConstellationEntry(entry);
            }}
            style={[styles.starNode, { left: `${position.x * 100}%`, top: `${position.y * 100}%` }, constellationEntry?.id === entry.id && styles.starNodeSelected]}
          >
            <MaterialCommunityIcons name="star-four-points" size={20} color="#C8F3FF" />
          </Pressable>;
        })}
        {!constellationEntries.length ? <View pointerEvents="none" style={styles.starfieldEmpty}>
          <MaterialCommunityIcons name="creation" size={25} color="#9BCFE4" />
          <Text style={styles.starfieldEmptyText}>Published memories will appear here as stars.</Text>
        </View> : null}
      </View>
      {constellationEntry ? <Card style={styles.constellationDetail}>
        <Text style={styles.sectionTitle}>{constellationEntry.title || `${constellationEntry.date} memory`}</Text>
        <Text style={styles.body}>{constellationEntry.date} · {constellationEntry.category}</Text>
        <Text style={styles.body}>{constellationEntry.excerpt}</Text>
        <Text style={styles.caption}>Connected people: {constellationEntry.people?.length
          ? constellationEntry.people.map((handle) => people.find((person) => person.handle === handle)?.name ?? handle).join(", ")
          : "No people tagged"}</Text>
        {constellationPhotoLoading ? <Text style={styles.caption}>Loading photo…</Text> : null}
        {constellationPhotoUrl && idToken ? <Image
          source={{ uri: constellationPhotoUrl, headers: { Authorization: `Bearer ${idToken}` } }}
          style={styles.constellationPhoto}
          contentFit="cover"
          cachePolicy="none"
        /> : null}
        {constellationPhotoError ? <Text accessibilityRole="alert" style={styles.caption}>{constellationPhotoError}</Text> : null}
        <View style={styles.constellationActions}>
          <Pressable disabled={constellationPhotoBusy || constellationPhotoLoading} onPress={() => void addConstellationPhoto()} style={styles.photoButton}>
            <Text style={styles.buttonText}>{constellationPhotoBusy && !constellationPhotoRemoving ? "Uploading…" : constellationPhotoUrl ? "Replace photo" : "Add photo"}</Text>
          </Pressable>
          {constellationPhotoUrl ? <Pressable
            disabled={constellationPhotoBusy || constellationPhotoLoading}
            onPress={() => void removeSelectedConstellationPhoto()}
            style={[styles.photoButton, styles.removePhotoButton]}
          >
            <Text style={styles.removePhotoButtonText}>{constellationPhotoRemoving ? "Removing…" : "Remove photo"}</Text>
          </Pressable> : null}
          <Pressable onPress={() => onOpenEntry?.(constellationEntry)} style={styles.photoButton}>
            <Text style={styles.buttonText}>Open entry</Text>
          </Pressable>
        </View>
      </Card> : null}
      <View style={styles.symbolCaption}><Text style={styles.body}>Select a star to view its memory and tagged people.</Text></View>
      <Text style={styles.sectionTitle}>Emotion Symbol</Text>
      <View style={styles.emotionCard}>{moods.map((mood) => <Pressable
        key={mood.label}
        accessibilityRole="button"
        accessibilityState={{ selected: selectedMood === mood.mood }}
        onPress={() => setSelectedMood((current) => current === mood.mood ? undefined : mood.mood)}
        style={[styles.emotionItem, selectedMood === mood.mood && styles.emotionItemSelected]}
      >{mood.icon ? <MaterialCommunityIcons name={mood.icon} size={23} color={ink} /> : <Saturn small />}<Text style={styles.emotionLabel}>{mood.label}</Text></Pressable>)}</View>
      {selectedMood !== undefined ? <Pressable onPress={() => setSelectedMood(undefined)} style={styles.clearMood}><Text style={styles.caption}>Clear emotion filter</Text></Pressable> : null}
      <Text style={styles.sectionTitle}>{selectedMood === undefined ? "Published memories" : `${moods.find((mood) => mood.mood === selectedMood)?.label} memories`}</Text>
      {moodEntries.length ? moodEntries.map((entry) => <Pressable key={entry.id} onPress={() => onOpenEntry?.(entry)} style={styles.moodEntry}>
        <MaterialCommunityIcons name={moods.find((mood) => mood.mood === entry.mood)?.icon ?? "star-four-points"} size={18} color="#168EE8" />
        <View style={styles.moodEntryCopy}><Text style={styles.body}>{entry.title || `${entry.date} memory`}</Text><Text style={styles.caption}>{entry.date} · {entry.category}</Text></View>
      </Pressable>) : <Text style={styles.caption}>{selectedMood === undefined ? "Publish a memory to see it here." : "No published memories match this emotion yet."}</Text>}
      <Text style={[styles.title, styles.moodTitle]}>Mood Insight</Text>
      <Text style={styles.sectionTitle}>Monthly Mood Calendar</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.months}>{availableMonths.map((item) => <Pressable key={item} onPress={() => { setMonth(item); setSelectedDay(11); }} style={[styles.monthChip, calendarMonth === item && styles.monthChipSelected]}><Text style={styles.monthText}>{item}</Text></Pressable>)}</ScrollView>
      <View style={styles.calendar}>{["Sun", "Mon", "Tues", "Wed", "Thur", "Fri", "Sat"].map((day) => <View key={day} style={styles.weekday}><Text style={styles.weekdayText}>{day}</Text></View>)}{days.map((day, index) => { const dateKey = `${calendarMonth}-${String(day.date).padStart(2, "0")}`; const hasMood = !day.outside && (idToken ? moodDays.some((item) => item.date === dateKey && item.entries.length > 0) : entries.some((item) => item.date === dateKey)); const mood = moodDays.find((item) => item.date === dateKey)?.entries[0]?.mood ?? entries.find((item) => item.date === dateKey)?.mood; return <Pressable key={index} disabled={day.outside} onPress={() => setSelectedDay(day.date)} style={[styles.calendarDay, !day.outside && selectedDay === day.date && styles.calendarDaySelected]}><Text style={[styles.calendarDate, day.outside && styles.calendarOutside]}>{day.date}</Text>{hasMood ? <MaterialCommunityIcons name={mood !== undefined && mood <= 2 ? "moon-waning-crescent" : "star-four-points"} size={15} color="#65C8FF" style={styles.dayMoodIcon} /> : null}</Pressable>; })}</View>
      {calendarError ? <Text accessibilityRole="alert" style={styles.caption}>{calendarError}</Text> : null}
      {onThisDay.length ? <Card><Text style={styles.sectionTitle}>On This Day</Text>{onThisDay.map((item) => <Text key={item.entryId} style={styles.body}>{item.entryDate} · {item.title || "A memory"}{item.journal ? ` · ${item.journal}` : ""}</Text>)}</Card> : null}
    </ScrollView>;
  }

  if (screen === "Bucket") return <BucketListScreen idToken={idToken} refreshKey={refreshKey} />;
  if (screen === "Legacy") return <LegacyModeScreen entries={entries} idToken={idToken} ownerUid={ownerUid} refreshKey={refreshKey} />;

  return <ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.title}>Vault</Text>
    <Card style={styles.hashCard}>
      <Text style={styles.sectionTitle}>Record Protection</Text>
      <Text style={styles.body}>{chainEntries.length ? `${chainEntries.length} published ${chainEntries.length === 1 ? "record" : "records"} are being protected.` : "Published records will appear here."}</Text>
      <Text style={styles.body}>Eternita keeps a history of your entries. If someone changes or removes a record, the protection check will detect it.</Text>
    </Card>
    <View style={styles.vaultActions}>
      <Pressable disabled={vaultBusy} onPress={verifyVault} style={[styles.verifyButton, vaultBusy && styles.vaultDisabled]}><Text style={styles.buttonText}>{vaultBusy ? "Checking..." : "Check My Records"}</Text></Pressable>
      <Pressable onPress={runVaultTamperDemo} style={styles.tamperButton}><Text style={styles.buttonText}>Test Protection</Text></Pressable>
    </View>
    {vaultMessage ? <View style={[styles.vaultNotice, (vaultDemoTampered || vaultRemoteTampered) && styles.vaultNoticeError]}><Text style={styles.body}>{vaultMessage}</Text>{vaultDemoTampered ? <Pressable onPress={restoreVaultDemo} style={styles.restoreButton}><Text style={styles.buttonText}>Restore</Text></Pressable> : null}</View> : null}
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: vaultTechnicalOpen }} onPress={() => setVaultTechnicalOpen((open) => !open)} style={styles.technicalHeading}>
      <Text style={styles.technicalTitle}>{vaultTechnicalOpen ? "▾" : "▸"} View AI Safety Rules</Text>
      <Text style={styles.caption}>Technical details</Text>
    </Pressable>
    {vaultTechnicalOpen ? <View style={styles.technicalPanel}>
      <Text style={styles.sectionTitle}>AI Safety Rules</Text>
      <Card style={styles.aiCard}><Text style={styles.body}>The AI may use only entries you have allowed the current person to see. It must cite real records, quote the original words, and say when no record exists. It must never pretend to be the diary owner.</Text></Card>
      <Text style={styles.sectionTitle}>Technical Details</Text>
      <Card style={styles.hashCard}>
        <Text style={styles.sectionTitle}>Hash chain: {chainEntries.length} blocks</Text>
        <Text style={styles.body}>An edit adds a new version and a delete adds a history marker, preserving the original record in the chain.</Text>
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
      <Card style={styles.aiCard}><Text style={styles.body}><Text style={styles.bold}>Model</Text> · Gemini 2.5 Flash{"\n"}<Text style={styles.bold}>Tools</Text> · search_entries, check_access, fetch_entry, cite_formatter</Text></Card>
      <Text style={styles.sectionTitle}>System Paradigms</Text>
      <Card style={styles.paradigmCard}><Text style={styles.body}>Diary model: object-oriented{"\n"}Entry pipeline: functional{"\n"}Writing modes: object-oriented{"\n"}Access rules: logic (Prolog){"\n"}Legacy Policy: language design{"\n"}Grounded Q&amp;A: scripting</Text></Card>
    </View> : null}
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
  personPicker: { flexDirection: "row", gap: 8, paddingVertical: 2 },
  personChip: { borderWidth: 1, borderColor: "#684016", borderRadius: 18, backgroundColor: "#DDA465", paddingHorizontal: 12, paddingVertical: 7 },
  personChipSelected: { backgroundColor: "#74502B", borderColor: "#D9B58B" },
  personChipText: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 12 },
  personChipTextSelected: { color: "#FFF7EA" },
  starfield: { height: 220, borderRadius: 18, borderWidth: 1, borderColor: "#294C68", backgroundColor: "#071522", overflow: "hidden", position: "relative", marginTop: 1 },
  starfieldWide: { height: 290 },
  nebulaGlow: { position: "absolute", width: "62%", height: 170, top: -98, right: "-8%", borderRadius: 120, backgroundColor: "rgba(49, 133, 188, 0.25)" },
  nebulaGlowSecond: { position: "absolute", width: "52%", height: 135, bottom: -96, left: "7%", borderRadius: 100, backgroundColor: "rgba(111, 80, 155, 0.2)" },
  starfieldHaze: { position: "absolute", width: "72%", height: 1, top: "58%", left: "14%", backgroundColor: "rgba(112, 193, 223, 0.18)" },
  backdropStar: { position: "absolute", borderRadius: 5, backgroundColor: "#C5EFFF", opacity: 0.72 },
  starfieldHeader: { position: "absolute", top: 11, left: 15, right: 15, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  starfieldEyebrow: { color: "#D5F2FF", fontFamily: "EternitaDisplayBold", fontSize: 9, letterSpacing: 1.7 },
  starfieldCaption: { color: "#8FB7CB", fontFamily: "Georgia", fontSize: 9, marginTop: 2 },
  starfieldBadge: { minWidth: 36, height: 26, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 8, borderRadius: 14, borderWidth: 1, borderColor: "rgba(159, 220, 244, 0.42)", backgroundColor: "rgba(19, 51, 72, 0.78)" },
  starfieldCount: { color: "#D5F2FF", fontFamily: "Georgia", fontSize: 10, fontWeight: "700" },
  constellationLine: { position: "absolute", height: 0, borderTopWidth: 1, borderColor: "rgba(96, 216, 245, 0.8)", borderStyle: "dashed" },
  starNode: { position: "absolute", width: 36, height: 36, marginLeft: -18, marginTop: -18, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "#173B56", borderWidth: 1, borderColor: "#8BE2FF", shadowColor: "#59C8F4", shadowOpacity: 0.55, shadowRadius: 9, elevation: 5 },
  starNodeSelected: { backgroundColor: "#3176A0", borderColor: "#FFF", shadowOpacity: 0.9, shadowRadius: 13 },
  starfieldEmpty: { position: "absolute", alignSelf: "center", top: "44%", alignItems: "center", gap: 6, paddingHorizontal: 12 },
  starfieldEmptyText: { color: "#D4ECF7", fontFamily: "Georgia", fontSize: 12, textAlign: "center" },
  constellationDetail: { backgroundColor: "#C58A50" },
  constellationPhoto: { width: "100%", height: 180, borderRadius: 8, backgroundColor: "#21170E" },
  constellationActions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  photoButton: { minHeight: 32, justifyContent: "center", paddingHorizontal: 12, borderWidth: 1, borderColor: edge, borderRadius: 16, backgroundColor: orange },
  removePhotoButton: { backgroundColor: "#EBD0B1", borderColor: "#9B442C" },
  removePhotoButtonText: { color: "#7A281B", fontFamily: "EternitaDisplayBold", fontSize: 13 },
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
  emotionItemSelected: { backgroundColor: "#FFBE77", borderRadius: 9, paddingHorizontal: 7, paddingVertical: 4 },
  emotionLabel: { color: ink, fontFamily: "Georgia", fontSize: 10 },
  clearMood: { alignSelf: "flex-end", paddingHorizontal: 4, paddingVertical: 3 },
  moodEntry: { flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: edge, backgroundColor: "#E7A55B" },
  moodEntryCopy: { flex: 1, gap: 2 },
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
  technicalHeading: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderWidth: 1, borderColor: edge, borderRadius: 10, backgroundColor: "#EAA259" },
  technicalTitle: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 15, lineHeight: 19 },
  technicalPanel: { gap: 7 },
});
