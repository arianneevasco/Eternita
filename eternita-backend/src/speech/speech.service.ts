import { BadRequestException, Injectable, InternalServerErrorException } from "@nestjs/common";
import { GeminiService } from "../ai/gemini.service";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { ALLOWED_AUDIO_TYPES, transcriptResultSchema, type TranscriptResult } from "./dto";

@Injectable()
export class SpeechService {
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
    } catch {
      throw new InternalServerErrorException(CLIENT_MESSAGES.INTERNAL_ERROR);
    }
  }
}