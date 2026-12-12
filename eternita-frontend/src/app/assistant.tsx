import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { getCurrentProfile } from "../features/account/api";
import { getFirebaseAuth } from "../features/account/firebase";
import { askBackend, type AskResult } from "../features/api-auxiliary";

type Message = { id: string; role: "assistant" | "user"; text: string; citations?: string[] };
type Identity = { idToken: string; ownerUid: string; name: string; role: "owner" | "recipient" };
type SpeechResultEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type SpeechErrorEvent = { error: string };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

const QUICK_PROMPTS = ["Summarize my day", "What did I write about family?", "What did I write about travel?"];
const greeting = "Hi! I'm Eternita AI. Ask me about your diary, your mood, or what you wrote. I only use entries you're allowed to see.";

function formatAssistantAnswer(answer: string, entryIds: string[] = []): string {
  const safeAnswer = entryIds.reduce((text, id) => id ? text.split(id).join("") : text, answer);
  const lines = safeAnswer.split(/\r?\n/);
  const formatted: string[] = [];
  let tableRows: string[] = [];

  const flushTable = () => {
    if (!tableRows.length) return;
    const rows = tableRows
      .map((line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim()))
      .filter((cells) => cells.length > 1 && !cells.every((cell) => /^:?-{2,}:?$/.test(cell)));
    const headers = rows.shift()?.map((cell) => cell.replace(/[*_`]/g, "").toLowerCase()) ?? [];
    const titleIndex = headers.findIndex((header) => header.includes("title"));
    const accessIndex = headers.findIndex((header) => header.includes("access"));
    const contentIndex = headers.findIndex((header) => header.includes("content"));
    const citationIndex = headers.findIndex((header) => header.includes("citation"));
    const datePattern = /\d{4}-\d{2}-\d{2}/;
    for (const cells of rows) {
      const citation = citationIndex >= 0 ? cells[citationIndex] ?? "" : "";
      const date = citation.match(datePattern)?.[0] ?? cells.find((cell) => datePattern.test(cell))?.match(datePattern)?.[0];
      const title = titleIndex >= 0 ? cells[titleIndex] : "";
      const access = accessIndex >= 0 ? cells[accessIndex] : "";
      const content = contentIndex >= 0 ? cells[contentIndex] : "";
      const heading = [date, title].filter(Boolean).join(" · ") || "Shared memory";
      const cleanedContent = content.replace(/[*_`]/g, "").trim();
      formatted.push(`${heading}${access ? ` (${access.replace(/[*_`]/g, "")})` : ""}${cleanedContent ? `\n${cleanedContent}` : ""}`);
    }
    tableRows = [];
  };

  for (const line of lines) {
    if (line.trim().startsWith("|") && line.includes("|")) {
      tableRows.push(line);
      continue;
    }
    flushTable();
    if (/^\s*sources?:/i.test(line)) continue;
    formatted.push(line.replace(/[*_`]/g, "").trimEnd());
  }
  flushTable();
  return formatted.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function citationDateLabel(citation: string): string | undefined {
  const date = citation.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  return date ? new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : undefined;
}

export default function AssistantRoute() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const compact = width < 640;
  const [identity, setIdentity] = useState<Identity>();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const [messages, setMessages] = useState<Message[]>([{ id: "greeting", role: "assistant", text: greeting }]);
  const listRef = useRef<ScrollViewInstance>(null);
  const messageSequence = useRef(0);
  const speechRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const user = getFirebaseAuth().currentUser;
      if (!user) {
        if (active) setError("Sign in to Eternita to send questions to the AI assistant.");
        return;
      }
      try {
        const idToken = await user.getIdToken();
        const profile = await getCurrentProfile(idToken);
        const ownerUid = profile.role === "owner" ? profile.uid : profile.ownerUid;
        if (!ownerUid) throw new Error("This Asker account is not linked to an owner.");
        if (active) setIdentity({ idToken, ownerUid, name: profile.name, role: profile.role });
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : "Could not open the assistant.");
      }
    })();
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    listRef.current?.scrollToEnd({ animated: true });
  }, [messages, busy]);

  async function sendQuestion(value = question) {
    const prompt = value.trim();
    const user = getFirebaseAuth().currentUser;
    if (!prompt || busy) return;
    if (!identity || !user) {
      setError("Sign in to Eternita to send this question to the AI assistant.");
      return;
    }
    messageSequence.current += 1;
    const sequence = messageSequence.current;
    const userMessage: Message = { id: `${sequence}-user`, role: "user", text: prompt };
    setMessages((current) => [...current, userMessage]);
    setQuestion("");
    setBusy(true);
    setError("");
    try {
      const idToken = await user.getIdToken();
      const result: AskResult = await askBackend(idToken, identity.ownerUid, prompt);
      const response = result.status === "success"
        ? result.answer
        : result.error?.message ?? result.answer ?? "I couldn't find an answer in the entries you're allowed to see.";
      const citationDates = [...new Set((result.citations ?? []).map(citationDateLabel).filter((date): date is string => Boolean(date)))];
      setMessages((current) => [...current, {
        id: `${sequence}-assistant`,
        role: "assistant",
        text: formatAssistantAnswer(response, result.selectedEntryIds),
        citations: citationDates,
      }]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not reach Eternita AI. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function toggleVoiceInput() {
    if (listening) {
      speechRef.current?.stop();
      setListening(false);
      return;
    }
    if (Platform.OS !== "web" || typeof window === "undefined") {
      setError("Voice input is available in supported web browsers for now.");
      return;
    }
    const speechWindow = window as SpeechWindow;
    const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("This browser does not support voice input. You can type your question instead.");
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = navigator.language || "en-US";
      recognition.interimResults = false;
      recognition.continuous = false;
      recognition.onresult = (event) => {
        const transcript = Array.from(event.results).map((result) => result[0]?.transcript ?? "").join(" ").trim();
        if (transcript) setQuestion((current) => current ? `${current} ${transcript}` : transcript);
        setError("");
      };
      recognition.onerror = (event) => setError(event.error === "not-allowed" ? "Allow microphone access in your browser to use voice input." : "Could not recognize speech. Please try again or type your question.");
      recognition.onend = () => setListening(false);
      speechRef.current = recognition;
      setError("");
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setError("Could not start voice input. Please check microphone access.");
    }
  }

  function close() {
    if (router.canGoBack()) router.back();
    else router.replace(identity?.role === "recipient" ? "/asker" : "/owner");
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={[styles.page, compact && styles.pageCompact]}>
        <View style={styles.header}>
          <View style={styles.brandLine}>
            <MaterialCommunityIcons name="book-open-page-variant-outline" size={25} color={ink} />
            <View>
              <Text style={styles.brand}>Eternita</Text>
              <Text style={styles.role}>{identity ? `Asking as ${identity.role === "owner" ? "the owner" : identity.name}` : "Your private assistant"}</Text>
            </View>
          </View>
          <Pressable onPress={close} style={styles.close} accessibilityLabel="Close assistant" accessibilityRole="button">
            <MaterialCommunityIcons name="close" size={19} color={ink} />
          </Pressable>
        </View>

        {!identity && !error ? <View style={styles.loading}><ActivityIndicator color={ink} /></View> : null}
        {error && !identity ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}

        <ScrollView
          ref={listRef}
          style={styles.messages}
          contentContainerStyle={styles.messagesContent}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        >
          {messages.map((message) => (
            <View key={message.id} style={[styles.messageRow, message.role === "user" && styles.userRow]}>
              <View style={[styles.bubble, message.role === "user" ? styles.userBubble : styles.assistantBubble]}>
                <Text style={styles.messageText}>{message.text}</Text>
                {message.citations?.length ? <Text style={styles.citations}>Sources: {message.citations.join(" · ")}</Text> : null}
              </View>
            </View>
          ))}
          {busy ? <View style={styles.messageRow}><View style={styles.assistantBubble}><Text style={styles.messageText}>Eternita is thinking…</Text></View></View> : null}
        </ScrollView>

        <ScrollView horizontal style={styles.promptScroller} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickPrompts} keyboardShouldPersistTaps="handled">
          {QUICK_PROMPTS.map((prompt) => (
            <Pressable key={prompt} disabled={busy} onPress={() => void sendQuestion(prompt)} style={[styles.promptChip, busy && styles.disabled]}>
              <Text style={styles.promptText}>{prompt}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {error && identity ? <Text accessibilityRole="alert" style={styles.inlineError}>{error}</Text> : null}
        <View style={styles.composer}>
          <TextInput
            value={question}
            onChangeText={setQuestion}
            placeholder="Ask Eternita..."
            placeholderTextColor="#805F3D"
            style={styles.input}
            editable={Boolean(identity) && !busy}
            onSubmitEditing={() => void sendQuestion()}
            returnKeyType="send"
            accessibilityLabel="Ask Eternita a question"
          />
          <Pressable disabled={!identity || !question.trim() || busy} onPress={() => void sendQuestion()} style={[styles.send, (!identity || !question.trim() || busy) && styles.disabled]} accessibilityLabel="Send question" accessibilityRole="button">
            <MaterialCommunityIcons name="send" size={19} color="#FFF4E5" />
          </Pressable>
          <Pressable disabled={!identity || busy} onPress={toggleVoiceInput} style={[styles.mic, listening && styles.micListening, (!identity || busy) && styles.disabled]} accessibilityLabel={listening ? "Stop voice input" : "Start voice input"} accessibilityRole="button">
            <MaterialCommunityIcons name={listening ? "microphone-off" : "microphone"} size={20} color={ink} />
          </Pressable>
        </View>
        <Text style={styles.privacy}>Answers use only entries your account is allowed to access.</Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const ink = "#48280E";
const orange = "#FFAB58";
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: orange },
  page: { flex: 1, width: "100%", maxWidth: 1050, alignSelf: "center", paddingHorizontal: 22, paddingTop: 14, paddingBottom: 12 },
  pageCompact: { paddingHorizontal: 12, paddingTop: 9, paddingBottom: 8 },
  header: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderColor: "#99612E", paddingBottom: 7 },
  brandLine: { flexDirection: "row", alignItems: "center", gap: 7 },
  brand: { color: ink, fontFamily: "EternitaDisplay", fontSize: 19, lineHeight: 22 },
  role: { color: "#775333", fontFamily: "EternitaScript", fontSize: 11, lineHeight: 13 },
  close: { width: 30, height: 30, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: ink, borderRadius: 16 },
  loading: { paddingVertical: 10 },
  error: { marginTop: 8, padding: 9, color: "#8B251B", backgroundColor: "#FFD0A7", borderRadius: 8, fontFamily: "Georgia", fontSize: 12 },
  messages: { flex: 1, minHeight: 0 },
  messagesContent: { flexGrow: 1, justifyContent: "flex-start", paddingTop: 12, paddingBottom: 12, gap: 9 },
  messageRow: { width: "100%", flexDirection: "row", justifyContent: "flex-start" },
  userRow: { justifyContent: "flex-end" },
  bubble: { maxWidth: "82%", paddingHorizontal: 12, paddingVertical: 9, borderRadius: 14 },
  assistantBubble: { backgroundColor: "#FFC17E", borderTopLeftRadius: 5 },
  userBubble: { backgroundColor: "#D9903F", borderTopRightRadius: 5 },
  messageText: { color: ink, fontFamily: "Georgia", fontSize: 13, lineHeight: 19 },
  citations: { color: "#6C4727", marginTop: 8, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#B77A3D", fontFamily: "Georgia", fontSize: 10, lineHeight: 14 },
  promptScroller: { flexGrow: 0, flexShrink: 0, height: 42, maxHeight: 42 },
  quickPrompts: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4 },
  promptChip: { minHeight: 34, paddingHorizontal: 12, justifyContent: "center", borderWidth: 1, borderColor: "#A06A34", borderRadius: 18, backgroundColor: "#FFC17E" },
  promptText: { color: ink, fontFamily: "Georgia", fontSize: 10 },
  composer: { flexDirection: "row", alignItems: "center", gap: 6 },
  input: { flex: 1, minHeight: 42, paddingHorizontal: 13, borderWidth: 1, borderColor: "#B4783A", borderRadius: 9, backgroundColor: "#D3A06D", color: ink, fontFamily: "Georgia", fontSize: 12 },
  send: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: "#9A5A1B" },
  mic: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#A16C35", borderRadius: 18, backgroundColor: "#D89648" },
  micListening: { backgroundColor: "#F28765", borderColor: "#B3331D" },
  disabled: { opacity: 0.5 },
  inlineError: { color: "#8B251B", marginBottom: 5, fontFamily: "Georgia", fontSize: 10 },
  privacy: { color: "#775333", marginTop: 5, textAlign: "center", fontFamily: "Georgia", fontSize: 9 },
});
