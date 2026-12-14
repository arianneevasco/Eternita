import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { getDb } from "../config/firebase";
import { BucketListController } from "./bucket-list.controller";
import { BucketListService } from "./bucket-list.service";

@Module({
  imports: [AuthModule],
  controllers: [BucketListController],
  providers: [{ provide: BucketListService, useFactory: () => new BucketListService(getDb()) }],
})
export class BucketListModule {}
