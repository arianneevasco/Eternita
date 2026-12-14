import { Module } from "@nestjs/common";
import { AuthGuard } from "./auth.guard";
import { FirebaseAuthService } from "./firebase-auth.service";
import { RoleGuard } from "./role.guard";

@Module({
  providers: [AuthGuard, FirebaseAuthService, RoleGuard],
  exports: [AuthGuard, FirebaseAuthService, RoleGuard],
})
export class AuthModule {}
