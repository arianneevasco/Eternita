import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { AuthModule } from "../auth/auth.module";
import { SpeechController } from "./speech.controller";
import { SpeechService } from "./speech.service";

@Module({
  imports: [AuthModule, AiModule],
  controllers: [SpeechController],
  providers: [SpeechService],
})
export class SpeechModule {}
