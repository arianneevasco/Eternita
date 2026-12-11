import { apiRequest } from "../../api/client";

export interface TranscriptionResult {
  transcript: string;
  language: string;
}

export function transcribeDiaryAudio(
  idToken: string,
  audio: Blob,
): Promise<TranscriptionResult> {
  const form = new FormData();
  form.append("audio", audio, "diary-entry.webm");
  return apiRequest<TranscriptionResult>("/speech/transcribe", {
    method: "POST",
    idToken,
    body: form,
  });
}
