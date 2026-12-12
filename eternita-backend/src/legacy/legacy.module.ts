import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { LegacyController } from "./legacy.controller";
import { LegacyService } from "./legacy.service";
import { DeathReportController } from "./death-report.controller";
import { DeathVerificationService } from "./death-verification.service";
import { getDb } from "../config/firebase";
import { PolicyModule } from "../policy/policy.module";
import { FinalWishesController, LegacyItemController } from "./legacy-item.controller";
import { LegacyItemService } from "./legacy-item.service";
import { PolicyEvaluationService } from "../policy/policy-evaluation.service";
import { LETTER_RELEASE_CLOCK } from "../diary/letter-release-date";

@Module({
  imports: [AuthModule, PolicyModule],
  controllers: [LegacyController, DeathReportController, LegacyItemController, FinalWishesController],
  providers: [
    { provide: LegacyService, useFactory: () => new LegacyService(getDb()) },
    { provide: DeathVerificationService, useFactory: () => new DeathVerificationService(getDb()) },
    { provide: LegacyItemService, useFactory: (policy: PolicyEvaluationService, legacy: LegacyService, clock: () => Date) => new LegacyItemService(policy, legacy, getDb(), clock), inject: [PolicyEvaluationService, LegacyService, LETTER_RELEASE_CLOCK] },
  ],
  exports: [LegacyService],
})
export class LegacyModule {}
