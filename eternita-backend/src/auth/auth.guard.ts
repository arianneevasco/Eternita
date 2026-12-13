import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ALLOW_UNVERIFIED_EMAIL } from "./allow-unverified-email.decorator";
import { FirebaseAuthService } from "./firebase-auth.service";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly firebaseAuth: FirebaseAuthService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const header = request.headers.authorization;
    const handler = context.getHandler();
    const allowUnverifiedEmail = handler
      ? Reflect.getMetadata(ALLOW_UNVERIFIED_EMAIL, handler) === true
      : false;

    try {
      request.uid = allowUnverifiedEmail
        ? await this.firebaseAuth.verifyIdToken(header, true)
        : await this.firebaseAuth.verifyIdToken(header);
      return true;
    } catch {
      throw new UnauthorizedException();
    }
  }
}