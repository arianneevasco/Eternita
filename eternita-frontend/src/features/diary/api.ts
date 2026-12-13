import { Platform } from "react-native";
import { apiRequest, getApiUrl } from "../../api/client";

type NativePhotoPart = { uri: string; name: string; type: string };
type NativePhotoFormData = FormData & {
  append(name: string, value: NativePhotoPart): void;
};

export type WritingMode = "verbatim" | "lightfix" | "review";

export type BackendTimestamp =
  | string
  | { seconds: number; nanoseconds: number };

export interface EntryContent {
  title: string;
  originalText: string;
  journal: string;
  entryDate: string;
  entryTime: string;
  mood: number;
  people: string[];
  tags: string[];
  isFavorite: boolean;
  isDraft: boolean;
  writingMode?: WritingMode;
}

export type CreateEntryInput = Pick<
  EntryContent,
  | "title"
  | "originalText"
  | "journal"
  | "entryDate"
  | "entryTime"
  | "mood"
> &
  Partial<
    Pick<
      EntryContent,
      "people" | "tags" | "isFavorite" | "isDraft" | "writingMode"
    >
  >;

export type EditEntryInput = Partial<EntryContent>;

export interface DiaryEntry extends EntryContent {
  entryId: string;
  sequence?: number;
  ownerUid?: string;
  publishedAt?: BackendTimestamp;
  finalText: string;
  suggestedText?: string;
  isHidden: boolean;
  currentVersion: number;
  previousHash: string;
  entryHash: string;
  createdAt: BackendTimestamp;
  updatedAt: BackendTimestamp;
}

export type RecipientEntrySummary = {
  accessGranted: true;
  summary: string;
} | {
  accessGranted: true;
  title: string;
  content: string;
  createdAt?: BackendTimestamp;
} | {
  accessGranted: false;
  message: string;
};

export function getRecipientEntrySummary(
  idToken: string,
  ownerUid: string,
  entryId: string,
  access: "summary" | "full" = "summary",
): Promise<RecipientEntrySummary> {
  const query = new URLSearchParams({ ownerUid, access });
  return apiRequest<RecipientEntrySummary>(
    `/entries/${encodeURIComponent(entryId)}?${query}`,
    { idToken },
  );
}

export interface EntryVersion {
  versionId: string;
  entryId: string;
  version: number;
  content: unknown;
  previousHash: string;
  entryHash: string;
  createdAt: BackendTimestamp;
}

export function createEntry(
  idToken: string,
  input: CreateEntryInput
): Promise<DiaryEntry> {
  return apiRequest<DiaryEntry>("/entries", {
    method: "POST",
    idToken,
    body: input,
  });
}

export function listEntries(
  idToken: string
): Promise<DiaryEntry[]> {
  return apiRequest<DiaryEntry[] | { entries: DiaryEntry[] }>("/entries", {
    idToken,
  }).then((result) => Array.isArray(result) ? result : result.entries);
}

export interface ConstellationEntry {
  entryId: string;
  title: string | null;
  entryDate: string | null;
  entryTime: string | null;
  journal: string | null;
  mood: number | null;
  people: string[];
  tags: string[];
}

export function listConstellationEntries(
  idToken: string,
  personHandle: string,
  ownerUid?: string,
): Promise<ConstellationEntry[]> {
  const query = ownerUid ? `?ownerUid=${encodeURIComponent(ownerUid)}` : "";
  return apiRequest<ConstellationEntry[]>(
    `/entries/constellation/${encodeURIComponent(personHandle)}${query}`,
    { idToken },
  );
}

export function getConstellationPhoto(idToken: string, entryId: string) {
  const path = `/entries/${encodeURIComponent(entryId)}/constellation-photo`;
  return apiRequest<{ entryId: string; hasPhoto: boolean }>(path, { idToken })
    .then(({ entryId: resultEntryId, hasPhoto }) => ({
      entryId: resultEntryId,
      photoUrl: hasPhoto ? getApiUrl(`${path}/image`) : null,
    }));
}

export function uploadConstellationPhoto(
  idToken: string,
  entryId: string,
  uri: string,
  mimeType: string,
  fileName: string,
) {
  const path = `/entries/${encodeURIComponent(entryId)}/constellation-photo`;
  const formData = new FormData();
  const upload = () => apiRequest<{ entryId: string; hasPhoto: boolean }>(
    path,
    { method: "POST", idToken, body: formData },
  ).then(({ entryId: resultEntryId, hasPhoto }) => ({
    entryId: resultEntryId,
    photoUrl: hasPhoto ? getApiUrl(`${path}/image`) : null,
  }));

  if (Platform.OS !== "web") {
    (formData as NativePhotoFormData).append("photo", {
      uri,
      name: fileName,
      type: mimeType,
    });
    return upload();
  }

  return fetch(uri).then(async (response) => {
    if (!response.ok) throw new Error("Could not read the selected photo.");
    formData.append("photo", await response.blob(), fileName);
    return upload();
  });
}

export function removeConstellationPhoto(idToken: string, entryId: string) {
  return apiRequest<{ entryId: string; removed: boolean }>(
    `/entries/${encodeURIComponent(entryId)}/constellation-photo`,
    { method: "DELETE", idToken },
  );
}

export interface PublishEntryResult {
  entryId: string;
  previousHash: string;
  entryHash: string;
  sequence: number;
  publishedAt: BackendTimestamp;
}

export interface EditEntryResult {
  entryId: string;
  currentVersion: number;
  updatedAt: BackendTimestamp;
  finalText: string;
  suggestedText?: string;
}

export function publishEntry(
  idToken: string,
  entryId: string
): Promise<PublishEntryResult> {
  return apiRequest<PublishEntryResult>(
    `/entries/${encodeURIComponent(entryId)}/publish`,
    { method: "POST", idToken },
  );
}

export function getEntry(
  idToken: string,
  entryId: string
): Promise<DiaryEntry> {
  return apiRequest<DiaryEntry>(
    `/entries/${encodeURIComponent(entryId)}`,
    { idToken }
  );
}

export type OwnerEntryCheck = DiaryEntry | { accessGranted: false; message: string };

/** Fetching an owner entry runs the backend's chain-integrity guard first. */
export function checkOwnerEntryChain(idToken: string, entryId: string): Promise<OwnerEntryCheck> {
  return apiRequest<OwnerEntryCheck>(`/entries/${encodeURIComponent(entryId)}`, { idToken });
}

export function editEntry(
  idToken: string,
  entryId: string,
  input: EditEntryInput
): Promise<EditEntryResult> {
  return apiRequest<EditEntryResult>(
    `/entries/${encodeURIComponent(entryId)}`,
    {
      method: "PATCH",
      idToken,
      body: input,
    }
  );
}

export function setEntryFavorite(
  idToken: string,
  entryId: string,
  isFavorite: boolean
): Promise<{ entryId: string; isFavorite: boolean }> {
  return apiRequest<{ entryId: string; isFavorite: boolean }>(
    `/entries/${encodeURIComponent(entryId)}/favorite`,
    {
      method: "PATCH",
      idToken,
      body: { isFavorite },
    }
  );
}

export function hideEntry(
  idToken: string,
  entryId: string
): Promise<{ entryId: string; tombstoneId: string; sequence: number; entryHash: string; isHidden: boolean }> {
  const response = apiRequest<
    | { entryId: string; tombstoneId: string; sequence: number; entryHash: string; isHidden: boolean }
    | { accessGranted: false; message: string }
  >(
    `/entries/${encodeURIComponent(entryId)}`,
    { method: "DELETE", idToken }
  );
  return response.then((result) => {
    if (!("tombstoneId" in result) || !result.isHidden) {
      throw new Error(
        "The server denied hiding this entry during vault integrity verification. No hide record was written; verify the Vault before retrying.",
      );
    }
    return result;
  });
}

export function listEntryVersions(
  idToken: string,
  entryId: string
): Promise<EntryVersion[]> {
  return apiRequest<EntryVersion[]>(
    `/entries/${encodeURIComponent(entryId)}/versions`,
    { idToken }
  );
}
