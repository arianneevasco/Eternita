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

export class InviteJoinError extends Error {
  constructor(
    public readonly reason: "invalid" | "expired" | "duplicate" | "unavailable",
    message: string,
  ) {
    super(message);
    this.name = "InviteJoinError";
  }
}

export interface Person extends UserProfile {
  deceased?: boolean;
  canReportDeath?: boolean;
  canViewBucketList?: boolean;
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
    if ("error" in result) {
      const message = result.error;
      const reason = /expired/i.test(message)
        ? "expired"
        : /already has an alaala profile/i.test(message)
          ? "duplicate"
          : /no longer available/i.test(message)
            ? "unavailable"
            : "invalid";
      throw new InviteJoinError(reason, reason === "expired"
        ? "This invitation code has expired. Ask the owner for a new code."
        : reason === "duplicate"
          ? "This account already has an Alaala profile. Sign in with an unlinked recipient account."
          : reason === "unavailable"
            ? "This invitation is no longer available. Ask the owner to create a new invitation."
            : "This invitation code is invalid or has already been used.");
    }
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

export function setBucketListAccess(
  idToken: string,
  personUid: string,
  enabled: boolean,
): Promise<{ uid: string; canViewBucketList: boolean }> {
  return apiRequest<{ uid: string; canViewBucketList: boolean }>(
    `/people/${encodeURIComponent(personUid)}/bucket-list-access`,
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
