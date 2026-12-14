import { Controller, Post, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AuthGuard } from "../auth/auth.guard";
import { RequireRoles } from "../auth/require-roles.decorator";
import { MAX_AUDIO_BYTES } from "./dto";
import { SpeechService } from "./speech.service";

@Controller("speech")
@UseGuards(AuthGuard)
@ApiTags("Speech")
@ApiBearerAuth()
export class SpeechController {
  constructor(private readonly speech: SpeechService) {}

  @Post("transcribe")
  @RequireRoles("owner")
  @UseInterceptors(FileInterceptor("audio", { limits: { fileSize: MAX_AUDIO_BYTES, files: 1 } }))
  transcribe(@UploadedFile() file?: Parameters<SpeechService["transcribe"]>[0]) {
    return this.speech.transcribe(file);
  }
}