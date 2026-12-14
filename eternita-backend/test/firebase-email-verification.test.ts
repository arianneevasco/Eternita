import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockVerifyIdToken = jest.fn(async (_token: string, _checkRevoked: boolean) => ({
  uid: "test-uid",
  email_verified: true,
}));

jest.mock("@nestjs/common", () => ({
  Injectable: () => () => undefined,
  UnauthorizedException: class UnauthorizedException extends Error {},
}));
jest.mock("firebase-admin/auth", () => ({
  getAuth: () => ({ verifyIdToken: mockVerifyIdToken }),
}));
jest.mock("../src/config/firebase", () => ({
  initializeFirebase: jest.fn(),
}));

import { FirebaseAuthService } from "../src/auth/firebase-auth.service";

describe("Firebase email verification", () => {
  const service = new FirebaseAuthService();

  beforeEach(() => {
    mockVerifyIdToken.mockReset();
  });

  it("accepts verified tokens for protected API requests", async () => {
    mockVerifyIdToken.mockResolvedValue({ uid: "verified-uid", email_verified: true });

    await expect(service.verifyIdToken("Bearer verified-token")).resolves.toBe("verified-uid");
  });

  it("rejects unverified tokens for protected API requests", async () => {
    mockVerifyIdToken.mockResolvedValue({ uid: "unverified-uid", email_verified: false });

    await expect(service.verifyIdToken("Bearer unverified-token")).rejects.toThrow();
  });

  it("allows an unverified token only when the caller opts in for invite joining", async () => {
    mockVerifyIdToken.mockResolvedValue({ uid: "recipient-uid", email_verified: false });

    await expect(service.verifyIdToken("Bearer recipient-token", true)).resolves.toBe("recipient-uid");
  });
});
