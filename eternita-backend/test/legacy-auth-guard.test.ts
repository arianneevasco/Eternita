import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@nestjs/common", () => ({
  UnauthorizedException: class UnauthorizedException extends Error {},
  Injectable: () => () => undefined,
}));
jest.mock("../src/auth/firebase-auth.service", () => ({ FirebaseAuthService: class FirebaseAuthService {} }));

import { AuthGuard } from "../src/auth/auth.guard";
import { ALLOW_UNVERIFIED_EMAIL } from "../src/auth/allow-unverified-email.decorator";

describe("legacy route authentication boundary", () => {
  it("rejects unauthenticated requests", async () => {
    const verifyIdToken = jest.fn() as jest.Mock;
    (verifyIdToken as any).mockRejectedValue(new Error("Missing bearer token"));
    const guard = new AuthGuard({ verifyIdToken } as any);
    const context = {
      getHandler: () => ({}),
      switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }),
    } as any;

    await expect(guard.canActivate(context)).rejects.toThrow();
  });

  it("rejects invalid or expired bearer tokens", async () => {
    const verifyIdToken = jest.fn() as jest.Mock;
    (verifyIdToken as any).mockRejectedValue(new Error("Invalid or expired token"));
    const guard = new AuthGuard({ verifyIdToken } as any);
    const context = {
      getHandler: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ headers: { authorization: "Bearer invalid-token" } }),
      }),
    } as any;

    await expect(guard.canActivate(context)).rejects.toThrow();
    expect(verifyIdToken).toHaveBeenCalledWith("Bearer invalid-token");
  });

  it("allows an unverified token only for a route explicitly marked for email verification", async () => {
    const handler = {};
    Reflect.defineMetadata(ALLOW_UNVERIFIED_EMAIL, true, handler);
    const request = { headers: { authorization: "Bearer unverified-token" } };
    const verifyIdToken = jest.fn() as jest.Mock;
    (verifyIdToken as any).mockResolvedValue("recipient-uid");
    const guard = new AuthGuard({ verifyIdToken } as any);
    const context = {
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => request }),
    } as any;

    await expect(guard.canActivate(context)).resolves.toBe(true);

    expect(verifyIdToken).toHaveBeenCalledWith("Bearer unverified-token", true);
    expect(request).toHaveProperty("uid", "recipient-uid");
  });
});
