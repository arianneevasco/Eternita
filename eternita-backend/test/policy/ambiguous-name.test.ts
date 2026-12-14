import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@nestjs/common", () => {
  const decorator = () => () => undefined;
  class TestException extends Error {}
  return {
    Inject: decorator,
    Injectable: decorator,
    Optional: decorator,
    BadRequestException: TestException,
    ConflictException: TestException,
    ForbiddenException: TestException,
    NotFoundException: TestException,
  };
});

const mockState: { db: any } = { db: undefined };
jest.mock("../../src/config/firebase", () => ({
  getDb: () => mockState.db,
}));

import { AmbiguousName } from "../../src/common/ambiguous-name";
import { PolicyStorageService } from "../../src/policy/policy-storage.service";

const policyText = "protocol recipient:\n  may read full of entries tagged family";

describe("AmbiguousName trigger", () => {
  it("throws when two related requesters share the handle", async () => {
    const profiles: Record<string, { handle: string }> = {
      u1: { handle: "recipient" },
      u2: { handle: "recipient" },
    };
    mockState.db = {
      collection: () => ({
        doc: (id: string) => ({
          collection: () => ({
            get: async () => ({
              docs: [
                { data: () => ({ requesterUid: "u1" }) },
                { data: () => ({ requesterUid: "u2" }) },
              ],
            }),
          }),
          get: async () => ({ exists: false, data: () => profiles[id] }),
        }),
      }),
    };

    await expect(
      new PolicyStorageService().getPolicyIdentityMap("owner", policyText),
    ).rejects.toBeInstanceOf(AmbiguousName);
  });

  it("throws when two registered users globally share the handle", async () => {
    mockState.db = {
      collection: () => ({
        doc: () => ({
          collection: () => ({ get: async () => ({ docs: [] }) }),
          get: async () => ({ exists: false, data: () => undefined }),
        }),
        where: () => ({
          limit: () => ({
            get: async () => ({ size: 2, docs: [{ id: "u1" }, { id: "u2" }] }),
          }),
        }),
      }),
    };

    await expect(
      new PolicyStorageService().getPolicyIdentityMap("owner", policyText),
    ).rejects.toBeInstanceOf(AmbiguousName);
  });
});
