import { Module } from "@nestjs/common";
import { HealthController } from "./health/health.controller";
import { AccountController } from "./account/account.controller";
import { AuthModule } from "./auth/auth.module";
import { PeopleController } from "./people/people.controller";
import { DiaryModule } from "./diary/diary.module";
import { PolicyModule } from "./policy/policy.module";
import { AiModule } from "./ai/ai.module";
import { LegacyModule } from "./legacy/legacy.module";
import { ActivityModule } from "./activity/activity.module";
import { BucketListModule } from "./bucket-list/bucket-list.module";


@Module({
  imports: [AuthModule, DiaryModule, PolicyModule, AiModule, LegacyModule, ActivityModule, BucketListModule],
  controllers: [HealthController, AccountController, PeopleController],
})
export class AppModule {}
