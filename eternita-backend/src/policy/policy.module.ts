import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PolicyController } from "./policy.controller";
import { PolicyStorageService } from "./policy-storage.service";
import { PolicyEvaluationService } from "./policy-evaluation.service";
import { LETTER_RELEASE_CLOCK } from "../diary/letter-release-date";

@Module({
  imports: [AuthModule],
  controllers: [PolicyController],
  providers: [
    PolicyStorageService,
    PolicyEvaluationService,
    { provide: LETTER_RELEASE_CLOCK, useValue: () => new Date() },
  ],
  exports: [PolicyStorageService, PolicyEvaluationService, LETTER_RELEASE_CLOCK]
})
export class PolicyModule {}
