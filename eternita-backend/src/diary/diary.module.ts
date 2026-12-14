import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DiaryController } from "./diary.controller";
import { DiaryService } from "./diary.service";
import { HashChainService } from "./hash-chain.service";
import { PolicyModule } from "../policy/policy.module";
import { LegacyModule } from "../legacy/legacy.module";
import { LETTER_RELEASE_CLOCK } from "./letter-release-date";
import { chainIntegrityProvider } from "./chain-integrity";

@Module({
  imports: [AuthModule, PolicyModule, LegacyModule],
  controllers: [DiaryController],
  providers: [
    DiaryService,
    chainIntegrityProvider,
    HashChainService,
    { provide: LETTER_RELEASE_CLOCK, useValue: () => new Date() },
  ],
  exports: [DiaryService],
})
export class DiaryModule {}
