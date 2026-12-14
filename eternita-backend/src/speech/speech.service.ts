import { BadRequestException, Injectable, InternalServerErrorException, Logger } from "@nestjs/common";
import { GeminiService } from "../ai/gemini.service";
import { GeminiServiceError } from "../ai/gemini-runtime";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { ALLOWED_AUDIO_TYPES, transcriptResultSchema, type TranscriptResult } from "./dto";

@Injectable()
export class SpeechService {
  private readonly logger = new Logger(SpeechService.name);

  constructor(private readonly gemini: GeminiService) {}

  async transcribe(file?: { buffer: Buffer; mimetype: string }): Promise<TranscriptResult> {
    if (!file?.buffer?.length) throw new BadRequestException(CLIENT_MESSAGES.INVALID_REQUEST);
    const mimeType = file.mimetype.split(";")[0].trim().toLowerCase();
    if (!ALLOWED_AUDIO_TYPES.includes(mimeType)) {
      throw new BadRequestException(CLIENT_MESSAGES.INVALID_REQUEST);
    }

    try {
      const raw = await this.gemini.transcribeAudio(file.buffer, mimeType);
      return transcriptResultSchema.parse(JSON.parse(raw));
    } catch (error) {
      const diagnostic = error instanceof GeminiServiceError
        ? {
          code: error.code,
          category: error.diagnosticCategory,
          httpStatus: error.diagnostic?.httpStatus,
        }
        : {
          code: "SPEECH_TRANSCRIPTION_FAILED",
          category: "response_processing_error",
        };
      this.logger.warn(JSON.stringify(diagnostic));
      throw new InternalServerErrorException(CLIENT_MESSAGES.INTERNAL_ERROR);
    }
  }
}