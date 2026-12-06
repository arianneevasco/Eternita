import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PolicyModule } from "../policy/policy.module";
import { AiController } from "./ai.controller";
import { AiUseLogService } from "./ai-use-log.service";
import { CitationService } from "./citation.service";
import { ContextFilterService } from "./context-filter.service";
import { GeminiService } from "./gemini.service";
import { LegacyModule } from "../legacy/legacy.module";
import { MemorySummaryController } from "./memory-summary.controller";
import { MemorySummaryService } from "./memory-summary.service";
import { chainIntegrityProvider } from "../diary/chain-integrity";

@Module({
  imports: [AuthModule, PolicyModule, LegacyModule],
  controllers: [AiController, MemorySummaryController],
  providers: [
    AiUseLogService,
    CitationService,
    ContextFilterService,
    GeminiService,
    MemorySummaryService,
    chainIntegrityProvider,
  ],
})
export class AiModule {}
