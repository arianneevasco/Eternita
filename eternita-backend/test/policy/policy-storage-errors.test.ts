import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@nestjs/common", () => ({
  Injectable: () => (t: any) => t,
  BadRequestException: class extends Error {},
  ConflictException: class extends Error {},
  NotFoundException: class extends Error {},
}));
jest.mock("../../src/config/firebase", () => ({
  getDb: () => ({
    collection: () => mockQ,
    runTransaction: (fn: any) => fn(mockTx),
  }),
}));
jest.mock("../../src/policy/parser", () => ({ parsePolicy: jest.fn() }));
jest.mock("../../src/policy/compiler", () => ({ compilePolicy: jest.fn() }));

import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { AmbiguousName } from "../../src/common/ambiguous-name";
import { compilePolicy } from "../../src/policy/compiler";
import { PolicyStorageService } from "../../src/policy/policy-storage.service";
import { parsePolicy } from "../../src/policy/parser";

const mockQ: any = {};
for (const m of ["doc", "collection", "where", "orderBy", "limit"]) mockQ[m] = jest.fn(() => mockQ);
mockQ.get = jest.fn();
mockQ.update = jest.fn();
const mockTx: any = { get: jest.fn(), update: jest.fn(), create: jest.fn() };

const empty = { empty: true, docs: [], exists: false, size: 0 };
const parse: any = parsePolicy;

beforeEach(() => {
  mockQ.get.mockReset();
  mockQ.update.mockReset();
  mockTx.get.mockReset();
  mockTx.update.mockReset();
  mockTx.create.mockReset();
  parse.mockReset();
});

describe("policy lookups", () => {
  it("returns null when there is no active policy", async () => {
    mockQ.get.mockResolvedValue(empty);
    expect(await new PolicyStorageService().getActivePolicy("alice")).toBeNull();
  });

  it("returns the active policy with its id", async () => {
    mockQ.get.mockResolvedValue({ empty: false, docs: [{ id: "p1", data: () => ({ status: "active" }) }] });
    expect(await new PolicyStorageService().getActivePolicy("alice"))
      .toEqual({ policyId: "p1", status: "active" });
  });

  it("returns null when there is no frozen policy", async () => {
    mockQ.get.mockResolvedValue(empty);
    expect(await new PolicyStorageService().getLatestFrozenPolicy("alice")).toBeNull();
  });

  it("returns the latest frozen policy", async () => {
    mockQ.get.mockResolvedValue({ empty: false, docs: [{ id: "p2", data: () => ({ status: "frozen" }) }] });
    expect(await new PolicyStorageService().getLatestFrozenPolicy("alice"))
      .toEqual({ policyId: "p2", status: "frozen" });
  });
});

describe("freezePolicy", () => {
  it("throws NotFound for a missing policy", async () => {
    mockTx.get
      .mockResolvedValueOnce({ data: () => ({ deceased: false }) })
      .mockResolvedValueOnce({ exists: false });
    await expect(new PolicyStorageService().freezePolicy("alice", "p1"))
      .rejects.toBeInstanceOf(NotFoundException);
    expect(mockQ.update).not.toHaveBeenCalled();
  });

  it("freezes an existing policy", async () => {
    mockTx.get
      .mockResolvedValueOnce({ data: () => ({ deceased: false }) })
      .mockResolvedValueOnce({ exists: true });
    expect(await new PolicyStorageService().freezePolicy("alice", "p1"))
      .toEqual({ policyId: "p1", status: "frozen" });
    expect(mockTx.update.mock.calls[0][1].status).toBe("frozen");
    expect(mockTx.create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: "policyFrozen", details: { policyId: "p1", status: "frozen" },
    }));
  });
});

describe("getPolicyIdentityMap", () => {
  const program = { protocols: [{ name: "ghost", statements: [] }] };

  it("rejects an unknown person", async () => {
    parse.mockReturnValue(program);
    mockQ.get.mockResolvedValue(empty);
    await expect(new PolicyStorageService().getPolicyIdentityMap("alice", "x"))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects an ambiguous global handle", async () => {
    parse.mockReturnValue(program);
    mockQ.get
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce({ exists: false })
      .mockResolvedValueOnce({ size: 2, docs: [{ id: "u1" }, { id: "u2" }] });
    await expect(new PolicyStorageService().getPolicyIdentityMap("alice", "x"))
      .rejects.toBeInstanceOf(AmbiguousName);
  });

  it("resolves a direct uid", async () => {
    parse.mockReturnValue(program);
    mockQ.get
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce({ exists: true });
    expect(await new PolicyStorageService().getPolicyIdentityMap("alice", "x"))
      .toEqual({ ghost: "ghost" });
  });

  it("resolves a unique global handle", async () => {
    parse.mockReturnValue(program);
    mockQ.get
      .mockResolvedValueOnce(empty)
      .mockResolvedValueOnce({ exists: false })
      .mockResolvedValueOnce({ size: 1, docs: [{ id: "u9" }] });
    expect(await new PolicyStorageService().getPolicyIdentityMap("alice", "x"))
      .toEqual({ ghost: "u9" });
  });
});

describe("savePolicy", () => {
  const svc = () => {
    const s = new PolicyStorageService();
    (s as any).getPolicyIdentityMap = jest.fn(async () => ({}));
    return s;
  };

  beforeEach(() => {
    mockTx.get.mockReset();
    mockTx.update.mockReset();
    mockTx.create.mockReset();
    mockQ.doc.mockImplementation(() => mockQ);
    mockQ.id = "newPolicy";
    mockQ.parent = { where: jest.fn(() => "activeQuery") };
    mockQ.get.mockResolvedValue({ docs: [{ id: "e1", data: () => ({ people: ["bob"] }) }] });
    (compilePolicy as any).mockReturnValue({ facts: ["f."], releases: [] });
  });

  it("rejects changes after the death trigger", async () => {
    mockTx.get.mockResolvedValueOnce({ data: () => ({ deceased: true }) });
    await expect(svc().savePolicy("alice", "text")).rejects.toBeInstanceOf(ConflictException);
    expect(mockTx.create).not.toHaveBeenCalled();
    expect(mockTx.update).not.toHaveBeenCalled();
  });

  it("supersedes active policies and creates the new one", async () => {
    const oldRef = { path: "old" };
    mockTx.get
      .mockResolvedValueOnce({ data: () => ({ deceased: false }) })
      .mockResolvedValueOnce({ docs: [{ id: "old", ref: oldRef }] });
    const result = await svc().savePolicy("alice", "text");
    expect(mockTx.update).toHaveBeenCalledWith(oldRef, expect.objectContaining({ status: "superseded" }));
    expect(mockTx.create).toHaveBeenCalledTimes(2);
    expect(mockTx.create.mock.calls[1][1]).toMatchObject({
      action: "policyCreated",
      details: { policyId: "newPolicy", version: 1, status: "active", supersededPolicyIds: ["old"] },
    });
    expect(JSON.stringify(mockTx.create.mock.calls[1][1])).not.toMatch(/policyText|compiledFacts|secret/);
    expect(result).toMatchObject({ policyId: "newPolicy", status: "active", version: 1, compiledFacts: ["f."] });
  });
});
