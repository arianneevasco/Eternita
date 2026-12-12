import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@nestjs/common", () => {
  class TestException extends Error {}
  return {
    BadRequestException: TestException,
    ConflictException: TestException,
    NotFoundException: TestException,
    Injectable: () => () => undefined,
  };
});

import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import {
  ConstellationPhotoService,
  MAX_CONSTELLATION_PHOTO_BYTES,
} from "../src/storage/constellation-photo.service";

function makeService({ published = true, existingPhoto }: { published?: boolean; existingPhoto?: Record<string, unknown> } = {}) {
  const entrySnapshot = { exists: published, data: () => ({ isDraft: false, isHidden: false }) };
  let photoData = existingPhoto;
  const metadataReference = {
    get: jest.fn(async () => ({
      exists: photoData !== undefined,
      data: () => photoData,
    })),
    set: jest.fn(async (value: Record<string, unknown>) => {
      photoData = value;
    }),
    delete: jest.fn(async () => {
      photoData = undefined;
    }),
  };
  const entryReference = { get: jest.fn(async () => entrySnapshot) };
  const userReference = {
    collection: (name: string) => ({
      doc: () => name === "entries" ? entryReference : metadataReference,
    }),
  };
  const db = { collection: () => ({ doc: () => userReference }) };
  const storage = {
    upload: jest.fn(async (_publicId: string, _buffer: Buffer, _contentType: string) => undefined),
    download: jest.fn(async (_publicId: string) => Buffer.from("photo")),
    remove: jest.fn(async (_publicId: string) => undefined),
  };
  return {
    service: new ConstellationPhotoService(db as never, storage),
    metadataReference,
    storage,
  };
}

describe("ConstellationPhotoService", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);

  it("stores an owner photo in Cloudinary and records only private asset metadata", async () => {
    const { service, metadataReference, storage } = makeService();
    const result = await service.upload("owner", "entry", { buffer: jpeg, mimetype: "image/jpeg" });

    expect(storage.upload).toHaveBeenCalledWith(
      "users/owner/constellation/entry",
      jpeg,
      "image/jpeg",
    );
    expect(metadataReference.set).toHaveBeenCalledWith(expect.objectContaining({
      provider: "cloudinary",
      publicId: "users/owner/constellation/entry",
      contentType: "image/jpeg",
    }));
    expect(result).toEqual({ entryId: "entry", hasPhoto: true });
  });

  it("requires a fresh upload for a photo reference from the previous Firebase provider", async () => {
    const { service } = makeService({
      existingPhoto: { objectPath: "users/owner/constellation/entry" },
    });
    await expect(service.get("owner", "entry")).rejects.toBeInstanceOf(ConflictException);
  });

  it("rejects mismatched, unsupported, or oversized images before writing them", async () => {
    const { service, storage } = makeService();
    await expect(service.upload("owner", "entry", { buffer: jpeg, mimetype: "image/png" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.upload("owner", "entry", {
      buffer: Buffer.alloc(MAX_CONSTELLATION_PHOTO_BYTES + 1),
      mimetype: "image/jpeg",
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("does not allow attaching photos to drafts or hidden entries", async () => {
    const { service, storage } = makeService({ published: false });
    await expect(service.upload("owner", "entry", { buffer: jpeg, mimetype: "image/jpeg" })).rejects.toBeInstanceOf(NotFoundException);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("returns image bytes only after verifying the owner's published entry", async () => {
    const { service, storage } = makeService({
      existingPhoto: {
        provider: "cloudinary",
        publicId: "users/owner/constellation/entry",
        contentType: "image/jpeg",
      },
    });

    await expect(service.getImage("owner", "entry")).resolves.toEqual({
      buffer: Buffer.from("photo"),
      contentType: "image/jpeg",
    });
    expect(storage.download).toHaveBeenCalledWith("users/owner/constellation/entry");
  });

  it("removes the Cloudinary asset and its metadata for the owner", async () => {
    const { service, metadataReference, storage } = makeService({
      existingPhoto: {
        provider: "cloudinary",
        publicId: "users/owner/constellation/entry",
        contentType: "image/jpeg",
      },
    });

    await expect(service.remove("owner", "entry")).resolves.toEqual({
      entryId: "entry",
      removed: true,
    });
    expect(storage.remove).toHaveBeenCalledWith("users/owner/constellation/entry");
    expect(metadataReference.delete).toHaveBeenCalled();
  });

  it("does not call Cloudinary when no photo is attached", async () => {
    const { service, metadataReference, storage } = makeService();

    await expect(service.remove("owner", "entry")).resolves.toEqual({
      entryId: "entry",
      removed: false,
    });
    expect(storage.remove).not.toHaveBeenCalled();
    expect(metadataReference.delete).not.toHaveBeenCalled();
  });
});
