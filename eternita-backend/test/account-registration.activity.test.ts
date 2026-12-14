import { describe, expect, it, jest } from "@jest/globals";

const writes: Array<{ reference: any; data: any }> = [];
const createUser = jest.fn(async () => ({ uid: "owner-uid" }));
const deleteUser = jest.fn(async (_uid: string) => undefined);
let failTransaction = false;

jest.mock("@nestjs/common", () => {
  const decorator = () => () => undefined;
  class TestException extends Error {}
  return {
    BadRequestException: TestException, ConflictException: TestException,
    ForbiddenException: TestException, NotFoundException: TestException,
    Injectable: decorator, Controller: decorator, Get: decorator, Patch: decorator,
    Post: decorator, Req: decorator, Body: decorator, UseGuards: decorator,
  };
});
jest.mock("@nestjs/swagger", () => {
  const decorator = () => () => undefined;
  return { ApiBadRequestResponse: decorator, ApiBearerAuth: decorator, ApiBody: decorator,
    ApiCreatedResponse: decorator, ApiForbiddenResponse: decorator, ApiNotFoundResponse: decorator,
    ApiOperation: decorator, ApiResponse: decorator, ApiTags: decorator, ApiUnauthorizedResponse: decorator,
    ApiProperty: decorator, ApiPropertyOptional: decorator };
});
jest.mock("../src/auth/require-roles.decorator", () => ({ RequireRoles: () => () => undefined }));
jest.mock("../src/auth/auth.guard", () => ({ AuthGuard: class {} }));
jest.mock("../src/config/firebase", () => ({
  initializeFirebase: jest.fn(),
  getDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        id,
        collection: (child: string) => ({ doc: () => ({ id: "activity-id", path: `${name}/${id}/${child}/activity-id` }) }),
      }),
    }),
    runTransaction: async (callback: any) => {
      const staged: Array<{ reference: any; data: any }> = [];
      const result = await callback({ create: (reference: any, data: any) => staged.push({ reference, data }) });
      if (failTransaction) throw new Error("transaction failure");
      writes.push(...staged);
      return result;
    },
  }),
}));
jest.mock("firebase-admin/auth", () => ({ getAuth: () => ({ createUser, deleteUser }) }));

import { AccountController } from "../src/account/account.controller";

describe("owner registration activity atomicity", () => {
  it("creates the profile and metadata-only activity in one transaction", async () => {
    writes.length = 0;
    failTransaction = false;
    const result = await new AccountController().registerOwner({
      email: "private@example.test", password: "DO_NOT_LOG_PASSWORD", displayName: "Private Name",
    } as any);
    expect(result).toMatchObject({ uid: "owner-uid", role: "owner" });
    expect(writes).toHaveLength(2);
    expect(writes.map(({ data }) => data.action).filter(Boolean)).toEqual(["registerOwner"]);
    expect(writes[1].data).toMatchObject({ action: "registerOwner", details: { ownerUid: "owner-uid" } });
    expect(JSON.stringify(writes[1])).not.toMatch(/private@example|DO_NOT_LOG_PASSWORD|Private Name/);
  });

  it("rolls back both Firestore records and removes Auth user when transaction fails", async () => {
    writes.length = 0;
    failTransaction = true;
    await expect(new AccountController().registerOwner({
      email: "private@example.test", password: "DO_NOT_LOG_PASSWORD", displayName: "Private Name",
    } as any)).rejects.toThrow("transaction failure");
    expect(writes).toHaveLength(0);
    expect(deleteUser).toHaveBeenCalledWith("owner-uid");
    failTransaction = false;
  });
});
