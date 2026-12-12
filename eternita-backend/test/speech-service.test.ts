import { InternalServerErrorException, Logger } from "@nestjs/common";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { GeminiService } from "../src/ai/gemini.service";
import { GeminiServiceError } from "../src/ai/gemini-runtime";
import { SpeechService } from "../src/speech/speech.service";

describe("SpeechService", () => {
  const gemini = new GeminiService();
  const transcribeAudio = jest.spyOn(gemini, "transcribeAudio");
  const service = new SpeechService(gemini);

  beforeEach(() => {
    transcribeAudio.mockReset();
  });

  it("logs safe Gemini diagnostics without exposing provider details", async () => {
    const secret = "test-api-key-secret";
    const transcript = "private speech transcript";
    transcribeAudio.mockRejectedValue(new GeminiServiceError(
      "GEMINI_TIMEOUT",
      "network_or_timeout",
      {
        category: "network_or_timeout",
        httpStatus: 503,
        redactedMessage: `${secret} ${transcript}`,
        modelId: "gemini-3.8-flash",
        requestPhase: "after_network",
      },
    ));
    const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);

    try {
      await expect(service.transcribe({
        buffer: Buffer.from("audio"),
        mimetype: "audio/mp4",
      })).rejects.toBeInstanceOf(InternalServerErrorException);

      expect(warn).toHaveBeenCalledTimes(1);
      const logged = String(warn.mock.calls[0][0]);
      expect(logged).toContain('"code":"GEMINI_TIMEOUT"');
      expect(logged).toContain('"category":"network_or_timeout"');
      expect(logged).toContain('"httpStatus":503');
      expect(logged).not.toContain(secret);
      expect(logged).not.toContain(transcript);
    } finally {
      warn.mockRestore();
    }
  });
});
