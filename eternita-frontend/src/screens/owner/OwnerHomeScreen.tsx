import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { File as ExpoFile } from "expo-file-system";
import {
  Pressable,
  Animated,
  Easing,
  Modal,
  Platform,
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
import { getActivePolicy } from "../../features/api-auxiliary";
import {
  createEntry,
  editEntry,
  hideEntry,
  listEntries,
  listEntryVersions,
  publishEntry,
  setEntryFavorite,
  type BackendTimestamp,
  type CreateEntryInput,
  type DiaryEntry,
  type EntryVersion,
  type EditEntryInput,
  type WritingMode,
} from "../../features/diary/api";
import { transcribeDiaryAudio } from "../../features/speech/api";
import { OwnerAuxiliaryScreen } from "./OwnerAuxiliaryScreens";

type CategoryFilter =
  | "All"
  | "Personal"
  | "Health"
  | "Family"
  | "Travel"
  | "Favorite";
type EntrySource = "VOICE" | "TEXT";
type BottomTab = "Diary" | "Write" | "Bucket" | "Ask" | "Star" | "Legacy" | "Vault";
type JournalCategory = Exclude<CategoryFilter, "All" | "Favorite">;
type Feeling = "Soft care" | "Happiness" | "Pride" | "Peace";
type WritingModeOption = "Verbatim" | "Light Fix" | "Review";

export type DiaryEntryItem = {
  id: string;
  title?: string;
  date: string;
  time?: string;
  category: string;
  source: EntrySource;
  excerpt: string;
  aiTone: "sparkle" | "moon";
  tags?: string[];
  people?: string[];
  starred?: boolean;
  isDraft?: boolean;
  mood?: number;
  sequence?: number;
  previousHash?: string;
  entryHash?: string;
  createdAt?: BackendTimestamp;
  publishedAt?: BackendTimestamp;
  writingMode?: WritingMode;
  originalText?: string;
  processedText?: string;
  suggestedText?: string;
};

type Props = {
  onSignOut: () => void;
  onNavigateToAsker: () => void;
  idToken?: string;
  ownerUid?: string;
  entries?: DiaryEntryItem[];
  onOpenEntry?: (entry: DiaryEntryItem) => void;
  onSelectTab?: (tab: BottomTab) => void;
  previewMode?: boolean;
  onOpenRegister?: () => void;
  onOpenAssistant?: () => void;
  onOpenProfile?: () => void;
};

const CATEGORIES: CategoryFilter[] = [
  "All",
  "Personal",
  "Health",
  "Family",
  "Travel",
  "Favorite",
];
const JOURNALS: JournalCategory[] = [
  "Personal",
  "Health",
  "Family",
  "Travel",
];
const FEELINGS: { label: Feeling; glyph: string; mood: number }[] = [
  { label: "Soft care", glyph: "✦", mood: 1 },
  { label: "Happiness", glyph: "☼", mood: 4 },
  { label: "Pride", glyph: "❂", mood: 5 },
  { label: "Peace", glyph: "☾", mood: 3 },
];
const WRITING_MODES: {
  label: WritingModeOption;
  value: WritingMode;
  description: string;
}[] = [
  {
    label: "Light Fix",
    value: "lightfix",
    description: "Applies light corrections while keeping your original.",
  },
  {
    label: "Verbatim",
    value: "verbatim",
    description: "Saved exactly as you wrote or said it.",
  },
  {
    label: "Review",
    value: "review",
    description: "Keeps your original and shows a suggested revision.",
  },
];

const BOTTOM_TABS: { key: BottomTab; label: string; glyph: string }[] = [
  { key: "Diary", label: "Diary", glyph: "▭" },
  { key: "Write", label: "Write", glyph: "✎" },
  { key: "Bucket", label: "Bucket", glyph: "☑" },
  { key: "Ask", label: "Ask", glyph: "✦" },
  { key: "Star", label: "Star", glyph: "✺" },
  { key: "Legacy", label: "Legacy", glyph: "⌛" },
  { key: "Vault", label: "Vault", glyph: "⛓" },
];

export function OwnerHomeScreen({
  onSignOut,
  onNavigateToAsker,
  idToken,
  ownerUid,
  entries: externalEntries,
  onOpenEntry,
  onSelectTab,
  previewMode = false,
  onOpenRegister,
  onOpenAssistant,
  onOpenProfile,
}: Props) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = width >= 900;
  const isCompact = width < 560;

  const [entries, setEntries] = useState<DiaryEntryItem[]>(externalEntries ?? []);
  const [selectedCategory, setSelectedCategory] =
    useState<CategoryFilter>("All");
  const [activeTab, setActiveTab] = useState<BottomTab>("Diary");
  const [refreshKey, setRefreshKey] = useState(0);
  const [pageTurn] = useState(() => new Animated.Value(1));
  const [isTurningPage, setIsTurningPage] = useState(false);
  const [flippingPageContent, setFlippingPageContent] = useState<React.ReactNode>();
  const [selectedJournal, setSelectedJournal] =
    useState<JournalCategory>("Personal");
  const [selectedFeeling, setSelectedFeeling] =
    useState<Feeling>("Soft care");
  const [selectedMode, setSelectedMode] =
    useState<WritingModeOption>("Verbatim");
  const writingModeTouched = useRef(false);
  const previousWritingMode = useRef<WritingModeOption>("Verbatim");
  const [hasTouchedWritingMode, setHasTouchedWritingMode] = useState(false);
  const [policyModeLoad, setPolicyModeLoad] = useState<{ token: string; error: string }>();
  const [entryDate, setEntryDate] = useState(() => getLocalDate());
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [datePickerMonth, setDatePickerMonth] = useState(() => getLocalDate().slice(0, 7));
  const [entryText, setEntryText] = useState("");
  const [writingChoice, setWritingChoice] = useState<"applied" | "kept">();
  const [entryTitle, setEntryTitle] = useState("");
  const [entryTags, setEntryTags] = useState("");
  const [entryPeople, setEntryPeople] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const [isHideConfirmOpen, setIsHideConfirmOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [loadedToken, setLoadedToken] = useState<string>();
  const [selectedEntry, setSelectedEntry] = useState<DiaryEntryItem>();
  const [entryVersions, setEntryVersions] = useState<EntryVersion[]>([]);
  const [versionEntryId, setVersionEntryId] = useState<string>();
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionsError, setVersionsError] = useState("");
  const [editingEntryId, setEditingEntryId] = useState<string>();
  const [editingMood, setEditingMood] = useState<number>();
  const [isUpdatingEntry, setIsUpdatingEntry] = useState(false);
  const nativeAudioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const nativeRecordingActiveRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioTooLargeRef = useRef(false);
  const requestToken = idToken;
  const [datePickerYear, datePickerMonthNumber] = datePickerMonth.split("-").map(Number);
  const datePickerDayCount = new Date(datePickerYear, datePickerMonthNumber, 0).getDate();
  const datePickerStartOffset = new Date(datePickerYear, datePickerMonthNumber - 1, 1).getDay();
  const datePickerCells = [
    ...Array.from({ length: datePickerStartOffset }, () => null),
    ...Array.from({ length: datePickerDayCount }, (_, index) => index + 1),
  ];

  const openDatePicker = () => {
    setDatePickerMonth(isValidEntryDate(entryDate) ? entryDate.slice(0, 7) : getLocalDate().slice(0, 7));
    setIsDatePickerOpen(true);
  };

  const changeDatePickerMonth = (amount: number) => {
    const next = new Date(datePickerYear, datePickerMonthNumber - 1 + amount, 1);
    setDatePickerMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`);
  };

  const selectEntryDate = (day: number) => {
    setEntryDate(`${datePickerMonth}-${String(day).padStart(2, "0")}`);
    setIsDatePickerOpen(false);
  };

  useEffect(() => {
    if (!selectedEntry || !requestToken || previewMode || externalEntries) {
      return;
    }
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return undefined;
      setVersionsLoading(true);
      setVersionsError("");
      return listEntryVersions(requestToken, selectedEntry.id);
    }).then((versions) => {
      if (active && versions) {
        setEntryVersions([...versions].sort((a, b) => b.version - a.version));
        setVersionEntryId(selectedEntry.id);
      }
    }).catch((error: unknown) => {
      if (active) setVersionsError(error instanceof Error ? error.message : "Could not load entry versions.");
    }).finally(() => {
      if (active) setVersionsLoading(false);
    });
    return () => { active = false; };
  }, [externalEntries, previewMode, refreshKey, requestToken, selectedEntry]);
  const isLoading = Boolean(
    requestToken && !externalEntries && loadedToken !== requestToken
  );
  const isPolicyDefaultLoading = Boolean(
    requestToken && !previewMode && policyModeLoad?.token !== requestToken
  );
  const policyModeError = requestToken && policyModeLoad?.token === requestToken
    ? policyModeLoad.error
    : "";
  const mustChooseWritingMode =
    !editingEntryId &&
    !hasTouchedWritingMode &&
    (isPolicyDefaultLoading || Boolean(policyModeError));

  const activeData = previewMode ? entries : externalEntries ?? entries;

  const filteredEntries = useMemo(() => {
    const filtered =
      selectedCategory === "All"
        ? activeData
        : selectedCategory === "Favorite"
          ? activeData.filter((item) => item.starred)
          : activeData.filter((item) => item.category === selectedCategory);
    return [...filtered]
      .sort((a, b) =>
      `${b.date} ${b.time ?? ""}`.localeCompare(`${a.date} ${a.time ?? ""}`)
      );
  }, [activeData, selectedCategory]);

  useEffect(() => {
    if (!requestToken || externalEntries) return;

    let isCurrent = true;

    listEntries(requestToken)
      .then((savedEntries) => {
        if (isCurrent) {
          setEntries(savedEntries.map(mapBackendEntry));
          setErrorMessage("");
        }
      })
      .catch((error: unknown) => {
        if (isCurrent) setErrorMessage(getEntryErrorMessage(error, "load"));
      })
      .finally(() => {
        if (isCurrent) setLoadedToken(requestToken);
      });

    return () => {
      isCurrent = false;
    };
  }, [externalEntries, refreshKey, requestToken]);

  useEffect(() => {
    if (!requestToken) return;
    let current = true;
    void getActivePolicy(requestToken).then((policy) => {
      const mode = parseWritingMode(policy?.compiledPolicy?.defaultMode ?? "verbatim");
      if (!mode) throw new Error("The active policy has an unsupported writing mode.");
      if (!current) return;
      if (!writingModeTouched.current) {
        const selected = WRITING_MODES.find((item) => item.value === mode);
        if (!selected) throw new Error("The active policy has an unsupported writing mode.");
        setSelectedMode(selected.label);
      }
      setPolicyModeLoad({ token: requestToken, error: "" });
    }).catch(() => {
      if (!current) return;
      setPolicyModeLoad({
        token: requestToken,
        error: "Could not load the policy default. Choose a writing mode to continue.",
      });
    });
    return () => { current = false; };
  }, [refreshKey, requestToken]);

  const applyWritingSuggestion = () => {
    const mode = WRITING_MODES.find((item) => item.label === selectedMode);
    const trimmedText = entryText.trim();
    if (!mode || mode.value === "verbatim" || !trimmedText) return;
    setEntryText(getWritingPreview(trimmedText, mode.value));
    setWritingChoice("applied");
    writingModeTouched.current = true;
    setHasTouchedWritingMode(true);
  };

  const keepOriginalWriting = () => {
    setWritingChoice("kept");
    writingModeTouched.current = true;
    setHasTouchedWritingMode(true);
  };

  const handleSaveEntry = async () => {
    if (mustChooseWritingMode) {
      setErrorMessage("Wait for the policy default to load, or select a writing mode manually.");
      return;
    }
    const trimmedText = entryText.trim();
    if (!trimmedText) {
      setErrorMessage("Write something in your entry before saving.");
      return;
    }
    if (!isValidEntryDate(entryDate)) {
      setErrorMessage("Enter a valid date in YYYY-MM-DD format.");
      return;
    }
    if (externalEntries && !previewMode) {
      setErrorMessage("Entries cannot be saved from this read-only preview.");
      return;
    }
    if (!requestToken && !previewMode) {
      setErrorMessage("Sign in to your owner account before saving entries.");
      return;
    }

    const feeling = FEELINGS.find((item) => item.label === selectedFeeling);
    const mode = WRITING_MODES.find((item) => item.label === selectedMode);
    if (!feeling || !mode) {
      setErrorMessage("Choose a feeling and writing mode before saving.");
      return;
    }
    const effectiveWritingMode: WritingMode = writingChoice ? "verbatim" : mode.value;
    const input: CreateEntryInput = {
      title: entryTitle.trim() || trimmedText.split(/\r?\n/, 1)[0].slice(0, 200) || "Diary entry",
      originalText: trimmedText,
      journal: selectedJournal,
      entryDate,
      entryTime: getLocalTime(),
      mood: feeling.mood,
      ...(writingModeTouched.current ? { writingMode: effectiveWritingMode } : {}),
      tags: normalizeEntryTags(entryTags),
      people: normalizeEntryPeople(entryPeople),
      isDraft: true,
    };

    setIsSaving(true);
    setErrorMessage("");
    setStatusMessage("");

    if (editingEntryId) {
      const currentDraft = entries.find((entry) => entry.id === editingEntryId);
      if (!currentDraft) {
        setErrorMessage("This draft is no longer in the diary. Refresh and try again.");
        setIsSaving(false);
        return;
      }

      const mood = editingMood ?? feeling.mood;
      const editInput: EditEntryInput = {
        title: input.title,
        originalText: input.originalText,
        journal: input.journal,
        entryDate: input.entryDate,
        mood,
        tags: input.tags,
        people: input.people,
        writingMode: effectiveWritingMode,
      };

      try {
        const result = await editEntry(requestToken!, editingEntryId, editInput);
        const updatedEntry: DiaryEntryItem = {
          ...currentDraft,
          date: entryDate,
          category: selectedJournal,
          excerpt: trimmedText,
          originalText: trimmedText,
          processedText: result.finalText,
          suggestedText: result.suggestedText,
          writingMode: effectiveWritingMode,
          tags: input.tags,
          people: input.people,
          mood,
          aiTone: mood <= 2 ? "moon" : "sparkle",
        };
        setEntries((currentEntries) =>
          currentEntries.map((entry) =>
            entry.id === editingEntryId ? updatedEntry : entry,
          ),
        );
        setSelectedEntry(updatedEntry);
        setEditingEntryId(undefined);
        setEditingMood(undefined);
        setSelectedMode(previousWritingMode.current);
        setEntryTitle("");
        setEntryText("");
        setWritingChoice(undefined);
        setEntryTags("");
        setEntryPeople("");
        setEntryDate(getLocalDate());
        setSelectedCategory("All");
        setActiveTab("Diary");
        setStatusMessage("Draft updated. Its previous version has been kept.");
      } catch (error) {
        setErrorMessage(getEntryErrorMessage(error, "edit"));
      } finally {
        setIsSaving(false);
      }
      return;
    }

    if (previewMode) {
      const previewText = getWritingPreview(trimmedText, effectiveWritingMode);
      const localEntry: DiaryEntryItem = {
        id: `preview-${Date.now()}`,
        title: input.title,
        date: entryDate,
        time: getLocalTime(),
        category: selectedJournal,
        source: "TEXT",
        excerpt: trimmedText,
        originalText: trimmedText,
        processedText: effectiveWritingMode === "review" ? trimmedText : previewText,
        suggestedText: effectiveWritingMode === "review" ? previewText : undefined,
        writingMode: effectiveWritingMode,
        aiTone: selectedFeeling === "Peace" ? "moon" : "sparkle",
        tags: normalizeEntryTags(entryTags),
        people: normalizeEntryPeople(entryPeople),
        isDraft: true,
        mood: FEELINGS.find((feeling) => feeling.label === selectedFeeling)?.mood,
      };
      setEntries((currentEntries) => [...currentEntries, localEntry]);
      setEntryTitle("");
      setEntryText("");
      setWritingChoice(undefined);
      setEntryTags("");
      setEntryPeople("");
      setEntryDate(getLocalDate());
      setSelectedCategory("All");
      setActiveTab("Diary");
      setStatusMessage("Saved in this local preview only.");
      setSelectedEntry(localEntry);
      setIsSaving(false);
      return;
    }

    try {
      const savedEntry = mapBackendEntry(await createEntry(requestToken!, input));

      setEntries((currentEntries) => [...currentEntries, savedEntry]);
      setEntryTitle("");
      setEntryText("");
      setWritingChoice(undefined);
      setEntryTags("");
      setEntryPeople("");
      setEntryDate(getLocalDate());
      setSelectedCategory("All");
      setActiveTab("Diary");
      setStatusMessage("Entry saved.");
      setSelectedEntry(savedEntry);
    } catch (error) {
      setErrorMessage(getEntryErrorMessage(error, "save"));
    } finally {
      setIsSaving(false);
    }
  };

  const openEntry = (entry: DiaryEntryItem) => {
    setSelectedEntry(entry);
    onOpenEntry?.(entry);
  };

  const handleBeginDraftEdit = () => {
    if (
      !requestToken ||
      !selectedEntry?.isDraft ||
      previewMode ||
      externalEntries
    ) return;

    setEditingEntryId(selectedEntry.id);
    previousWritingMode.current = selectedMode;
    setEditingMood(selectedEntry.mood);
    setEntryTitle(selectedEntry.title ?? "");
    setEntryText(selectedEntry.originalText ?? selectedEntry.excerpt);
    setWritingChoice(undefined);
    setEntryTags(selectedEntry.tags?.join(", ") ?? "");
    setEntryPeople(selectedEntry.people?.join(", ") ?? "");
    setEntryDate(selectedEntry.date);
    const journal = JOURNALS.find((item) => item === selectedEntry.category);
    if (journal) setSelectedJournal(journal);
    const feeling = FEELINGS.find((item) => item.mood === selectedEntry.mood);
    if (feeling) setSelectedFeeling(feeling.label);
    const mode = WRITING_MODES.find(
      (item) => item.value === selectedEntry.writingMode,
    );
    if (mode) setSelectedMode(mode.label);
    setErrorMessage("");
    setStatusMessage("");
    setSelectedEntry(undefined);
    setActiveTab("Write");
  };

  const handleCancelDraftEdit = () => {
    setEditingEntryId(undefined);
    setEditingMood(undefined);
    setSelectedMode(previousWritingMode.current);
    setEntryTitle("");
    setEntryText("");
    setWritingChoice(undefined);
    setEntryTags("");
    setEntryPeople("");
    setEntryDate(getLocalDate());
    setErrorMessage("");
    setStatusMessage("Draft editing canceled; the saved draft is unchanged.");
    setActiveTab("Diary");
  };

  const handlePublishEntry = async () => {
    if (previewMode && selectedEntry) {
      const published = { ...selectedEntry, isDraft: false };
      setEntries((current) => current.map((entry) => entry.id === published.id ? published : entry));
      setSelectedEntry(published);
      setStatusMessage("Published in this local preview only.");
      return;
    }
    if (!requestToken || !selectedEntry || externalEntries || !selectedEntry.isDraft) return;
    setIsUpdatingEntry(true);
    setErrorMessage("");
    try {
      await publishEntry(requestToken, selectedEntry.id);
      const published = { ...selectedEntry, isDraft: false };
      setEntries((current) => current.map((entry) => entry.id === published.id ? published : entry));
      setSelectedEntry(published);
      setStatusMessage("Entry published to the append-only store.");
    } catch (error) {
      setErrorMessage(getEntryErrorMessage(error, "publish"));
    } finally {
      setIsUpdatingEntry(false);
    }
  };

  const handleFavoriteEntry = async () => {
    if (!requestToken || !selectedEntry || previewMode || externalEntries) return;
    setIsUpdatingEntry(true);
    setErrorMessage("");
    try {
      const result = await setEntryFavorite(requestToken, selectedEntry.id, !selectedEntry.starred);
      const updated = { ...selectedEntry, starred: result.isFavorite };
      setEntries((current) => current.map((entry) => entry.id === updated.id ? updated : entry));
      setSelectedEntry(updated);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "We could not update your favorite. Please try again.");
    } finally {
      setIsUpdatingEntry(false);
    }
  };

  const transcribeRecordedAudio = async (audio: Blob, fileName: string) => {
    if (audio.size > 10 * 1024 * 1024) {
      setErrorMessage("Recording is too large. Keep it under 10 MB and try again.");
      return;
    }
    if (!audio.size) {
      setErrorMessage("No audio was recorded. Try recording again.");
      return;
    }
    if (!requestToken) {
      setErrorMessage("Sign in to your owner account to transcribe a diary entry.");
      return;
    }

    setIsTranscribingAudio(true);
    try {
      const result = await transcribeDiaryAudio(requestToken, audio, fileName);
      setWritingChoice(undefined);
      setEntryText((current) =>
        [current.trim(), result.transcript].filter(Boolean).join("\n"),
      );
      setStatusMessage(`Transcript added (${result.language}). Review it before saving.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not transcribe the recording.");
    } finally {
      setIsTranscribingAudio(false);
    }
  };

  const handleNativeRecording = async () => {
    if (isRecordingAudio) {
      try {
        await nativeAudioRecorder.stop();
        nativeRecordingActiveRef.current = false;
        setIsRecordingAudio(false);
        const uri = nativeAudioRecorder.uri;
        if (!uri) {
          setErrorMessage("No audio was recorded. Try recording again.");
          return;
        }
        const audioFile = new ExpoFile(uri);
        const fileName = audioFile.name || "diary-entry.m4a";
        await transcribeRecordedAudio(audioFile, fileName);
      } catch (error) {
        setErrorMessage(error instanceof Error
          ? `Could not finish recording: ${error.message}`
          : "Could not finish recording. Please try again.");
      } finally {
        try {
          await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        } catch (error) {
          console.error("Could not reset the audio session after recording.", error);
        }
      }
      return;
    }

    if (!requestToken || previewMode || externalEntries) {
      setErrorMessage("Sign in to your owner account to transcribe a diary entry.");
      return;
    }

    setErrorMessage("");
    setStatusMessage("");
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setErrorMessage("Allow microphone access in your device settings to record a diary entry.");
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await nativeAudioRecorder.prepareToRecordAsync();
      nativeAudioRecorder.record();
      nativeRecordingActiveRef.current = true;
      setIsRecordingAudio(true);
    } catch (error) {
      nativeRecordingActiveRef.current = false;
      setIsRecordingAudio(false);
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      } catch (modeError) {
        console.error("Could not reset the audio session after a recording error.", modeError);
      }
      setErrorMessage(error instanceof Error
        ? `Could not start recording: ${error.message}`
        : "Could not start recording. Allow microphone access and try again.");
    }
  };

  const handleToggleRecording = async () => {
    if (Platform.OS !== "web") {
      await handleNativeRecording();
      return;
    }
    if (isRecordingAudio) {
      recorderRef.current?.stop();
      return;
    }
    if (!requestToken || previewMode || externalEntries) {
      setErrorMessage("Sign in to your owner account to transcribe a diary entry.");
      return;
    }
    if (typeof MediaRecorder === "undefined" ||
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage("Audio recording is not supported in this browser.");
      return;
    }

    setErrorMessage("");
    setStatusMessage("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      audioTooLargeRef.current = false;
      const supportedTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg",
      ];
      const mimeType = supportedTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        audioChunksRef.current.push(event.data);
        const totalBytes = audioChunksRef.current.reduce((total, chunk) => total + chunk.size, 0);
        if (totalBytes > 10 * 1024 * 1024) {
          audioTooLargeRef.current = true;
          if (recorder.state === "recording") recorder.stop();
        }
      };
      recorder.onstop = async () => {
        mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        recorderRef.current = null;
        setIsRecordingAudio(false);

        if (audioTooLargeRef.current) {
          setErrorMessage("Recording is too large. Keep it under 10 MB and try again.");
          return;
        }
        const audio = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || audioChunksRef.current[0]?.type || "audio/webm",
        });
        const fileName = audio.type.includes("mp4")
          ? "diary-entry.m4a"
          : audio.type.includes("ogg")
            ? "diary-entry.ogg"
            : "diary-entry.webm";
        await transcribeRecordedAudio(audio, fileName);
      };
      recorder.onerror = () => {
        setErrorMessage("Recording failed. Check microphone access and try again.");
      };
      recorder.start(500);
      setIsRecordingAudio(true);
    } catch (error) {
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
      setErrorMessage(error instanceof Error
        ? `Could not start recording: ${error.message}`
        : "Could not start recording. Allow microphone access and try again.");
    }
  };

  const handleHideEntry = async () => {
    if (!requestToken || !selectedEntry) return;
    setIsUpdatingEntry(true);
    setErrorMessage("");
    let hideRequestSucceeded = false;
    try {
      await hideEntry(requestToken, selectedEntry.id);
      hideRequestSucceeded = true;
      const visibleEntries = (await listEntries(requestToken)).map(mapBackendEntry);
      if (visibleEntries.some((entry) => entry.id === selectedEntry.id)) {
        setErrorMessage(
          "The server accepted the hide request but still lists this entry. Check that the app and backend use the same Firebase project and API URL.",
        );
        return;
      }
      setEntries(visibleEntries);
      setSelectedEntry(undefined);
      setIsHideConfirmOpen(false);
      setStatusMessage("Entry hidden. Its original record remains in the verified chain.");
    } catch (error) {
      setErrorMessage(hideRequestSucceeded
        ? "The hide request succeeded, but the diary could not verify the updated list. Refresh and check that the app and backend use the same API URL."
        : error instanceof Error ? error.message : "Could not hide this entry.");
    } finally {
      setIsUpdatingEntry(false);
    }
  };

  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (nativeRecordingActiveRef.current) {
      nativeRecordingActiveRef.current = false;
      void nativeAudioRecorder.stop()
        .then(() => setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }))
        .catch((error) => console.error("Could not stop the native recorder during screen cleanup.", error));
    }
  }, [nativeAudioRecorder]);

  function renderTabContent(tab: BottomTab) {
    return (
tab === "Write" ? (
            <View
              style={[
                styles.writeForm,
                isDesktop && styles.desktopWriteForm,
              ]}
            >
              <View style={styles.titleBlock}>
                <Text
                  style={[
                    styles.pageTitle,
                    isDesktop && styles.desktopPageTitle,
                  ]}
                >
                  {editingEntryId ? "Edit Draft" : "New Entry"}
                </Text>
                <Text
                  style={[
                    styles.dateSubtitle,
                    isDesktop && styles.desktopDateSubtitle,
                  ]}
                >
                  {editingEntryId
                    ? "Saving updates this draft and keeps its previous version."
                    : "Your original is always preserved in your diary."}
                </Text>
              </View>

              <View style={styles.formSection}>
                <Text
                  style={[
                    styles.formLabel,
                    isDesktop && styles.desktopFormLabel,
                  ]}
                >
                  WRITING MODE
                </Text>
                <View style={styles.modeSelector}>
                  {WRITING_MODES.map((mode) => {
                    const selected = selectedMode === mode.label;
                    return (
                      <Pressable
                        key={mode.label}
                        onPress={() => {
                          writingModeTouched.current = true;
                          setHasTouchedWritingMode(true);
                          setSelectedMode(mode.label);
                          setWritingChoice(undefined);
                          setErrorMessage("");
                        }}
                        style={[
                          styles.modeOption,
                          selected && styles.modeSelected,
                        ]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <Text
                          style={[
                            styles.modeText,
                            selected && styles.modeTextSelected,
                          ]}
                        >
                          {mode.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {policyModeError && !hasTouchedWritingMode ? (
                  <Text accessibilityRole="alert" style={styles.errorMessage}>
                    {policyModeError}
                  </Text>
                ) : (
                  <Text
                    style={[
                      styles.modeDescription,
                      isDesktop && styles.desktopModeDescription,
                    ]}
                  >
                    {isPolicyDefaultLoading && !hasTouchedWritingMode
                      ? "Loading your policy default…"
                      : WRITING_MODES.find((mode) => mode.label === selectedMode)?.description}
                  </Text>
                )}
              </View>

              <View style={styles.formSection}>
                <Text style={[styles.formLabel, isDesktop && styles.desktopFormLabel]}>
                  TITLE
                </Text>
                <TextInput
                  value={entryTitle}
                  onChangeText={setEntryTitle}
                  placeholder="Entry title"
                  placeholderTextColor={COLORS.inkMuted}
                  maxLength={200}
                  accessibilityLabel="Entry title"
                  style={styles.dateInput}
                  autoCapitalize="words"
                />
              </View>

              <View style={styles.formSection}>
                <Text style={[styles.formLabel, isDesktop && styles.desktopFormLabel]}>
                  DATE
                </Text>
                <Pressable
                  onPress={openDatePicker}
                  style={[styles.dateInput, styles.datePickerField]}
                  accessibilityRole="button"
                  accessibilityLabel={`Choose entry date, currently ${entryDate}`}
                >
                  <Text style={styles.datePickerValue}>{entryDate}</Text>
                  <MaterialCommunityIcons name="calendar-month-outline" size={20} color={COLORS.inkBrown} />
                </Pressable>
              </View>

              <View style={styles.formSection}>
                <Text style={[styles.formLabel, isDesktop && styles.desktopFormLabel]}>
                  JOURNAL
                </Text>
                <View style={styles.optionRow}>
                  {JOURNALS.map((journal) => {
                    const selected = selectedJournal === journal;
                    return (
                      <Pressable
                        key={journal}
                        onPress={() => setSelectedJournal(journal)}
                        style={[
                          styles.chip,
                          styles.formChip,
                          selected && styles.chipSelected,
                        ]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            selected && styles.chipTextSelected,
                          ]}
                        >
                          {journal}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.formSection}>
                <Text style={[styles.formLabel, isDesktop && styles.desktopFormLabel]}>
                  TAGS
                </Text>
                <TextInput
                  value={entryTags}
                  onChangeText={setEntryTags}
                  placeholder="Add tags, separated by commas"
                  placeholderTextColor={COLORS.inkMuted}
                  maxLength={300}
                  accessibilityLabel="Entry tags"
                  style={styles.dateInput}
                  autoCapitalize="none"
                />
              </View>

              <View style={styles.formSection}>
                <Text
                  style={[
                    styles.formLabel,
                    isDesktop && styles.desktopFormLabel,
                  ]}
                >
                  FEELINGS
                </Text>
                <View style={styles.optionRow}>
                  {FEELINGS.map((feeling) => {
                    const selected = editingEntryId
                      ? editingMood === feeling.mood
                      : selectedFeeling === feeling.label;
                    return (
                      <Pressable
                        key={feeling.label}
                        onPress={() => {
                          setSelectedFeeling(feeling.label);
                          if (editingEntryId) setEditingMood(feeling.mood);
                        }}
                        style={[
                          styles.chip,
                          styles.formChip,
                          selected && styles.chipSelected,
                        ]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            selected && styles.chipTextSelected,
                          ]}
                        >
                          {feeling.glyph} {feeling.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.formSection}>
                <Text style={[styles.formLabel, isDesktop && styles.desktopFormLabel]}>
                  PEOPLE
                </Text>
                <TextInput
                  value={entryPeople}
                  onChangeText={setEntryPeople}
                  placeholder="Add person handles, separated by commas"
                  placeholderTextColor={COLORS.inkMuted}
                  maxLength={300}
                  accessibilityLabel="People mentioned in this entry"
                  style={styles.dateInput}
                  autoCapitalize="none"
                />
              </View>

              <TextInput
                value={entryText}
                onChangeText={(value) => {
                  setEntryText(value);
                  setWritingChoice(undefined);
                }}
                placeholder="Write your entry..."
                placeholderTextColor={COLORS.inkMuted}
                multiline
                textAlignVertical="top"
                maxLength={20000}
                accessibilityLabel="Diary entry"
                style={[
                  styles.entryInput,
                  isDesktop && styles.desktopEntryInput,
                ]}
              />
              {selectedMode === "Light Fix" && entryText.trim() && !writingChoice ? (
                <Pressable
                  onPress={applyWritingSuggestion}
                  style={styles.polishButton}
                  accessibilityRole="button"
                >
                  <MaterialCommunityIcons name="auto-fix" size={16} color={COLORS.inkBrown} />
                  <Text style={styles.recordButtonText}>Polish gently</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={handleToggleRecording}
                disabled={isTranscribingAudio || isSaving}
                style={[styles.recordButton, isRecordingAudio && styles.recordButtonActive]}
                accessibilityRole="button"
                accessibilityLabel={isRecordingAudio ? "Stop recording" : "Record diary entry"}
              >
                <MaterialCommunityIcons
                  name={isRecordingAudio ? "stop-circle-outline" : "microphone-outline"}
                  size={20}
                  color={COLORS.inkBrown}
                />
                <Text style={styles.recordButtonText}>
                  {isRecordingAudio ? "Stop recording" : isTranscribingAudio ? "Transcribing..." : "Record entry"}
                </Text>
              </Pressable>
              <Text style={styles.voiceHelp}>
                Your recording is transcribed and inserted as the original text. Review it before saving.
              </Text>
              {Boolean(entryText.trim()) && (
                (selectedMode === "Review" && writingChoice !== "applied")
                || selectedMode === "Verbatim"
              ) ? (() => {
                const mode = WRITING_MODES.find((item) => item.label === selectedMode)?.value ?? "verbatim";
                const original = entryText.trim();
                const preview = getWritingPreview(original, mode);
                return <View style={styles.writingPreview}>
                  <Text style={styles.previewHeading}>WRITING PREVIEW · {selectedMode.toUpperCase()}</Text>
                  <View style={styles.previewTextCard}>
                    <Text style={styles.previewLabel}>ORIGINAL</Text>
                    <Text style={styles.previewText}>{original}</Text>
                  </View>
                  {!(mode === "review" && writingChoice === "kept") ? <View style={styles.previewTextCard}>
                    <Text style={styles.previewLabel}>{mode === "review" ? "SUGGESTION" : "PROCESSED TEXT"}</Text>
                    <Text style={styles.previewText}>{preview}</Text>
                  </View> : null}
                  {mode === "review" && !writingChoice ? <View style={styles.reviewActions}>
                    <Pressable onPress={applyWritingSuggestion} style={styles.acceptSuggestionButton} accessibilityRole="button">
                      <Text style={styles.acceptSuggestionText}>Accept suggestions</Text>
                    </Pressable>
                    <Pressable onPress={keepOriginalWriting} style={styles.keepOriginalButton} accessibilityRole="button">
                      <Text style={styles.keepOriginalText}>Keep mine</Text>
                    </Pressable>
                  </View> : null}
                  {mode === "review" && writingChoice === "kept" ? null : preview !== original ? <View style={styles.diffBlock}><Text style={styles.diffRemoved}>− {original.replace(/\s+/g, " ")}</Text><Text style={styles.diffAdded}>+ {preview.replace(/\s+/g, " ")}</Text></View> : <Text style={styles.diffUnchanged}>No changes in this mode.</Text>}
                </View>;
              })() : null}

              <Pressable
                onPress={handleSaveEntry}
                disabled={isSaving || mustChooseWritingMode}
                style={({ pressed }) => [
                  styles.saveButton,
                  isDesktop && styles.desktopSaveButton,
                  pressed && !isSaving && styles.saveButtonPressed,
                  (isSaving || mustChooseWritingMode) && styles.saveButtonDisabled,
                ]}
                accessibilityRole="button"
                accessibilityState={{ disabled: isSaving || mustChooseWritingMode, busy: isSaving }}
              >
                <Text style={styles.saveButtonText}>
                  {isSaving ? "Saving..." : editingEntryId ? "Update Draft" : "Save Entry"}
                </Text>
              </Pressable>
              {editingEntryId ? (
                <Pressable
                  onPress={handleCancelDraftEdit}
                  disabled={isSaving}
                  style={styles.cancelEditButton}
                  accessibilityRole="button"
                >
                  <Text style={styles.cancelEditText}>Cancel Edit</Text>
                </Pressable>
              ) : null}

              {errorMessage ? (
                <Text accessibilityRole="alert" style={styles.errorMessage}>
                  {errorMessage}
                </Text>
              ) : null}
              {statusMessage ? (
                <Text accessibilityRole="summary" style={styles.statusMessage}>
                  {statusMessage}
                </Text>
              ) : null}

              <Text
                style={[
                  styles.integrityNote,
                  isDesktop && styles.desktopIntegrityNote,
                ]}
              >
                The original is always kept. Saved entries are appended to the
                hash chain.
              </Text>
              <Text
                style={[
                  styles.legalNote,
                  isDesktop && styles.desktopLegalNote,
                ]}
              >
                ⚖ The Letter of Wishes is a personal message, not a legal will.
              </Text>
            </View>
          ) : tab === "Diary" ? (
            <>
              <View style={styles.titleBlock}>
                <Text style={styles.pageTitle}>My Diary</Text>
                <Text style={styles.dateSubtitle}>
                  Saturday, November 13, 2026
                </Text>
              </View>

              {statusMessage ? (
                <Text accessibilityRole="summary" style={styles.statusMessage}>
                  {statusMessage}
                </Text>
              ) : null}
              {errorMessage ? (
                <Text accessibilityRole="alert" style={styles.errorMessage}>
                  {errorMessage}
                </Text>
              ) : null}

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipsRow}
              >
                {CATEGORIES.map((category) => {
                  const isSelected = selectedCategory === category;
                  return (
                    <Pressable
                      key={category}
                      onPress={() => setSelectedCategory(category)}
                      style={[styles.chip, isSelected && styles.chipSelected]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          isSelected && styles.chipTextSelected,
                        ]}
                      >
                        {category}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Text style={styles.entriesCount}>
                {isLoading
                  ? "Loading entries..."
                  : `Entries : ${filteredEntries.length}`}
              </Text>

              {!requestToken && !externalEntries && !previewMode ? (
                <Text style={styles.statusMessage}>
                  Connect an owner sign-in session to load and save your entries.
                </Text>
              ) : null}
              {!isLoading && filteredEntries.length === 0 ? (
                <Text style={styles.emptyMessage}>
                  No entries yet. Your saved entries will appear here.
                </Text>
              ) : null}

              <View style={styles.cardsList}>
                {filteredEntries.map((item) => {
                  const dateBadge = getDateBadgeParts(item.date);
                  const cardContent = (
                    <View style={styles.entryCardLayout}>
                      <View style={styles.dateBadge}>
                        <Text style={styles.dateDay}>{dateBadge.day}</Text>
                        {dateBadge.month ? (
                          <Text style={styles.dateMonth}>{dateBadge.month}</Text>
                        ) : null}
                        {dateBadge.year ? (
                          <Text style={styles.dateYear}>{dateBadge.year}</Text>
                        ) : null}
                      </View>
                      <View style={styles.entryCardContent}>
                        <View style={styles.cardHeader}>
                          <View style={styles.metaRow}>
                            <Text style={styles.entryCategory}>
                              ({item.category.toUpperCase()})
                            </Text>
                            <View style={styles.sourceBadge}>
                              <Text style={styles.sourceBadgeText}>
                                {item.isDraft ? "DRAFT" : item.source}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.cardActions}>
                            <Text
                              style={[
                                styles.toneGlyph,
                                item.aiTone === "moon" && styles.moonGlyph,
                              ]}
                            >
                              {item.aiTone === "moon" ? "☾" : "✦"}
                            </Text>
                            {item.starred ? (
                              <Text style={[styles.starGlyph, styles.starActive]}>
                                ★
                              </Text>
                            ) : null}
                          </View>
                        </View>
                        {item.title ? (
                          <Text style={styles.entryTitle}>{item.title}</Text>
                        ) : null}
                        <Text style={styles.excerpt}>{item.excerpt}</Text>
                        {item.tags?.length ? (
                          <Text style={styles.entryTags}>
                            TAGS · {item.tags.join(", ")}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  );

                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => openEntry(item)}
                      style={({ pressed }) => [
                        styles.card,
                        pressed && styles.cardPressed,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`View entry dated ${item.date}`}
                    >
                      {cardContent}
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : (
            <OwnerAuxiliaryScreen
              screen={tab}
              entries={activeData}
              idToken={requestToken}
              ownerUid={ownerUid}
              refreshKey={refreshKey}
              onOpenEntry={openEntry}
              onOpenRegister={onOpenRegister}
            />
          )
    );
  }

  const handleTabPress = (tab: BottomTab) => {
    if (tab === activeTab || isTurningPage) return;
    setIsTurningPage(true);
    setFlippingPageContent(renderTabContent(activeTab));
    pageTurn.setValue(0);
    Animated.timing(pageTurn, {
      toValue: 0.5,
      duration: 330,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (!finished) return;
      setActiveTab(tab);
      onSelectTab?.(tab);
      Animated.timing(pageTurn, {
        toValue: 1,
        duration: 330,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: false,
      }).start(() => { setIsTurningPage(false); setFlippingPageContent(undefined); });
    });
  };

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
        >
          {/* Top Header */}
          <View style={styles.topBar}>
            <View style={[styles.brandGroup, isCompact && styles.compactBrandGroup]}>
              <MaterialCommunityIcons name="book-open-page-variant-outline" size={isCompact ? 21 : 27} color={COLORS.inkBrown} />
              <Text style={[styles.brand, isCompact && styles.compactBrand]}>
                Eternita
              </Text>
            </View>

            <View
              style={[
                styles.headerControls,
                isCompact && styles.compactHeaderControls,
              ]}
            >
              <View
                style={[
                  styles.roleSwitch,
                  isCompact && styles.compactRoleSwitch,
                ]}
              >
                <Pressable
                  style={[
                    styles.roleSegment,
                    isCompact && styles.compactRoleSegment,
                    styles.roleActive,
                  ]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.roleText, styles.roleTextActive]}>
                    OWNER
                  </Text>
                </Pressable>
                <Pressable
                  onPress={onNavigateToAsker}
                  style={[
                    styles.roleSegment,
                    isCompact && styles.compactRoleSegment,
                  ]}
                  accessibilityRole="button"
                >
                  <Text style={styles.roleText}>ASKER</Text>
                </Pressable>
              </View>

              <Pressable
                onPress={() => {
                  setErrorMessage("");
                  setStatusMessage("");
                  setRefreshKey((current) => current + 1);
                }}
                style={[styles.iconCircle, isCompact && styles.compactIconCircle]}
                hitSlop={6}
                accessibilityLabel="Refresh data"
                accessibilityHint="Reload data from the server. An internet connection is required."
                accessibilityRole="button"
              >
                <MaterialCommunityIcons name="refresh" size={18} color={COLORS.inkBrown} />
              </Pressable>

              <Pressable
                onPress={onNavigateToAsker}
                style={[
                  styles.iconCircle,
                  isCompact && styles.compactSwitchIcon,
                ]}
                accessibilityLabel="Switch mode"
                accessibilityRole="button"
              >
                <MaterialCommunityIcons name="swap-horizontal" size={16} color={COLORS.inkBrown} />
              </Pressable>

              <Pressable
                onPress={onOpenProfile}
                style={[
                  styles.iconCircle,
                  isCompact && styles.compactIconCircle,
                ]}
                hitSlop={6}
                accessibilityLabel="Profile settings"
                accessibilityRole="button"
              >
                <MaterialCommunityIcons name="account-cog-outline" size={18} color={COLORS.inkBrown} />
              </Pressable>
              <Pressable
                onPress={onSignOut}
                style={[
                  styles.iconCircle,
                  isCompact && styles.compactIconCircle,
                ]}
                hitSlop={6}
                accessibilityLabel="Sign out"
                accessibilityRole="button"
              >
                <MaterialCommunityIcons name="power" size={18} color={COLORS.inkBrown} />
              </Pressable>
            </View>
          </View>

          {renderTabContent(activeTab)}
        </ScrollView>

        {isTurningPage ? <BookPageFlip progress={pageTurn} top={insets.top + (isCompact ? 44 : 52)} bottom={76 + insets.bottom}>{flippingPageContent}</BookPageFlip> : null}

        <Modal
          transparent
          visible={isDatePickerOpen}
          animationType="fade"
          onRequestClose={() => setIsDatePickerOpen(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.datePickerModal}>
              <View style={styles.datePickerHeader}>
                <Pressable
                  onPress={() => changeDatePickerMonth(-1)}
                  style={styles.datePickerArrow}
                  accessibilityRole="button"
                  accessibilityLabel="Previous month"
                >
                  <MaterialCommunityIcons name="chevron-left" size={24} color={COLORS.inkBrown} />
                </Pressable>
                <Text style={styles.datePickerMonth}>
                  {new Date(datePickerYear, datePickerMonthNumber - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
                </Text>
                <Pressable
                  onPress={() => changeDatePickerMonth(1)}
                  style={styles.datePickerArrow}
                  accessibilityRole="button"
                  accessibilityLabel="Next month"
                >
                  <MaterialCommunityIcons name="chevron-right" size={24} color={COLORS.inkBrown} />
                </Pressable>
              </View>
              <View style={styles.datePickerGrid}>
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                  <Text key={day} style={[styles.datePickerCell, styles.datePickerWeekday]}>{day}</Text>
                ))}
                {datePickerCells.map((day, index) => day === null
                  ? <View key={`blank-${index}`} style={styles.datePickerCell} />
                  : <Pressable
                    key={`day-${day}`}
                    onPress={() => selectEntryDate(day)}
                    style={[
                      styles.datePickerCell,
                      styles.datePickerDay,
                      entryDate === `${datePickerMonth}-${String(day).padStart(2, "0")}` && styles.datePickerDaySelected,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`${datePickerMonth}-${String(day).padStart(2, "0")}`}
                    accessibilityState={{ selected: entryDate === `${datePickerMonth}-${String(day).padStart(2, "0")}` }}
                  >
                    <Text style={styles.datePickerDayText}>{day}</Text>
                  </Pressable>)}
              </View>
              <View style={styles.datePickerActions}>
                <Pressable onPress={() => setIsDatePickerOpen(false)} style={styles.datePickerCancel} accessibilityRole="button">
                  <Text style={styles.datePickerCancelText}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>

        <Modal
          transparent
          visible={Boolean(selectedEntry)}
          animationType="fade"
          onRequestClose={() => setSelectedEntry(undefined)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.entryModal}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {selectedEntry?.isDraft
                    ? `${selectedEntry.date} · ${selectedEntry.category}`
                    : `${formatDiaryDate(selectedEntry?.date ?? "")} · ${selectedEntry?.category}${getFeelingLabel(selectedEntry?.mood) ? ` · Feeling ${getFeelingLabel(selectedEntry?.mood)}` : ""}`}
                </Text>
                <Pressable
                  onPress={() => setSelectedEntry(undefined)}
                  accessibilityLabel="Close entry"
                  accessibilityRole="button"
                  hitSlop={10}
                >
                  <Text style={styles.modalClose}>×</Text>
                </Pressable>
              </View>
              <ScrollView style={styles.modalTextScroll}>
                {selectedEntry?.isDraft ? <>
                  <Text style={styles.processedLabel}>ORIGINAL TEXT</Text>
                  <Text style={styles.modalBody}>{selectedEntry.originalText ?? selectedEntry.excerpt}</Text>
                  {selectedEntry.processedText !== undefined ? <>
                    <Text style={styles.processedLabel}>{selectedEntry.writingMode === "review" ? "SUGGESTED TEXT" : "PROCESSED TEXT"} · {(selectedEntry.writingMode ?? "verbatim").toUpperCase()}</Text>
                    <Text style={styles.modalBody}>{selectedEntry.suggestedText ?? selectedEntry.processedText}</Text>
                    {(selectedEntry.suggestedText ?? selectedEntry.processedText) !== (selectedEntry.originalText ?? selectedEntry.excerpt) ? <View style={styles.diffBlock}><Text style={styles.diffRemoved}>− {(selectedEntry.originalText ?? selectedEntry.excerpt).replace(/\s+/g, " ")}</Text><Text style={styles.diffAdded}>+ {(selectedEntry.suggestedText ?? selectedEntry.processedText).replace(/\s+/g, " ")}</Text></View> : <Text style={styles.diffUnchanged}>No text changes in this mode.</Text>}
                  </> : null}
                  {selectedEntry.tags?.length ? <Text style={styles.entryTags}>TAGS · {selectedEntry.tags.join(", ")}</Text> : null}
                  <Text style={styles.versionNote}>Editing a draft creates a snapshot of its previous saved text.</Text>
                  <Text style={styles.processedLabel}>VERSION HISTORY</Text>
                  {versionsLoading ? <Text style={styles.versionNote}>Loading versions...</Text> : null}
                  {versionsError ? <Text accessibilityRole="alert" style={styles.errorMessage}>{versionsError}</Text> : null}
                  {!versionsLoading && !versionsError && versionEntryId === selectedEntry.id && entryVersions.length === 0 ? <Text style={styles.versionNote}>No saved snapshots yet.</Text> : null}
                  {(versionEntryId === selectedEntry.id ? entryVersions : []).map((version) => (
                      <View key={version.versionId} style={styles.versionCard}>
                        <Text style={styles.versionTitle}>Version {version.version} · {formatVersionTimestamp(version.createdAt)}</Text>
                        <Text style={styles.modalBody}>{typeof version.content === "string" ? version.content : JSON.stringify(version.content, null, 2)}</Text>
                        <Text selectable style={styles.versionHash}>Previous hash: {version.previousHash}</Text>
                        <Text selectable style={styles.versionHash}>Entry hash: {version.entryHash}</Text>
                      </View>
                  ))}
                </> : <>
                  <Text style={styles.publishedEntryTitle}>{selectedEntry?.title}</Text>
                  <View style={styles.publishedBadge}>
                    <MaterialCommunityIcons name="lock-check-outline" size={14} color={COLORS.success} />
                    <Text style={styles.publishedBadgeText}>Published — protected</Text>
                  </View>
                  <Text style={styles.publishedSectionTitle}>My Entry</Text>
                  <Text style={styles.publishedEntryText}>{selectedEntry?.processedText ?? selectedEntry?.originalText ?? selectedEntry?.excerpt}</Text>
                  {selectedEntry?.tags?.length ? <>
                    <Text style={styles.publishedSectionTitle}>Topics</Text>
                    <View style={styles.publishedTopics}>
                      {selectedEntry.tags.map((tag) => <Text key={tag} style={styles.publishedTopic}>{tag}</Text>)}
                    </View>
                  </> : null}
                  <Text style={styles.publishedSectionTitle}>Change History</Text>
                  <View style={styles.historyList}>
                    <Text style={styles.historyItem}>•  Written {formatDiaryDate(selectedEntry?.date ?? "")}</Text>
                    <Text style={styles.historyItem}>•  Published {formatEventDate(selectedEntry?.publishedAt, selectedEntry?.date ?? "")}</Text>
                  </View>
                </>}
              </ScrollView>
              {!previewMode && !externalEntries ? (
                <Pressable onPress={handleFavoriteEntry} disabled={isUpdatingEntry || !requestToken} style={styles.favoriteButton} accessibilityRole="button">
                  <MaterialCommunityIcons name={selectedEntry?.starred ? "star" : "star-outline"} size={18} color={COLORS.inkBrown} />
                  <Text style={styles.modalButtonText}>{selectedEntry?.starred ? "Remove favorite" : "Add to favorites"}</Text>
                </Pressable>
              ) : null}
              {!previewMode && !externalEntries && !selectedEntry?.isDraft ? (
                <Pressable
                  onPress={() => setIsHideConfirmOpen(true)}
                  disabled={isUpdatingEntry || !requestToken}
                  style={styles.hideButton}
                  accessibilityRole="button"
                >
                  <MaterialCommunityIcons name="eye-off-outline" size={18} color="#7B221A" />
                  <Text style={styles.hideButtonText}>Hide from shared view</Text>
                </Pressable>
              ) : null}
              {selectedEntry?.isDraft ? (
                <View style={styles.modalActions}>
                  {!previewMode && !externalEntries ? (
                    <Pressable
                      onPress={handleBeginDraftEdit}
                      disabled={isUpdatingEntry || !requestToken}
                      style={[styles.modalButton, styles.modalButtonSecondary]}
                      accessibilityRole="button"
                    >
                      <Text style={styles.modalButtonText}>Edit Draft</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={handlePublishEntry}
                    disabled={isUpdatingEntry || (!requestToken && !previewMode) || (Boolean(externalEntries) && !previewMode)}
                    style={styles.modalButton}
                    accessibilityRole="button"
                  >
                    <Text style={styles.modalButtonText}>
                      {isUpdatingEntry ? "Publishing..." : "Publish Entry"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              {!requestToken && !previewMode ? (
                <Text style={styles.errorMessage}>
                  Add a Firebase ID token to enable entry changes.
                </Text>
              ) : null}
            </View>
          </View>
        </Modal>

        <Modal
          transparent
          visible={isHideConfirmOpen}
          animationType="fade"
          onRequestClose={() => setIsHideConfirmOpen(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.confirmModal}>
              <Text style={styles.confirmTitle}>Hide this entry?</Text>
              <Text style={styles.modalBody}>
                The entry will disappear from your visible diary. Its original content will not be deleted; a hide tombstone will be appended to the hash chain.
              </Text>
              {errorMessage ? <Text accessibilityRole="alert" style={styles.errorMessage}>{errorMessage}</Text> : null}
              <View style={styles.modalActions}>
                <Pressable
                  onPress={handleHideEntry}
                  disabled={isUpdatingEntry}
                  style={[styles.modalButton, styles.hideConfirmButton]}
                  accessibilityRole="button"
                >
                  <Text style={styles.modalButtonText}>{isUpdatingEntry ? "Hiding..." : "Confirm hide"}</Text>
                </Pressable>
                <Pressable
                  onPress={() => setIsHideConfirmOpen(false)}
                  disabled={isUpdatingEntry}
                  style={[styles.modalButton, styles.modalButtonSecondary]}
                  accessibilityRole="button"
                >
                  <Text style={styles.modalButtonText}>Cancel</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>

        {/* Bottom Navigation Dock */}
        <View style={[styles.bottomDock, { paddingBottom: 14 + insets.bottom }]}>
          {BOTTOM_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                onPress={() => handleTabPress(tab.key)}
                style={[styles.tabItem, isActive && styles.tabItemActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
              >
                <MaterialCommunityIcons name={({ Diary: "book-outline", Write: "pencil-outline", Bucket: "format-list-bulleted", Ask: "star-four-points", Star: "brightness-5", Legacy: "timer-sand", Vault: "link-variant" } as const)[tab.key]} size={isActive ? 23 : 21} color={isActive ? COLORS.activeBrown : "#8C5B2B"} />
                <Text
                  style={[styles.tabLabel, isActive && styles.tabActiveColor, isActive && styles.tabActiveLabel]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {onOpenAssistant ? <AssistantLauncher onPress={onOpenAssistant} /> : null}
      </View>
  );
}

const COLORS = {
  bgWarm: "#F4A455",
  cardCream: "#FFCA8E",
  cardPressed: "#FFC078",
  dockTan: "#E09A54",
  inkBrown: "#3B1E08",
  inkMuted: "#6B4728",
  accentRust: "#C93B22",
  activeBrown: "#8C5219",
  chipTan: "#E5A563",
  chipBorder: "#7B4A1A",
  starYellow: "#FFE63B",
  starInactive: "#FFF8E7",
  sparkleBlue: "#48A9E6",
  error: "#8A2416",
  success: "#285B2D",
};

const MONTH_ABBREVIATIONS = [
  "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
  "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
];

function getDateBadgeParts(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return { day: value, month: "", year: "" };
  const [, year, month, day] = match;
  return {
    day: String(Number(day)),
    month: MONTH_ABBREVIATIONS[Number(month) - 1] ?? month,
    year,
  };
}

function formatDiaryDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const [, year, month, day] = match;
  const abbreviatedMonth = MONTH_ABBREVIATIONS[Number(month) - 1];
  if (!abbreviatedMonth) return value;
  return `${abbreviatedMonth[0]}${abbreviatedMonth.slice(1).toLowerCase()} ${Number(day)}, ${year}`;
}

function formatEventDate(value: BackendTimestamp | undefined, fallbackDate: string) {
  const date = typeof value === "string"
    ? new Date(value)
    : value && typeof value === "object"
      ? new Date(value.seconds * 1000)
      : undefined;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : formatDiaryDate(fallbackDate);
}

function getFeelingLabel(mood: number | undefined) {
  switch (mood) {
    case 1: return "Caring";
    case 3: return "Peaceful";
    case 4: return "Happy";
    case 5: return "Proud";
    default: return "";
  }
}

function getLocalDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function getLocalTime(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(
    now.getMinutes()
  ).padStart(2, "0")}`;
}

function normalizeEntryTags(value: string): string[] {
  return [...new Set(
    value
      .split(",")
      .map((tag) =>
        tag
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 31)
      )
      .filter(Boolean)
  )];
}

function normalizeEntryPeople(value: string): string[] {
  return [...new Set(
    value
      .split(",")
      .map((person) =>
        person
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .replace(/^[^a-z]/, "")
          .slice(0, 31)
      )
      .filter(Boolean)
  )];
}

function isValidEntryDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

function mapBackendEntry(entry: DiaryEntry): DiaryEntryItem {
  return {
    id: entry.entryId,
    title: entry.title,
    date: entry.entryDate,
    time: entry.entryTime,
    category: entry.journal,
    source: "TEXT",
    excerpt: entry.originalText,
    originalText: entry.originalText,
    processedText: entry.finalText,
    suggestedText: entry.suggestedText,
    writingMode: entry.writingMode ?? "verbatim",
    aiTone: entry.mood <= 2 ? "moon" : "sparkle",
    tags: entry.tags,
    people: entry.people,
    starred: entry.isFavorite,
    isDraft: entry.isDraft ?? true,
    mood: entry.mood,
    sequence: entry.sequence,
    previousHash: entry.previousHash,
    entryHash: entry.entryHash,
    createdAt: entry.createdAt,
    publishedAt: entry.publishedAt,
  };
}

function formatVersionTimestamp(value: unknown): string {
  const date = typeof value === "string"
    ? new Date(value)
    : value && typeof value === "object" && "seconds" in value && typeof value.seconds === "number"
      ? new Date(value.seconds * 1000)
      : undefined;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : "Time unavailable";
}

function parseWritingMode(value: unknown): WritingMode | undefined {
  if (value === "light_fix") return "lightfix";
  if (value === "verbatim" || value === "lightfix" || value === "review") {
    return value;
  }
  return undefined;
}

function getWritingPreview(text: string, mode: WritingMode): string {
  if (mode === "verbatim") return text;
  let corrected = text.replace(/\s+/g, " ").trim();
  corrected = corrected.replace(/\s+([.,!?;:])/g, "$1");
  corrected = corrected.replace(/([.,!?;:])(?=[A-Za-z])/g, "$1");
  if (corrected.length) corrected = corrected[0].toUpperCase() + corrected.slice(1);
  if (corrected.length && !/[.!?]$/.test(corrected)) corrected += ".";
  return corrected;
}

function getEntryErrorMessage(
  error: unknown,
  action: "load" | "save" | "edit" | "publish"
): string {
  if (error instanceof ApiError) {
    if (error.status === 400) {
      const fieldNames: Record<string, string> = {
        title: "title",
        originalText: "entry text",
        journal: "journal",
        entryDate: "date",
        entryTime: "time",
        mood: "feeling",
        tags: "tags",
        writingMode: "writing mode",
        isDraft: "draft state",
      };
      const fields = error.errors && typeof error.errors === "object"
        ? Object.keys(error.errors).map((field) => fieldNames[field] ?? field)
        : [];
      return fields.length
        ? `Please check these entry fields: ${fields.join(", ")}.`
        : "The entry was not accepted. Check the text, date, journal, feeling, and writing mode.";
    }
    if (error.status === 401) return "Your session expired. Sign in again before changing diary entries.";
    if (error.status === 403) return "Only the owner can change or publish these diary entries.";
    if (error.status === 404) return "This diary entry could not be found. Refresh the diary and try again.";
    if (error.status === 409) {
      if (error.code === "ENTRY_ALREADY_PUBLISHED") return "This entry is already published.";
      return action === "publish"
        ? "This entry can no longer be published in its current state."
        : "The diary could not save this change because the entry state has changed. Refresh and try again.";
    }
    if (error.status >= 500) return "The diary service is temporarily unavailable. Try again shortly.";
    return error.message;
  }

  if (error instanceof Error && error.message.includes("EXPO_PUBLIC_API_BASE_URL")) {
    return "Backend URL has not been configured. Set EXPO_PUBLIC_API_BASE_URL before syncing diary entries.";
  }
  if (error instanceof Error && error.message.includes("Could not connect to the Eternita backend")) {
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  if (action === "load") return "We could not load your entries. Please try again.";
  if (action === "publish") return "We could not publish your entry. Please try again.";
  return "We could not save your entry. Please try again.";
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    minHeight: 0,
    width: "100%",
    backgroundColor: COLORS.bgWarm,
  },
  scrollContent: {
    width: "100%",
    maxWidth: 1440,
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 96,
    gap: 12,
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
  compactBrandGroup: {
    gap: 4,
  },
  bookGlyph: {
    fontSize: 22,
    color: COLORS.inkBrown,
  },
  compactBookGlyph: {
    fontSize: 17,
  },
  brand: {
    fontFamily: "EternitaDisplay",
    fontSize: 26,
    color: COLORS.inkBrown,
    letterSpacing: 0.2,
  },
  compactBrand: {
    fontSize: 20,
  },
  headerControls: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  compactHeaderControls: {
    gap: 4,
  },
  roleSwitch: {
    flexDirection: "row",
    borderWidth: 1.5,
    borderColor: COLORS.inkBrown,
    borderRadius: 6,
    overflow: "hidden",
  },
  compactRoleSwitch: {
    borderWidth: 1,
  },
  roleSegment: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "transparent",
  },
  compactRoleSegment: {
    paddingHorizontal: 5,
    paddingVertical: 4,
  },
  roleActive: {
    backgroundColor: COLORS.activeBrown,
  },
  roleText: {
    fontSize: 10,
    fontWeight: "800",
    color: COLORS.inkBrown,
    letterSpacing: 0.4,
  },
  roleTextActive: {
    color: "#FFF7EA",
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.inkBrown,
    alignItems: "center",
    justifyContent: "center",
  },
  compactIconCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  compactSwitchIcon: {
    display: "none",
  },
  iconGlyph: {
    fontSize: 13,
    fontWeight: "700",
    color: COLORS.inkBrown,
  },
  titleBlock: {
    marginTop: 2,
    gap: 2,
  },
  pageTitle: {
    fontFamily: "EternitaDisplay",
    fontSize: 34,
    color: COLORS.inkBrown,
    lineHeight: 38,
  },
  dateSubtitle: {
    fontFamily: "Georgia",
    fontStyle: "italic",
    fontSize: 13,
    color: COLORS.inkBrown,
  },
  writeForm: {
    gap: 12,
  },
  desktopWriteForm: {
    gap: 8,
  },
  desktopPageTitle: {
    fontSize: 30,
    lineHeight: 34,
  },
  desktopDateSubtitle: {
    fontSize: 14,
  },
  desktopFormLabel: {
    fontSize: 13,
  },
  desktopFieldRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 10,
  },
  flexField: {
    flex: 1,
  },
  dateField: {
    minWidth: 120,
  },
  formSection: {
    gap: 7,
  },
  formLabel: {
    fontFamily: "Georgia",
    fontSize: 15,
    fontWeight: "700",
    color: COLORS.inkBrown,
  },
  optionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  formChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  dateInput: {
    minHeight: 50,
    borderWidth: 1.2,
    borderColor: COLORS.chipBorder,
    borderRadius: 14,
    backgroundColor: COLORS.cardCream,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: "Georgia",
    fontSize: 15,
    color: COLORS.inkBrown,
  },
  datePickerField: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  datePickerValue: {
    color: COLORS.inkBrown,
    fontFamily: "Georgia",
    fontSize: 15,
  },
  modeSelector: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  modeOption: {
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 22,
    backgroundColor: COLORS.cardCream,
  },
  modeSelected: {
    backgroundColor: COLORS.activeBrown,
  },
  modeText: {
    fontFamily: "Georgia",
    fontSize: 12,
    color: COLORS.inkBrown,
    textAlign: "center",
  },
  modeTextSelected: {
    color: "#FFF7EA",
  },
  modeDescription: {
    fontFamily: "Georgia",
    fontSize: 11,
    color: COLORS.inkMuted,
  },
  desktopModeDescription: {
    fontSize: 10,
    lineHeight: 12,
  },
  entryInput: {
    minHeight: 180,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 16,
    backgroundColor: "#D49B65",
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: "Georgia",
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.inkBrown,
  },
  writingPreview: {
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.inkBrown,
    borderRadius: 16,
    backgroundColor: COLORS.cardCream,
  },
  previewTextCard: {
    gap: 4,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 14,
    backgroundColor: COLORS.cardCream,
  },
  previewHeading: { color: COLORS.inkBrown, fontFamily: "EternitaDisplayBold", fontSize: 11 },
  previewLabel: { color: COLORS.activeBrown, fontFamily: "Georgia", fontWeight: "700", fontSize: 9, marginTop: 3 },
  previewText: { color: COLORS.inkBrown, fontFamily: "Georgia", fontSize: 12, lineHeight: 17 },
  polishButton: {
    minHeight: 38,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 22,
    backgroundColor: COLORS.cardPressed,
  },
  reviewActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  acceptSuggestionButton: {
    minHeight: 38,
    justifyContent: "center",
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: COLORS.activeBrown,
    borderRadius: 22,
    backgroundColor: COLORS.activeBrown,
  },
  keepOriginalButton: {
    minHeight: 38,
    justifyContent: "center",
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 22,
    backgroundColor: COLORS.cardPressed,
  },
  acceptSuggestionText: {
    color: "#FFF7EA",
    fontFamily: "EternitaDisplay",
    fontSize: 13,
  },
  keepOriginalText: {
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplay",
    fontSize: 13,
  },
  desktopEntryInput: {
    minHeight: 150,
  },
  recordButton: {
    minHeight: 40,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 22,
    backgroundColor: COLORS.cardPressed,
  },
  recordButtonActive: {
    backgroundColor: "#E8A868",
  },
  recordButtonText: {
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplay",
    fontSize: 13,
  },
  voiceHelp: {
    marginTop: -4,
    color: COLORS.inkMuted,
    fontFamily: "Georgia",
    fontSize: 11,
    lineHeight: 15,
  },
  saveButton: {
    minHeight: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    backgroundColor: COLORS.activeBrown,
  },
  desktopSaveButton: {
    minHeight: 36,
  },
  saveButtonPressed: {
    backgroundColor: COLORS.accentRust,
  },
  saveButtonDisabled: {
    opacity: 0.65,
  },
  saveButtonText: {
    fontFamily: "EternitaDisplay",
    fontSize: 16,
    color: "#FFF7EA",
  },
  cancelEditButton: {
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    backgroundColor: COLORS.cardPressed,
  },
  cancelEditText: {
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplay",
    fontSize: 14,
  },
  integrityNote: {
    fontFamily: "Georgia",
    fontSize: 11,
    lineHeight: 15,
    color: COLORS.inkMuted,
    textAlign: "center",
  },
  desktopIntegrityNote: {
    fontSize: 10,
    lineHeight: 13,
  },
  legalNote: {
    fontFamily: "EternitaScript",
    fontSize: 15,
    lineHeight: 18,
    color: COLORS.inkBrown,
    textAlign: "center",
  },
  desktopLegalNote: {
    fontSize: 13,
    lineHeight: 16,
  },
  errorMessage: {
    fontFamily: "Georgia",
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.error,
    textAlign: "center",
  },
  statusMessage: {
    fontFamily: "Georgia",
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.success,
  },
  chipsRow: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.chipTan,
    borderWidth: 1.2,
    borderColor: COLORS.chipBorder,
  },
  chipSelected: {
    backgroundColor: COLORS.activeBrown,
    borderColor: COLORS.inkBrown,
  },
  chipText: {
    fontFamily: "Georgia",
    fontWeight: "700",
    fontSize: 13,
    color: COLORS.inkBrown,
  },
  chipTextSelected: {
    color: "#FFF7EA",
  },
  entriesCount: {
    fontFamily: "Georgia",
    fontWeight: "700",
    fontSize: 17,
    color: COLORS.inkBrown,
    marginTop: 2,
  },
  emptyMessage: {
    fontFamily: "Georgia",
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.inkMuted,
    textAlign: "center",
    paddingVertical: 22,
  },
  cardsList: {
    gap: 10,
  },
  card: {
    backgroundColor: COLORS.cardCream,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    paddingHorizontal: 12,
    paddingVertical: 10,
    shadowColor: COLORS.inkBrown,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  cardPressed: {
    backgroundColor: COLORS.cardPressed,
  },
  entryCardLayout: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  dateBadge: {
    width: 66,
    minWidth: 66,
    minHeight: 82,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
    paddingVertical: 7,
    borderRadius: 13,
    backgroundColor: COLORS.cardPressed,
  },
  entryCardContent: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    flex: 1,
  },
  entryTitle: {
    fontFamily: "Georgia",
    fontWeight: "700",
    fontSize: 17,
    lineHeight: 23,
    color: COLORS.inkBrown,
  },
  dateDay: {
    fontFamily: "EternitaDisplayBold",
    fontSize: 24,
    lineHeight: 26,
    color: COLORS.accentRust,
    textAlign: "center",
  },
  dateMonth: {
    fontFamily: "Georgia",
    fontSize: 11,
    lineHeight: 13,
    color: COLORS.inkBrown,
    textAlign: "center",
    letterSpacing: 0.5,
  },
  dateYear: {
    fontFamily: "Georgia",
    fontStyle: "italic",
    fontSize: 10,
    lineHeight: 12,
    color: COLORS.inkBrown,
    textAlign: "center",
  },
  entryCategory: {
    fontFamily: "Georgia",
    fontSize: 12,
    color: COLORS.accentRust,
  },
  sourceBadge: {
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    backgroundColor: "#F7B977",
  },
  sourceBadgeText: {
    fontSize: 9,
    fontWeight: "800",
    color: COLORS.inkBrown,
    letterSpacing: 0.4,
  },
  cardActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  toneGlyph: {
    fontSize: 16,
    color: COLORS.sparkleBlue,
  },
  moonGlyph: {
    color: COLORS.inkBrown,
    fontSize: 15,
  },
  starGlyph: {
    fontSize: 17,
    color: COLORS.starInactive,
  },
  starActive: {
    color: COLORS.starYellow,
  },
  excerpt: {
    fontFamily: "Georgia",
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.inkBrown,
  },
  entryTags: {
    fontFamily: "Georgia",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.35,
    color: COLORS.inkMuted,
  },
  bottomDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    backgroundColor: COLORS.dockTan,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1.5,
    borderColor: COLORS.chipBorder,
    paddingTop: 8,
    paddingBottom: 14,
    paddingHorizontal: 6,
  },
  favoriteButton: {
    minHeight: 42,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 22,
    backgroundColor: COLORS.cardPressed,
  },
  hideButton: {
    minHeight: 42,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "#7B221A",
    borderRadius: 22,
    backgroundColor: "#F1B18F",
  },
  hideButtonText: {
    color: "#7B221A",
    fontFamily: "EternitaDisplay",
    fontSize: 13,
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
    backgroundColor: COLORS.cardCream,
    borderColor: COLORS.chipBorder,
    minHeight: 50,
  },
  tabGlyph: {
    fontSize: 18,
    color: COLORS.inkBrown,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: COLORS.inkBrown,
  },
  tabActiveColor: {
    color: COLORS.activeBrown,
  },
  tabActiveLabel: {
    fontSize: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(29, 14, 4, 0.62)",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  datePickerModal: {
    width: "100%",
    maxWidth: 380,
    padding: 16,
    gap: 12,
    backgroundColor: COLORS.cardCream,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 20,
  },
  datePickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  datePickerArrow: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 18,
    backgroundColor: COLORS.cardPressed,
  },
  datePickerMonth: {
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplayBold",
    fontSize: 17,
  },
  datePickerGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  datePickerCell: {
    width: "14.2857%",
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  datePickerWeekday: {
    color: COLORS.inkMuted,
    fontFamily: "Georgia",
    fontWeight: "700",
    fontSize: 11,
  },
  datePickerDay: {
    borderRadius: 21,
  },
  datePickerDaySelected: {
    backgroundColor: COLORS.cardPressed,
  },
  datePickerDayText: {
    color: COLORS.inkBrown,
    fontFamily: "Georgia",
    fontSize: 14,
  },
  datePickerActions: {
    alignItems: "flex-end",
  },
  datePickerCancel: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: COLORS.cardPressed,
  },
  datePickerCancelText: {
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplay",
    fontSize: 14,
  },
  entryModal: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "88%",
    backgroundColor: COLORS.cardCream,
    borderWidth: 1,
    borderColor: COLORS.chipBorder,
    borderRadius: 24,
    padding: 20,
    gap: 12,
    shadowColor: COLORS.inkBrown,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 8,
  },
  confirmModal: {
    width: "100%",
    maxWidth: 460,
    backgroundColor: "#FFCA8E",
    borderWidth: 1.5,
    borderColor: COLORS.chipBorder,
    borderRadius: 20,
    padding: 18,
    gap: 14,
  },
  confirmTitle: {
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplayBold",
    fontSize: 20,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  modalTitle: {
    flex: 1,
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplay",
    fontSize: 18,
  },
  modalClose: {
    color: COLORS.inkBrown,
    fontSize: 28,
    lineHeight: 30,
  },
  modalTextScroll: {
    maxHeight: 440,
    paddingBottom: 4,
  },
  modalBody: {
    color: COLORS.inkBrown,
    fontFamily: "Georgia",
    fontSize: 14,
    lineHeight: 21,
  },
  publishedEntryTitle: {
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplayBold",
    fontSize: 24,
    lineHeight: 30,
    marginBottom: 8,
  },
  publishedBadge: {
    alignSelf: "flex-start",
    minHeight: 26,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: COLORS.cardPressed,
  },
  publishedBadgeText: {
    color: COLORS.success,
    fontFamily: "Georgia",
    fontSize: 12,
  },
  publishedSectionTitle: {
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplayBold",
    fontSize: 18,
    lineHeight: 23,
    marginTop: 16,
    marginBottom: 4,
  },
  publishedEntryText: {
    color: COLORS.inkBrown,
    fontFamily: "Georgia",
    fontSize: 16,
    lineHeight: 24,
  },
  publishedTopics: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  publishedTopic: {
    color: COLORS.inkBrown,
    fontFamily: "Georgia",
    fontSize: 12,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 14,
    backgroundColor: COLORS.cardPressed,
  },
  historyList: {
    gap: 4,
    paddingLeft: 14,
    paddingTop: 4,
  },
  historyItem: {
    color: COLORS.inkMuted,
    fontFamily: "Georgia",
    fontSize: 14,
    lineHeight: 20,
  },
  processedLabel: {
    color: COLORS.inkBrown,
    fontFamily: "EternitaDisplayBold",
    fontSize: 14,
    letterSpacing: 0.5,
    marginTop: 10,
    marginBottom: 6,
  },
  versionNote: { color: COLORS.inkMuted, fontFamily: "Georgia", fontSize: 11, lineHeight: 16, marginBottom: 6 },
  versionCard: { gap: 5, marginVertical: 6, padding: 9, borderWidth: 1, borderColor: COLORS.chipBorder, borderRadius: 8, backgroundColor: COLORS.cardPressed },
  versionTitle: { color: COLORS.inkBrown, fontFamily: "EternitaDisplayBold", fontSize: 12 },
  versionHash: { color: COLORS.inkMuted, fontFamily: "Georgia", fontSize: 9, lineHeight: 13 },
  diffBlock: {
    gap: 4,
    marginTop: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.inkBrown,
    borderRadius: 7,
    backgroundColor: COLORS.cardPressed,
  },
  diffRemoved: { color: "#9B3125", fontFamily: "Georgia", fontSize: 11, lineHeight: 16 },
  diffAdded: { color: "#245D32", fontFamily: "Georgia", fontSize: 11, lineHeight: 16 },
  diffUnchanged: { color: COLORS.inkMuted, fontFamily: "Georgia", fontSize: 10, marginTop: 6 },
  modalEditor: {
    minHeight: 180,
    maxHeight: 420,
  },
  confirmDelete: {
    gap: 12,
  },
  modalActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "center",
  },
  modalButton: {
    flexGrow: 1,
    minWidth: 100,
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.activeBrown,
    borderColor: COLORS.chipBorder,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
  },
  modalButtonSecondary: {
    backgroundColor: "#E8A868",
  },
  hideConfirmButton: {
    backgroundColor: "#7B221A",
  },
  modalButtonText: {
    color: "#FFF7EA",
    fontFamily: "EternitaDisplay",
    fontSize: 14,
  },
});
