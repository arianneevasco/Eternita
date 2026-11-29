import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../src/config/firebase", () => ({ getDb: jest.fn() }));
jest.mock("@nestjs/common", () => ({
  Injectable: () => () => undefined,
  ForbiddenException: class ForbiddenException extends Error { status = 403; },
  NotFoundException: class NotFoundException extends Error { status = 404; },
}));

import { getDb } from "../src/config/firebase";
import { RoleGuard, REQUIRED_ROLES } from "../src/auth/role.guard";

describe("RoleGuard", () => {
  const getProfile = jest.fn();
  const document = { get: getProfile };
  const collection = { doc: jest.fn(() => document) };
  const db = { collection: jest.fn(() => collection) };
  const handler = function testHandler() {};
  beforeEach(() => {
    jest.clearAllMocks();
    (getDb as jest.Mock).mockReturnValue(db);
  });

  function context(uid = "user-1") {
    return {
      getHandler: () => handler,
      getClass: () => "controller",
      switchToHttp: () => ({ getRequest: () => ({ uid }) }),
    } as any;
  }

  it("allows a profile with a required role", async () => {
    (getProfile as any).mockResolvedValue({ exists: true, data: () => ({ role: "owner" }) });

    Reflect.defineMetadata(REQUIRED_ROLES, ["owner"], handler);
    await expect(new RoleGuard().canActivate(context())).resolves.toBe(true);
    expect(Reflect.getMetadata(REQUIRED_ROLES, handler)).toEqual(["owner"]);
  });

  it("rejects a profile with the wrong role", async () => {
    (getProfile as any).mockResolvedValue({ exists: true, data: () => ({ role: "owner" }) });
    Reflect.defineMetadata(REQUIRED_ROLES, ["recipient"], handler);

    await expect(new RoleGuard().canActivate(context())).rejects.toMatchObject({ status: 403 });
  });

  it("returns not found when the authenticated account has no profile", async () => {
    (getProfile as any).mockResolvedValue({ exists: false, data: () => undefined });
    Reflect.defineMetadata(REQUIRED_ROLES, ["owner"], handler);

    await expect(new RoleGuard().canActivate(context())).rejects.toMatchObject({ status: 404 });
  });
});
