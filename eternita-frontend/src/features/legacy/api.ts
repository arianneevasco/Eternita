import { apiRequest } from "../../api/client";

export type LetterOfWishes = {
  itemId: string;
  itemType?: "LETTEROFWISHES";
  title: string;
  content: string;
  releaseDate?: string;
  recipientIds: string[];
  isDraft?: boolean;
  disclaimer: string;
  disclaimerVersion: string;
};

export type FinalWishes = {
  itemId: string;
  itemType: "FINALWISHES";
  title: string;
  content: string;
  recipientIds: string[];
  isDraft?: boolean;
  disclaimer: string;
  disclaimerVersion: string;
};

export type RecipientLetterOfWishes = {
  itemId: string;
  itemType?: "LETTEROFWISHES";
  title: string;
  content: string;
  releaseDate: string | null;
  disclaimer: string;
  disclaimerVersion: string;
};

export type RecipientFinalWishes = {
  itemId: string;
  itemType: "FINALWISHES";
  title: string;
  content: string;
  disclaimer: string;
  disclaimerVersion: string;
};

export function listLettersOfWishes(idToken: string) {
  return apiRequest<LetterOfWishes[]>("/legacy/items/letters-of-wishes", { idToken });
}

export function listRecipientLettersOfWishes(idToken: string, ownerUid: string) {
  return apiRequest<RecipientLetterOfWishes[]>(
    `/legacy/items/letters-of-wishes/for-owner/${encodeURIComponent(ownerUid)}`,
    { idToken },
  );
}

export function createLetterOfWishes(
  idToken: string,
  input: Pick<LetterOfWishes, "title" | "content" | "recipientIds"> & {
    releaseDate?: string;
    people?: string[];
    tags?: string[];
  },
) {
  return apiRequest<LetterOfWishes>("/legacy/items/letters-of-wishes", {
    method: "POST",
    idToken,
    body: input,
  });
}

export function listFinalWishes(idToken: string) {
  return apiRequest<FinalWishes[]>("/legacy/items/final-wishes", { idToken });
}

export function listRecipientFinalWishes(idToken: string, ownerUid: string) {
  return apiRequest<RecipientFinalWishes[]>(
    `/legacy/items/final-wishes/for-owner/${encodeURIComponent(ownerUid)}`,
    { idToken },
  );
}

export function createFinalWishes(
  idToken: string,
  input: Pick<FinalWishes, "title" | "content" | "recipientIds"> & {
    people?: string[];
    tags?: string[];
  },
) {
  return apiRequest<FinalWishes>("/legacy/items/final-wishes", {
    method: "POST",
    idToken,
    body: input,
  });
}

export function publishFinalWishes(idToken: string, itemId: string, disclaimerVersion: string) {
  return apiRequest<FinalWishes>(`/legacy/items/final-wishes/${encodeURIComponent(itemId)}/publish`, {
    method: "POST",
    idToken,
    body: { acknowledged: true, disclaimerVersion },
  });
}

export function publishLetterOfWishes(idToken: string, itemId: string, disclaimerVersion: string) {
  return apiRequest<LetterOfWishes>(`/legacy/items/letters-of-wishes/${encodeURIComponent(itemId)}/publish`, {
    method: "POST",
    idToken,
    body: { acknowledged: true, disclaimerVersion },
  });
}

export function freezeActivePolicy(idToken: string, policyId: string) {
  return apiRequest<{ policyId: string; status: string }>(`/policies/${encodeURIComponent(policyId)}/freeze`, {
    method: "POST",
    idToken,
  });
}

export function getDeathTriggerStatus(idToken: string): Promise<{
  state: "none" | "pending" | "confirmed";
  triggerDate: string | null;
  confirmAfter: string | null;
}> {
  return apiRequest<{
    state: "none" | "pending" | "confirmed";
    triggerDate: string | null;
    confirmAfter: string | null;
  }>("/auth/death-trigger", { idToken });
}

export function submitSimulatedDeathReport(idToken: string, ownerUid: string) {
  return apiRequest<{ reportId: string; status: "pending"; confirmAfter: string }>("/legacy/death-reports", {
    method: "POST",
    idToken,
    body: { ownerUid },
  });
}
