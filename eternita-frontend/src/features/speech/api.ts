import { apiRequest } from "../../api/client";

export interface TranscriptionResult {
  transcript: string;
  language: string;
}

export function transcribeDiaryAudio(
  idToken: string,
  audio: Blob,
  fileName = "diary-entry.webm",
): Promise<TranscriptionResult> {
  const form = new FormData();
  form.append("audio", audio, fileName);
  return apiRequest<TranscriptionResult>("/speech/transcribe", {
    method: "POST",
    idToken,
    body: form,
  });
}
