import { apiRequest } from "../api/client";

export type AskResult = {
  answer: string;
  status: "success" | "denied" | "error";
  error?: { code: string; message: string } | null;
  citations: string[];
  selectedEntryIds: string[];
  accessLevels: Record<string, string>;
};

export function askBackend(idToken: string, ownerUid: string, question: string) {
  return apiRequest<AskResult>("/ai/ask", {
    method: "POST", idToken, body: { ownerUid, question },
  });
}

export type ActivePolicy = { policyId: string; policyText: string; status: string; compiledFacts?: unknown; compiledPolicy?: { defaultMode?: string }; [key: string]: unknown } | null;

export function getActivePolicy(idToken: string) {
  return apiRequest<ActivePolicy>("/policies/active", { idToken });
}

export function savePolicy(idToken: string, policyText: string, policyId?: string) {
  return apiRequest<{ policyId: string; policyText: string; status: string; compiledFacts?: unknown; compiledPolicy?: { defaultMode?: string } }>(policyId ? `/policies/${encodeURIComponent(policyId)}` : "/policies", {
    method: policyId ? "PATCH" : "POST", idToken, body: { policyText },
  });
}

export function getLegacyStatus(idToken: string, ownerUid: string) {
  return apiRequest<{ status: string; requestId?: string; canReportDeath?: boolean; deathReportStatus?: "pending" | "confirmed" }>(`/legacy/status/${encodeURIComponent(ownerUid)}`, { idToken });
}

export function requestLegacyAccess(idToken: string, ownerUid: string) {
  return apiRequest<{ status: string; requestId: string }>("/legacy/request", {
    method: "POST", idToken, body: { ownerUid },
  });
}

export interface OwnerLegacyRequest {
  requestId: string;
  requesterUid?: string;
  status: string;
}

export function listOwnerLegacyRequests(idToken: string) {
  return apiRequest<OwnerLegacyRequest[]>("/legacy/requests", { idToken });
}

export function approveLegacyRequest(idToken: string, requestId: string) {
  return apiRequest<OwnerLegacyRequest>(`/legacy/requests/${encodeURIComponent(requestId)}/approve`, {
    method: "POST", idToken,
  });
}

export function denyLegacyRequest(idToken: string, requestId: string) {
  return apiRequest<OwnerLegacyRequest>(`/legacy/requests/${encodeURIComponent(requestId)}/deny`, {
    method: "POST", idToken,
  });
}

export function activateLegacyRequest(idToken: string, requestId: string) {
  return apiRequest<OwnerLegacyRequest>(`/legacy/requests/${encodeURIComponent(requestId)}/activate`, {
    method: "POST", idToken,
  });
}

export interface MoodDay {
  date: string;
  entries: { entryId: string; mood: number; journal: string | null; entryTime: string | null }[];
}

export function getMoodCalendar(idToken: string, startDate: string, endDate: string) {
  const query = new URLSearchParams({ startDate, endDate });
  return apiRequest<{ days: MoodDay[]; totalEntries: number }>(`/entries/mood-calendar?${query}`, { idToken });
}

export interface OnThisDayEntry {
  entryId: string;
  title: string | null;
  entryDate: string;
  entryTime: string | null;
  journal: string | null;
  mood: number | null;
}

export function getOnThisDay(idToken: string, date?: string) {
  const query = date ? `?date=${encodeURIComponent(date)}` : "";
  return apiRequest<{ date: string; entries: OnThisDayEntry[]; totalEntries: number }>(`/entries/on-this-day${query}`, { idToken });
}
