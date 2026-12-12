import { apiRequest } from "../../api/client";

export type LetterOfWishes = {
  itemId: string;
  title: string;
  content: string;
  releaseDate?: string;
  recipientIds: string[];
  isDraft?: boolean;
  disclaimer: string;
  disclaimerVersion: string;
};

export type RecipientLetterOfWishes = {
  itemId: string;
  title: string;
  content: string;
  releaseDate: string | null;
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

export function submitSimulatedDeathReport(idToken: string, ownerUid: string) {
  return apiRequest<{ reportId: string; status: "pending"; confirmAfter: string }>("/legacy/death-reports", {
    method: "POST",
    idToken,
    body: { ownerUid },
  });
}
