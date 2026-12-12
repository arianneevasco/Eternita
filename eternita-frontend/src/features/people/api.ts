import { apiRequest } from "../../api/client";
import type { UserProfile } from "../account/api";

export interface CreateInviteInput {
  handle: string;
  name: string;
  canReportDeath?: boolean;
}

export interface Invite {
  inviteId: string;
  code: string;
  handle: string;
  name: string;
  canReportDeath: boolean;
  expiresAt: string;
}

export interface JoinInput {
  code: string;
  name: string;
}

export interface Person extends UserProfile {
  deceased?: boolean;
  canReportDeath?: boolean;
}

export interface UnregisterPersonResult {
  uid: string;
  unregistered: true;
  policyId?: string | null;
  policyText?: string;
  compiledFacts?: string[];
}

export function createInvite(
  idToken: string,
  input: CreateInviteInput
): Promise<Invite> {
  return apiRequest<Invite>("/invites", {
    method: "POST",
    idToken,
    body: input,
  });
}

export function joinWithInvite(
  idToken: string,
  input: JoinInput
): Promise<UserProfile> {
  return apiRequest<UserProfile | { error: string }>("/auth/join", {
    method: "POST",
    idToken,
    body: input,
  }).then((result) => {
    if ("error" in result) throw new Error(result.error);
    return result;
  });
}

export function listPeople(idToken: string): Promise<{ people: Person[] }> {
  return apiRequest<{ people: Person[] }>("/people", { idToken });
}

export function setDeathReporter(
  idToken: string,
  personUid: string,
  enabled: boolean,
): Promise<{ uid: string; canReportDeath: boolean }> {
  return apiRequest<{ uid: string; canReportDeath: boolean }>(
    `/people/${encodeURIComponent(personUid)}/death-reporter`,
    { method: "PATCH", idToken, body: { enabled } },
  );
}

export function unregisterTrustedPerson(
  idToken: string,
  personUid: string,
): Promise<UnregisterPersonResult> {
  return apiRequest<UnregisterPersonResult>(`/people/${encodeURIComponent(personUid)}`, {
    method: "DELETE",
    idToken,
  });
}
