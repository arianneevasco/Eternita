import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BookPageFlip } from "../../components/BookPageFlip";
import { AssistantLauncher } from "../../components/AssistantLauncher";
import { ApiError } from "../../api/client";
import { AskerBucketListScreen } from "./AskerBucketListScreen";
import { askBackend, getLegacyStatus, requestLegacyAccess, type AskResult } from "../../features/api-auxiliary";
import { getRecipientEntrySummary } from "../../features/diary/api";
import {
  listRecipientFinalWishes,
  listRecipientLettersOfWishes,
  submitSimulatedDeathReport,
  type RecipientFinalWishes,
  type RecipientLetterOfWishes,
} from "../../features/legacy/api";

type Props = {
  onSignOut: () => void;
  onNavigateToOwner: () => void;
  idToken?: string;
  ownerUid?: string;
  onOpenAssistant?: () => void;
  onOpenProfile?: () => void;
};

type Tab = "Diary" | "Write" | "Bucket" | "Ask" | "Star" | "Legacy" | "Vault";

// Keep denied/no-match outcomes deliberately indistinguishable: the UI must not
// reveal whether matching entries exist when none are permitted for this asker.
const NO_SHAREABLE_RECORDS_MESSAGE = "I have nothing I can share about that.";
type SharedEntryState = "available" | "existence" | "restricted" | "unavailable";
type SharedEntrySummary = { id: string; date: string; accessLevel: string; state: SharedEntryState; summary: string | null };

function getSharedEntryCopy(entry?: SharedEntrySummary) {
  if (entry?.state === "existence") return "This entry mentions you. The owner has not allowed you to read it.";
  if (entry?.state === "restricted") return "This entry is no longer available under the owner’s access rules.";
  if (entry?.state === "unavailable") return "Could not load this entry. Check your connection and ask about it again.";
  return "Entry content is unavailable.";
}

const LEGACY_STATUS_COPY: Record<string, { title: string; detail: string }> = {
  not_requested: { title: "No access request yet", detail: "You can ask the owner to review a request to access permitted memories." },
  pending: { title: "Request pending", detail: "Your request was sent. The owner needs to review it." },
  approved: { title: "Request approved", detail: "The owner approved your request. Access becomes available when it is activated." },
  preauthorized: { title: "Pre-authorized · locked", detail: "The owner invited you and set your access policy. Diary access stays locked until the simulated death report is confirmed." },
  active: { title: "Access active", detail: "You can ask questions about memories allowed by the owner's policy." },
  released: { title: "Access released", detail: "Released memories remain subject to the owner's policy." },
  denied: { title: "Request denied", detail: "The owner did not approve this request. You may send another request if appropriate." },
  revoked: { title: "Access revoked", detail: "The owner turned off access. You may request access again." },
  cancelled: { title: "Request cancelled", detail: "Your previous request was cancelled. You may send a new one." },
  unavailable: { title: "Access status unavailable", detail: "Eternita could not load your access status. Check your connection and try again." },
  unknown: { title: "Checking access", detail: "Your access status is being checked." },
};

const TABS: { key: Tab; glyph: string }[] = [
  { key: "Diary", glyph: "▭" },
  { key: "Write", glyph: "✎" },
  { key: "Bucket", glyph: "☑" },
  { key: "Ask", glyph: "✦" },
  { key: "Star", glyph: "✺" },
  { key: "Legacy", glyph: "⌛" },
  { key: "Vault", glyph: "⛓" },
];

const COLORS = {
  background: "#F4A455",
  card: "#FFCA8E",
  dock: "#E09A54",
  ink: "#3B1E08",
  muted: "#6B4728",
  accent: "#8C5219",
  border: "#7B4A1A",
  light: "#FFF7EA",
};

export function AskerHomeScreen({ onSignOut, onNavigateToOwner, onOpenAssistant, onOpenProfile, idToken, ownerUid }: Props) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = width >= 900;
  const isCompact = width < 560;
  const [activeTab, setActiveTab] = useState<Tab>("Diary");
  const [pageTurn] = useState(() => new Animated.Value(1));
  const [isTurningPage, setIsTurningPage] = useState(false);
  const [question, setQuestion] = useState("");
  const [accessStatus, setAccessStatus] = useState("unknown");
  const [canReportDeath, setCanReportDeath] = useState(false);
  const [legacyRefreshCount, setLegacyRefreshCount] = useState(0);
  const [deathReportStatus, setDeathReportStatus] = useState<"none" | "pending" | "confirmed" | "released">("none");
  const [showDeathReportConfirm, setShowDeathReportConfirm] = useState(false);
  const [recipientLetters, setRecipientLetters] = useState<RecipientLetterOfWishes[]>([]);
  const [recipientFinalWishes, setRecipientFinalWishes] = useState<RecipientFinalWishes[]>([]);
  const [lettersLoading, setLettersLoading] = useState(false);
  const [lettersError, setLettersError] = useState("");
  const [finalWishesLoading, setFinalWishesLoading] = useState(false);
  const [finalWishesError, setFinalWishesError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [answer, setAnswer] = useState<AskResult>();
  const [sharedEntries, setSharedEntries] = useState<SharedEntrySummary[]>([]);
  const [selectedEntry, setSelectedEntry] = useState<SharedEntrySummary>();
  const [refreshingEntries, setRefreshingEntries] = useState(false);

  useEffect(() => {
    if (!idToken || !ownerUid) return;
    void getLegacyStatus(idToken, ownerUid).then((result) => {
      setAccessStatus(result.status);
      setCanReportDeath(result.canReportDeath === true);
      setDeathReportStatus(result.status === "released" ? "released" : result.deathReportStatus ?? "none");
    }).catch(() => setAccessStatus("unavailable"));
  }, [idToken, ownerUid, legacyRefreshCount]);

  useEffect(() => {
    if (!["pending", "confirmed"].includes(deathReportStatus) || ["released", "revoked"].includes(accessStatus) || !idToken || !ownerUid) return;
    const interval = setInterval(() => {
      void getLegacyStatus(idToken, ownerUid)
        .then((result) => {
          setAccessStatus(result.status);
          setCanReportDeath(result.canReportDeath === true);
          setDeathReportStatus(result.status === "released"
            ? "released"
            : result.status === "revoked"
              ? "none"
              : result.deathReportStatus ?? deathReportStatus);
        })
        .catch((error: unknown) => {
          setMessage(error instanceof Error ? error.message : "Could not refresh simulated death status.");
        });
    }, 5_000);
    return () => clearInterval(interval);
  }, [accessStatus, deathReportStatus, idToken, ownerUid]);

  useEffect(() => {
    if (!idToken || !ownerUid || activeTab !== "Legacy") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setLettersLoading(true);
      setLettersError("");
      return listRecipientLettersOfWishes(idToken, ownerUid)
        .then((result) => {
          if (active) setRecipientLetters(result);
        })
        .catch((error: unknown) => {
          if (active) setLettersError(error instanceof Error ? error.message : "Could not load letters of wishes.");
        })
        .finally(() => {
          if (active) setLettersLoading(false);
        });
    });
    return () => { active = false; };
  }, [activeTab, idToken, ownerUid, legacyRefreshCount]);

  useEffect(() => {
    if (!idToken || !ownerUid || activeTab !== "Legacy") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setFinalWishesLoading(true);
      setFinalWishesError("");
      return listRecipientFinalWishes(idToken, ownerUid)
        .then((result) => {
          if (active) setRecipientFinalWishes(result);
        })
        .catch((error: unknown) => {
          if (active) setFinalWishesError(error instanceof Error ? error.message : "Could not load Final Wishes.");
        })
        .finally(() => {
          if (active) setFinalWishesLoading(false);
        });
    });
    return () => { active = false; };
  }, [activeTab, idToken, ownerUid, legacyRefreshCount]);

  async function requestAccess() {
    if (!idToken || !ownerUid) return;
    setBusy(true); setMessage("");
    try { const result = await requestLegacyAccess(idToken, ownerUid); setAccessStatus(result.status); setMessage("Access request sent to the owner."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not request access."); }
    finally { setBusy(false); }
  }

  async function reportOwnerDeath() {
    if (!idToken || !ownerUid) return;
    setBusy(true);
    setMessage("");
    try {
      await submitSimulatedDeathReport(idToken, ownerUid);
      setDeathReportStatus("pending");
      setLegacyRefreshCount((count) => count + 1);
      setShowDeathReportConfirm(false);
      setMessage("Simulated death report submitted. Diary access remains locked while the report is pending confirmation.");
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setDeathReportStatus("pending");
        setShowDeathReportConfirm(false);
        setMessage("A simulated death report is already pending. Diary access stays locked until confirmation.");
      } else {
        setMessage(error instanceof Error ? error.message : "Could not submit the simulated death report.");
      }
    } finally {
      setBusy(false);
    }
  }

  function confirmDeathReport() {
    setMessage("");
    setShowDeathReportConfirm(true);
  }

  async function refreshSharedEntries() {
    if (!idToken || !ownerUid || !sharedEntries.length || refreshingEntries) return;
    setRefreshingEntries(true);
    try {
      const refreshedEntries = await Promise.all(sharedEntries.map(async (entry) => {
        if (entry.state === "existence") return entry;
        try {
          const access = entry.accessLevel === "full" ? "full" : "summary";
          const projection = await getRecipientEntrySummary(idToken, ownerUid, entry.id, access);
          if (!projection.accessGranted) return { ...entry, state: "restricted" as const, summary: null };
          const text = "content" in projection ? projection.content : projection.summary;
          return { ...entry, state: text ? "available" as const : "unavailable" as const, summary: text || null };
        } catch {
          return { ...entry, state: "unavailable" as const, summary: null };
        }
      }));
      setSharedEntries(refreshedEntries);
      const unavailableCount = refreshedEntries.filter((entry) => entry.state === "unavailable").length;
      setMessage(unavailableCount
        ? `${unavailableCount} shared ${unavailableCount === 1 ? "entry could" : "entries could"} not be refreshed. Check your connection and try again.`
        : "");
    } finally {
      setRefreshingEntries(false);
    }
  }

  async function submitQuestion() {
    if (!question.trim() || !idToken || !ownerUid) return;
    setBusy(true); setMessage("");
    try {
      const result = await askBackend(idToken, ownerUid, question.trim());
      setAnswer(result.status === "denied"
        ? { ...result, answer: NO_SHAREABLE_RECORDS_MESSAGE, citations: [], selectedEntryIds: [], accessLevels: {} }
        : result);
      setQuestion("");
      if (result.status === "denied") setMessage("");
      else if (result.status === "error") setMessage("The answer is unavailable right now. Please try again.");
      if (result.status === "success" && result.selectedEntryIds?.length) {
        const summaries = await Promise.all(result.selectedEntryIds.map(async (entryId, index) => {
          const accessLevel = result.accessLevels?.[entryId] ?? "summary";
          const citationDate = result.citations?.[index]?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? "Shared memory";
          if (accessLevel === "existence") return { id: entryId, date: citationDate, accessLevel, state: "existence" as const, summary: null };
          try {
            const access = accessLevel === "full" ? "full" : "summary";
            const projection = await getRecipientEntrySummary(idToken, ownerUid, entryId, access);
            if (!projection.accessGranted) return { id: entryId, date: citationDate, accessLevel, state: "restricted" as const, summary: null };
            const text = "content" in projection ? projection.content : projection.summary;
            return { id: entryId, date: citationDate, accessLevel, state: text ? "available" as const : "unavailable" as const, summary: text || null };
          } catch {
            return { id: entryId, date: citationDate, accessLevel, state: "unavailable" as const, summary: null };
          }
        }));
        const unavailableCount = summaries.filter((entry) => entry.state === "unavailable").length;
        if (unavailableCount) {
          setMessage(`${unavailableCount} cited ${unavailableCount === 1 ? "entry could" : "entries could"} not be loaded. Check your connection and try asking again.`);
        }
        setSharedEntries((current) => {
          const byId = new Map(current.map((entry) => [entry.id, entry]));
          summaries.forEach((entry) => byId.set(entry.id, entry));
          return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date));
        });
      }
    }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not ask Eternita."); }
    finally { setBusy(false); }
  }

  // Diary tab: view shared diary entries from the owner
  return (
    <View style={styles.screen}>
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            isDesktop && styles.desktopScrollContent,
            {
              paddingTop: (isDesktop ? 8 : 12) + insets.top,
              paddingBottom: (isDesktop ? 76 : 96) + insets.bottom,
            },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topBar}>
            <View style={styles.brandGroup}>
              <MaterialCommunityIcons name="book-open-page-variant-outline" size={27} color={COLORS.ink} />
              <Text style={styles.brand}>Eternita</Text>
            </View>

            <View style={styles.headerControls}>
              <View style={styles.roleSwitch}>
                <Pressable
                  onPress={onNavigateToOwner}
                  style={styles.roleSegment}
                  accessibilityRole="button"
                >
                  <Text style={styles.roleText}>OWNER</Text>
                </Pressable>
                <View style={[styles.roleSegment, styles.roleActive]}>
                  <Text style={[styles.roleText, styles.roleTextActive]}>
                    ASKER
                  </Text>
                </View>
              </View>
              <Pressable
                onPress={() => {
                  setMessage("");
                  setLegacyRefreshCount((count) => count + 1);
                  void refreshSharedEntries();
                }}
                disabled={refreshingEntries}
                style={styles.iconCircle}
                accessibilityLabel="Refresh data"
                accessibilityHint="Reload access status and available data. An internet connection is required."
                accessibilityRole="button"
                accessibilityState={{ disabled: refreshingEntries }}
              >
                <MaterialCommunityIcons name="refresh" size={16} color={COLORS.ink} />
              </Pressable>
              <Pressable
                onPress={onNavigateToOwner}
                style={[styles.iconCircle, isCompact && styles.compactSwitchIcon]}
                accessibilityLabel="Switch to owner area"
                accessibilityRole="button"
              >
                <MaterialCommunityIcons name="swap-horizontal" size={16} color={COLORS.ink} />
              </Pressable>
              <Pressable
                onPress={onOpenProfile}
                style={styles.iconCircle}
                accessibilityLabel="Profile settings"
                accessibilityRole="button"
              >
                <MaterialCommunityIcons name="account-cog-outline" size={16} color={COLORS.ink} />
              </Pressable>
              <Pressable
                onPress={onSignOut}
                style={styles.iconCircle}
                accessibilityLabel="Sign out"
                accessibilityRole="button"
              >
                <MaterialCommunityIcons name="power" size={15} color={COLORS.ink} />
              </Pressable>
            </View>
          </View>

          {activeTab === "Diary" ? (
            <View style={styles.diaryPage}>
              <View style={styles.titleBlock}>
                <Text style={styles.pageTitle}>My Diary</Text>
                <Text style={styles.subtitle}>Entries shared with you</Text>
              </View>
              <Text style={styles.sectionTitle}>Shared entries: {sharedEntries.length}</Text>
              {sharedEntries.length ? sharedEntries.map((entry) => (
                <Pressable key={entry.id} onPress={() => setSelectedEntry(entry)} style={styles.summaryCard} accessibilityRole="button" accessibilityLabel={`Open shared entry summary ${entry.date}`}>
                  <View style={styles.summaryHeading}>
                    <Text style={styles.summaryDate}>{entry.date}</Text>
                    <Text style={styles.summaryTag}>SHARED</Text>
                    <MaterialCommunityIcons name="lock-outline" size={18} color={COLORS.accent} />
                  </View>
                  <Text numberOfLines={3} style={styles.summaryText}>{entry.summary ?? getSharedEntryCopy(entry)}</Text>
                  <Text style={styles.readOnly}>Read-only. Only the owner can edit or delete entries.</Text>
                </Pressable>
              )) : (
                <View style={styles.diaryEmpty}>
                  <MaterialCommunityIcons name="book-open-page-variant-outline" size={25} color={COLORS.accent} />
                  <Text style={styles.emptyTitle}>No shared entry summaries yet</Text>
                  <Text style={styles.emptyCopy}>Ask about a memory first. Any entries returned by Eternita will appear here as read-only summaries.</Text>
                  <Pressable onPress={() => setActiveTab("Ask")} style={styles.diaryAskButton}><Text style={styles.diaryAskText}>Ask about a memory</Text></Pressable>
                </View>
              )}
            </View>
          ) : activeTab === "Bucket" ? (
            <AskerBucketListScreen
              idToken={idToken ?? ""}
              ownerUid={ownerUid ?? ""}
              refreshKey={legacyRefreshCount}
            />
          ) : activeTab === "Ask" ? <>
            <View style={styles.titleBlock}>
            <Text style={styles.pageTitle}>Ask Eternita</Text>
            <Text style={styles.subtitle}>
              A thoughtful way to ask about shared memories.
            </Text>
          </View>

          <View
            style={[
              styles.accessCard,
              isDesktop && styles.desktopAccessCard,
            ]}
          >
            <View style={styles.accessHeading}>
              <Text style={styles.lockGlyph}>⌑</Text>
              <Text style={styles.accessTitle}>{accessStatus === "preauthorized" ? "Pre-authorized · locked" : accessStatus === "active" || accessStatus === "released" ? "Access is active" : `Access is ${accessStatus}`}</Text>
              <View style={styles.statusBadge}>
                <Text style={styles.statusText}>PRIVATE</Text>
              </View>
            </View>
            <Text style={styles.accessCopy}>
              {accessStatus === "preauthorized"
                ? canReportDeath
                  ? "The owner invited you and saved a policy for you. Diary access stays locked until the simulated death report is confirmed. You are designated to submit that report."
                  : "The owner invited you and saved a policy for you. Diary access stays locked until the simulated death report is confirmed. Another trusted person was designated to submit the report."
                : "The owner decides what can be shared. Access is available only when the owner’s rules allow it and legacy access is active."}
            </Text>
            {deathReportStatus === "pending" ? <Text style={styles.accessCopy}>Status: Pending · delayed confirmation is active; access remains locked.</Text> : null}
            {deathReportStatus === "confirmed" ? <Text style={styles.accessCopy}>Status: Confirmed · waiting for access release.</Text> : null}
            {accessStatus === "preauthorized" && canReportDeath ? <Pressable onPress={confirmDeathReport} disabled={busy || deathReportStatus === "pending" || deathReportStatus === "confirmed"} style={styles.askButton}><Text style={styles.askButtonText}>{deathReportStatus === "pending" ? "Report pending confirmation" : deathReportStatus === "confirmed" ? "Report confirmed" : busy ? "Please wait…" : "Submit simulated death report"}</Text></Pressable> : null}
            {showDeathReportConfirm && accessStatus === "preauthorized" && canReportDeath ? <View style={styles.deathConfirm}>
              <Text style={styles.accessCopy}>Simulated death trigger · delayed confirmation. This is not real identity verification or a legal instrument. Access stays locked until the report is confirmed.</Text>
              <View style={styles.deathConfirmActions}>
                <Pressable onPress={() => void reportOwnerDeath()} disabled={busy} style={[styles.deathConfirmSubmit, busy && styles.askButtonMuted]} accessibilityRole="button"><Text style={styles.askButtonText}>{busy ? "Submitting…" : "Confirm and submit"}</Text></Pressable>
                <Pressable onPress={() => setShowDeathReportConfirm(false)} disabled={busy} style={styles.deathConfirmCancel} accessibilityRole="button"><Text style={styles.deathConfirmCancelText}>Cancel</Text></Pressable>
              </View>
            </View> : null}
            {message ? <Text accessibilityRole="alert" style={styles.roleError}>{message}</Text> : null}
            {["not_requested", "denied", "revoked", "cancelled"].includes(accessStatus) ? <Pressable onPress={requestAccess} disabled={busy} style={styles.askButton}><Text style={styles.askButtonText}>{busy ? "Please wait…" : "Request access"}</Text></Pressable> : null}
          </View>

          <View style={styles.askSection}>
            <Text style={styles.sectionTitle}>Ask about a memory</Text>
            <TextInput
              value={question}
              onChangeText={setQuestion}
              placeholder="Write your question here..."
              placeholderTextColor={COLORS.muted}
              multiline
              textAlignVertical="top"
              accessibilityLabel="Your question"
              style={[
                styles.questionInput,
                isDesktop && styles.desktopQuestionInput,
              ]}
            />
            <Pressable
              disabled={busy || (accessStatus !== "active" && accessStatus !== "released") || !question.trim()}
              onPress={submitQuestion}
              style={({ pressed }) => [
                styles.askButton,
                isDesktop && styles.desktopAskButton,
                (!question.trim() || pressed) && styles.askButtonMuted,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Ask a question"
            >
              <Text style={styles.askButtonText}>Ask a question</Text>
              <Text style={styles.askButtonGlyph}>➤</Text>
            </Pressable>
            <Text style={styles.previewNote}>
              Questions are answered only from entries permitted by the owner.
            </Text>
            {busy ? <Text style={styles.previewNote}>Working…</Text> : null}
            {message ? <Text accessibilityRole="alert" style={styles.previewNote}>{message}</Text> : null}
          </View>

          <View
            style={[
              styles.emptyState,
              isDesktop && styles.desktopEmptyState,
            ]}
          >
            <Text
              style={[
                styles.emptyGlyph,
                isDesktop && styles.desktopEmptyGlyph,
              ]}
            >
              ✦
            </Text>
            <Text
              style={[
                styles.emptyTitle,
                isDesktop && styles.desktopEmptyTitle,
              ]}
            >
              Your conversation will begin here
            </Text>
            <Text
              style={[
                styles.emptyCopy,
                isDesktop && styles.desktopEmptyCopy,
              ]}
            >
              {answer?.answer ?? "Eternita never shares private memories by default."}
            </Text>
            {answer ? <Text style={styles.answerState}>{answer.status === "denied" ? "NO SHAREABLE RECORDS" : answer.status === "error" ? "ANSWER UNAVAILABLE" : "ANSWER"}</Text> : null}
            {answer?.citations?.length ? <View style={styles.citationsBlock}><Text style={styles.citationHeading}>CITED ENTRIES</Text><View style={styles.citationRow}>{answer.selectedEntryIds.map((entryId, index) => {
              const entry = sharedEntries.find((candidate) => candidate.id === entryId);
              const label = entry?.date ?? answer.citations[index]?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? "Entry date";
              const canOpen = Boolean(entry && entry.accessLevel !== "existence" && entry.summary);
              return <Pressable key={entryId} disabled={!canOpen} onPress={() => entry && setSelectedEntry(entry)} style={[styles.citationPill, !canOpen && styles.citationDisabled]} accessibilityRole="button" accessibilityState={{ disabled: !canOpen }}><MaterialCommunityIcons name={canOpen ? "link-variant" : "lock-outline"} size={13} color={COLORS.accent} /><Text style={styles.citationText}>{label}</Text></Pressable>;
            })}</View></View> : null}
          </View>
          </> : activeTab === "Legacy" ? (
            <View style={styles.rolePage}>
              <View style={styles.titleBlock}>
                <Text style={styles.pageTitle}>Legacy Access</Text>
                <Text style={styles.subtitle}>Your access is controlled by the owner’s rules.</Text>
              </View>
              <View style={styles.roleInfoCard}>
                <View style={styles.accessHeading}>
                  <MaterialCommunityIcons name="key-outline" size={22} color={COLORS.accent} />
                  <Text style={styles.accessTitle}>{(LEGACY_STATUS_COPY[accessStatus] ?? LEGACY_STATUS_COPY.unknown).title}</Text>
                </View>
                <Text style={styles.accessCopy}>{accessStatus === "preauthorized" && !canReportDeath
                  ? "The owner invited you and saved a policy for you. You cannot read entries until the death report is confirmed; another trusted person was designated to submit it."
                  : (LEGACY_STATUS_COPY[accessStatus] ?? LEGACY_STATUS_COPY.unknown).detail}</Text>
                {["not_requested", "denied", "revoked", "cancelled"].includes(accessStatus) ? (
                  <Pressable onPress={requestAccess} disabled={busy} style={styles.askButton} accessibilityRole="button">
                    <Text style={styles.askButtonText}>{busy ? "Please wait…" : "Request access"}</Text>
                  </Pressable>
                ) : null}
                {accessStatus === "preauthorized" && canReportDeath ? (
                  <Pressable onPress={confirmDeathReport} disabled={busy || deathReportStatus === "pending" || deathReportStatus === "confirmed"} style={styles.askButton} accessibilityRole="button">
                    <Text style={styles.askButtonText}>{deathReportStatus === "pending" ? "Report pending confirmation" : deathReportStatus === "confirmed" ? "Report confirmed" : busy ? "Please wait…" : "Submit simulated death report"}</Text>
                  </Pressable>
                ) : null}
                {showDeathReportConfirm && accessStatus === "preauthorized" && canReportDeath ? <View style={styles.deathConfirm}>
                  <Text style={styles.accessCopy}>Simulated death trigger · delayed confirmation. This is not real identity verification or a legal instrument. Access stays locked until the report is confirmed.</Text>
                  <View style={styles.deathConfirmActions}>
                    <Pressable onPress={() => void reportOwnerDeath()} disabled={busy} style={[styles.deathConfirmSubmit, busy && styles.askButtonMuted]} accessibilityRole="button"><Text style={styles.askButtonText}>{busy ? "Submitting…" : "Confirm and submit"}</Text></Pressable>
                    <Pressable onPress={() => setShowDeathReportConfirm(false)} disabled={busy} style={styles.deathConfirmCancel} accessibilityRole="button"><Text style={styles.deathConfirmCancelText}>Cancel</Text></Pressable>
                  </View>
                </View> : null}
                {message ? <Text accessibilityRole="alert" style={styles.roleError}>{message}</Text> : null}
              </View>
              <View style={styles.roleInfoCard}>
                <Text style={styles.sectionTitle}>What access means</Text>
                <Text style={styles.accessCopy}>The owner’s policy decides which memories you can see and when. Approved access does not allow you to edit or delete entries.</Text>
              </View>
              <View style={styles.roleInfoCard}>
                <View style={styles.accessHeading}>
                  <MaterialCommunityIcons name="email-outline" size={22} color={COLORS.accent} />
                  <Text style={styles.accessTitle}>Letters of Wishes</Text>
                </View>
                <Text style={styles.accessCopy}>Published letters appear here only when their release date has arrived and the owner’s policy permits access.</Text>
                {lettersLoading ? <ActivityIndicator color={COLORS.accent} /> : null}
                {lettersError ? <Text accessibilityRole="alert" style={styles.roleError}>{lettersError}</Text> : null}
                {!lettersLoading && !lettersError && recipientLetters.length === 0 ? (
                  <Text style={styles.accessCopy}>No letters are currently available to you.</Text>
                ) : null}
                {recipientLetters.map((letter) => (
                  <View key={letter.itemId} style={styles.summaryCard}>
                    <Text style={styles.emptyTitle}>{letter.title}</Text>
                    <Text style={styles.citationText}>
                      {letter.releaseDate ? `Released ${letter.releaseDate}` : "Released"}
                    </Text>
                    <Text selectable style={styles.summaryText}>{letter.content}</Text>
                    <Text style={styles.readOnly}>Read-only · personal message, not a legal will</Text>
                  </View>
                ))}
                <Pressable
                  onPress={() => setLegacyRefreshCount((count) => count + 1)}
                  disabled={lettersLoading}
                  style={styles.diaryAskButton}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: lettersLoading }}
                >
                  <Text style={styles.diaryAskText}>{lettersLoading ? "Refreshing…" : "Refresh access and letters"}</Text>
                </Pressable>
              </View>
              <View style={styles.roleInfoCard}>
                <View style={styles.accessHeading}>
                  <MaterialCommunityIcons name="book-heart-outline" size={22} color={COLORS.accent} />
                  <Text style={styles.accessTitle}>Final Wishes</Text>
                </View>
                <Text style={styles.accessCopy}>Final Wishes are separate from letters scheduled for a date. They appear only after the death trigger is confirmed, your grant is released, and the owner’s policy permits access.</Text>
                {finalWishesLoading ? <ActivityIndicator color={COLORS.accent} /> : null}
                {finalWishesError ? <Text accessibilityRole="alert" style={styles.roleError}>{finalWishesError}</Text> : null}
                {!finalWishesLoading && !finalWishesError && recipientFinalWishes.length === 0 ? (
                  <Text style={styles.accessCopy}>No Final Wishes are currently available to you.</Text>
                ) : null}
                {recipientFinalWishes.map((item) => (
                  <View key={item.itemId} style={styles.summaryCard}>
                    <Text style={styles.emptyTitle}>{item.title}</Text>
                    <Text selectable style={styles.summaryText}>{item.content}</Text>
                    <Text style={styles.readOnly}>Read-only · personal message, not a legal will</Text>
                  </View>
                ))}
                <Pressable
                  onPress={() => setLegacyRefreshCount((count) => count + 1)}
                  disabled={finalWishesLoading}
                  style={styles.diaryAskButton}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: finalWishesLoading }}
                >
                  <Text style={styles.diaryAskText}>{finalWishesLoading ? "Refreshing…" : "Refresh Final Wishes"}</Text>
                </Pressable>
              </View>
            </View>
          ) : activeTab === "Write" ? (
            <View style={styles.rolePage}>
              <View style={styles.titleBlock}>
                <Text style={styles.pageTitle}>Write</Text>
                <Text style={styles.subtitle}>Entries belong to the owner’s diary.</Text>
              </View>
              <View style={styles.roleInfoCard}>
                <MaterialCommunityIcons name="lock-outline" size={26} color={COLORS.accent} />
                <Text style={styles.emptyTitle}>Writing is available to the owner only</Text>
                <Text style={styles.emptyCopy}>As an asker, you can read only memories the owner’s policy permits. You cannot create or change diary entries.</Text>
              </View>
            </View>
          ) : activeTab === "Star" ? (
            <View style={styles.rolePage}>
              <View style={styles.titleBlock}>
                <Text style={styles.pageTitle}>Mood Insight</Text>
                <Text style={styles.subtitle}>The owner’s constellation and mood calendar.</Text>
              </View>
              <View style={styles.roleInfoCard}>
                <MaterialCommunityIcons name="star-four-points" size={28} color={COLORS.accent} />
                <Text style={styles.emptyTitle}>Mood insights are private</Text>
                <Text style={styles.emptyCopy}>The mood calendar and constellation are available only in the owner’s screens. Ask Eternita about a specific memory to get an answer based on entries you are allowed to see.</Text>
                <Pressable onPress={() => setActiveTab("Ask")} style={styles.diaryAskButton} accessibilityRole="button"><Text style={styles.diaryAskText}>Ask about a memory</Text></Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.rolePage}>
              <View style={styles.titleBlock}>
                <Text style={styles.pageTitle}>Vault</Text>
                <Text style={styles.subtitle}>The owner’s append-only record.</Text>
              </View>
              <View style={styles.roleInfoCard}>
                <MaterialCommunityIcons name="shield-lock-outline" size={28} color={COLORS.accent} />
                <Text style={styles.emptyTitle}>Vault verification is owner-only</Text>
                <Text style={styles.emptyCopy}>The hash chain and tamper checks protect the owner’s records. They are not exposed in the Asker account. You can open only entries the owner’s policy permits.</Text>
              </View>
            </View>
          )}
        </ScrollView>

        <Modal transparent visible={Boolean(selectedEntry)} animationType="fade" onRequestClose={() => setSelectedEntry(undefined)}>
          <View style={styles.summaryBackdrop}>
            <View style={styles.summaryModal}>
              <View style={styles.summaryHeading}>
                <Text style={styles.summaryDate}>{selectedEntry?.date} (SHARED)</Text>
                <MaterialCommunityIcons name="lock-outline" size={20} color={COLORS.accent} />
              </View>
              <Text style={styles.summaryText}>{selectedEntry?.summary ?? getSharedEntryCopy(selectedEntry)}</Text>
              <Text style={styles.readOnly}>Read-only. Only the owner can edit or delete entries.</Text>
              <Pressable onPress={() => setSelectedEntry(undefined)} style={styles.summaryClose}><Text style={styles.summaryCloseText}>Close</Text></Pressable>
            </View>
          </View>
        </Modal>

        {isTurningPage ? <BookPageFlip progress={pageTurn} top={insets.top + 44} bottom={76 + insets.bottom} /> : null}

        <View style={[styles.bottomDock, { paddingBottom: 14 + insets.bottom }]}>
          {TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => {
                  if (tab.key === activeTab || isTurningPage) return;
                  setIsTurningPage(true);
                  pageTurn.setValue(0);
                  Animated.timing(pageTurn, { toValue: 0.5, duration: 330, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start(({ finished }) => {
                    if (!finished) return;
                    setActiveTab(tab.key);
                    Animated.timing(pageTurn, { toValue: 1, duration: 330, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start(() => setIsTurningPage(false));
                  });
                }}
                style={[styles.tabItem, isActive && styles.tabItemActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
              >
                <MaterialCommunityIcons name={({ Diary: "book-outline", Write: "pencil-outline", Bucket: "format-list-bulleted", Ask: "star-four-points", Star: "brightness-5", Legacy: "timer-sand", Vault: "link-variant" } as const)[tab.key]} size={isActive ? 23 : 21} color={isActive ? COLORS.accent : "#8C5B2B"} />
                <Text
                  style={[styles.tabLabel, isActive && styles.tabActiveColor, isActive && styles.tabActiveLabel]}
                >
                  {tab.key}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {onOpenAssistant ? <AssistantLauncher onPress={onOpenAssistant} /> : null}
      </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    minHeight: 0,
    width: "100%",
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    width: "100%",
    maxWidth: 1440,
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 96,
    gap: 14,
  },
  desktopScrollContent: {
    paddingTop: 8,
    paddingBottom: 76,
    gap: 8,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  brandGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  bookGlyph: {
    fontSize: 22,
    color: COLORS.ink,
  },
  brand: {
    fontFamily: "EternitaDisplay",
    fontSize: 26,
    color: COLORS.ink,
  },
  headerControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  roleSwitch: {
    flexDirection: "row",
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    borderRadius: 6,
    overflow: "hidden",
  },
  roleSegment: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  roleActive: {
    backgroundColor: COLORS.accent,
  },
  roleText: {
    fontSize: 10,
    fontWeight: "800",
    color: COLORS.ink,
    letterSpacing: 0.4,
  },
  roleTextActive: {
    color: COLORS.light,
  },
  iconCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: COLORS.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  compactSwitchIcon: {
    display: "none",
  },
  iconGlyph: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.ink,
  },
  titleBlock: {
    gap: 3,
    marginTop: 2,
  },
  pageTitle: {
    fontFamily: "EternitaDisplay",
    fontSize: 34,
    lineHeight: 40,
    color: COLORS.ink,
  },
  subtitle: {
    fontFamily: "Georgia",
    fontStyle: "italic",
    fontSize: 13,
    color: COLORS.ink,
  },
  accessCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  desktopAccessCard: {
    padding: 12,
    gap: 6,
  },
  accessHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  lockGlyph: {
    fontSize: 19,
    fontWeight: "700",
    color: COLORS.accent,
  },
  accessTitle: {
    flex: 1,
    fontFamily: "EternitaDisplay",
    fontSize: 18,
    color: COLORS.ink,
  },
  statusBadge: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusText: {
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
    color: COLORS.accent,
  },
  accessCopy: {
    fontFamily: "Georgia",
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.ink,
  },
  askSection: {
    gap: 8,
  },
  sectionTitle: {
    fontFamily: "EternitaDisplay",
    fontSize: 21,
    color: COLORS.ink,
  },
  questionInput: {
    minHeight: 94,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 12,
    backgroundColor: "#D49B65",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: "Georgia",
    fontSize: 14,
    color: COLORS.ink,
  },
  desktopQuestionInput: {
    minHeight: 68,
  },
  askButton: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderRadius: 999,
    backgroundColor: COLORS.accent,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  desktopAskButton: {
    minHeight: 38,
  },
  askButtonMuted: {
    opacity: 0.75,
  },
  askButtonText: {
    fontFamily: "EternitaDisplay",
    fontSize: 16,
    color: COLORS.light,
  },
  deathConfirm: { width: "100%", gap: 10, padding: 12, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: "#FFE0B6" },
  deathConfirmActions: { width: "100%", flexDirection: "row", gap: 8 },
  deathConfirmSubmit: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", paddingHorizontal: 10, borderRadius: 20, backgroundColor: COLORS.accent },
  deathConfirmCancel: { minHeight: 40, alignItems: "center", justifyContent: "center", paddingHorizontal: 14, borderWidth: 1, borderColor: COLORS.border, borderRadius: 20, backgroundColor: COLORS.card },
  deathConfirmCancelText: { color: COLORS.ink, fontFamily: "Georgia", fontSize: 13, fontWeight: "700" },
  askButtonGlyph: {
    fontSize: 14,
    color: COLORS.light,
  },
  previewNote: {
    fontFamily: "Georgia",
    fontSize: 11,
    lineHeight: 16,
    color: COLORS.muted,
    textAlign: "center",
  },
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E8A868",
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    minHeight: 130,
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 6,
  },
  desktopEmptyState: {
    minHeight: 62,
    paddingVertical: 6,
    gap: 2,
  },
  desktopEmptyGlyph: {
    fontSize: 16,
  },
  desktopEmptyTitle: {
    fontSize: 15,
  },
  desktopEmptyCopy: {
    fontSize: 11,
    lineHeight: 14,
    maxWidth: 440,
  },
  emptyGlyph: {
    fontSize: 20,
    color: COLORS.accent,
  },
  emptyTitle: {
    fontFamily: "EternitaDisplay",
    fontSize: 17,
    color: COLORS.ink,
    textAlign: "center",
  },
  emptyCopy: {
    maxWidth: 420,
    fontFamily: "Georgia",
    fontSize: 12,
    lineHeight: 17,
    color: COLORS.ink,
    textAlign: "center",
  },
  answerState: { color: COLORS.accent, fontFamily: "Georgia", fontWeight: "700", fontSize: 9, letterSpacing: 0.5 },
  citationsBlock: { width: "100%", gap: 6, marginTop: 3 },
  citationHeading: { color: COLORS.accent, fontFamily: "Georgia", fontWeight: "700", fontSize: 9, letterSpacing: 0.5 },
  citationRow: { flexDirection: "row", flexWrap: "wrap", gap: 5 },
  citationPill: { minHeight: 28, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: COLORS.card },
  citationDisabled: { opacity: 0.55 },
  citationText: { color: COLORS.ink, fontFamily: "Georgia", fontSize: 10 },
  diaryPage: { flex: 1, gap: 12, paddingBottom: 14 },
  rolePage: { flex: 1, gap: 12, paddingBottom: 14 },
  roleInfoCard: { alignItems: "flex-start", gap: 10, padding: 16, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, backgroundColor: COLORS.card },
  roleError: { color: "#9E2E20", fontFamily: "Georgia", fontSize: 12, lineHeight: 17 },
  summaryCard: { paddingHorizontal: 13, paddingVertical: 11, gap: 7, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, backgroundColor: "#FFB56A" },
  summaryHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  summaryDate: { flex: 1, color: "#B62F20", fontFamily: "Georgia", fontSize: 11, fontWeight: "700" },
  summaryTag: { color: COLORS.ink, fontFamily: "Georgia", fontSize: 8, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2 },
  summaryText: { color: COLORS.ink, fontFamily: "Georgia", fontSize: 13, lineHeight: 18 },
  readOnly: { color: COLORS.muted, fontFamily: "Georgia", fontSize: 10, lineHeight: 14 },
  diaryEmpty: { alignItems: "center", justifyContent: "center", gap: 8, minHeight: 180, padding: 18, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, backgroundColor: COLORS.card },
  diaryAskButton: { minHeight: 34, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", borderRadius: 18, backgroundColor: "#D9903F" },
  diaryAskText: { color: COLORS.ink, fontFamily: "Georgia", fontSize: 11, fontWeight: "700" },
  summaryBackdrop: { flex: 1, justifyContent: "flex-end", alignItems: "center", backgroundColor: "rgba(30,15,5,0.78)", padding: 10 },
  summaryModal: { width: "100%", maxWidth: 560, padding: 15, gap: 10, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, backgroundColor: COLORS.background },
  summaryClose: { minHeight: 39, alignItems: "center", justifyContent: "center", borderWidth: 1.5, borderColor: COLORS.ink, borderRadius: 20, backgroundColor: "#DF9547" },
  summaryCloseText: { color: COLORS.light, fontFamily: "EternitaDisplayBold", fontSize: 14 },
  bottomDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    backgroundColor: COLORS.dock,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1.5,
    borderColor: COLORS.border,
    paddingTop: 8,
    paddingBottom: 14,
    paddingHorizontal: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    minWidth: 0,
    minHeight: 48,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: 18,
  },
  tabItemActive: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.border,
    minHeight: 50,
  },
  tabGlyph: {
    fontSize: 18,
    color: COLORS.ink,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.ink,
  },
  tabActiveColor: {
    color: COLORS.accent,
  },
  tabActiveLabel: {
    fontSize: 12,
  },
});
