import { Injectable, UnauthorizedException } from "@nestjs/common";
import { getAuth } from "firebase-admin/auth";
import { initializeFirebase } from "../config/firebase";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";


@Injectable()
export class FirebaseAuthService {
  async verifyIdToken(
    authorizationHeader?: string,
    allowUnverifiedEmail = false,
  ): Promise<string> {
    if (!authorizationHeader?.startsWith("Bearer ")) {
      throw new UnauthorizedException(CLIENT_MESSAGES.MISSING_BEARER_TOKEN);
    }

    const idToken = authorizationHeader
      .slice("Bearer ".length)
      .trim();

    let uid: string;
    let emailVerified = false;
    try {
      initializeFirebase();
      const decoded = await getAuth().verifyIdToken(idToken, true);
      uid = decoded.uid;
      emailVerified = decoded.email_verified === true;
    } catch {
      throw new UnauthorizedException(CLIENT_MESSAGES.INVALID_OR_EXPIRED_TOKEN);
    }

    if (!allowUnverifiedEmail && !emailVerified) {
      throw new UnauthorizedException(CLIENT_MESSAGES.UNAUTHORIZED);
    }

    return uid;
  }
}
