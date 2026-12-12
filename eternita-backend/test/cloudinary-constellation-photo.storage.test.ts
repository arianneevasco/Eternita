import { afterEach, describe, expect, it, jest } from "@jest/globals";

const mockUploadStream = { on: jest.fn(), end: jest.fn() };
const mockCloudinary = {
  config: jest.fn(),
  url: jest.fn(),
  uploader: {
    destroy: jest.fn(async (_publicId: string, _options: Record<string, unknown>) => ({ result: "ok" })),
    upload_stream: jest.fn((
      _options: Record<string, unknown>,
      callback: (error?: Error, result?: object) => void,
    ) => {
      callback(undefined, {});
      return mockUploadStream;
    }),
  },
};

jest.mock("@nestjs/common", () => {
  class TestException extends Error {}
  return {
    Injectable: () => () => undefined,
    Logger: class {
      error() {}
    },
    ServiceUnavailableException: TestException,
  };
});
jest.mock("cloudinary", () => ({ v2: mockCloudinary }));

import { CloudinaryConstellationPhotoStorage } from "../src/storage/cloudinary-constellation-photo.storage";

describe("CloudinaryConstellationPhotoStorage", () => {
  const originalEnvironment = {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  };

  afterEach(() => {
    if (originalEnvironment.cloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = originalEnvironment.cloudName;
    if (originalEnvironment.apiKey === undefined) delete process.env.CLOUDINARY_API_KEY;
    else process.env.CLOUDINARY_API_KEY = originalEnvironment.apiKey;
    if (originalEnvironment.apiSecret === undefined) delete process.env.CLOUDINARY_API_SECRET;
    else process.env.CLOUDINARY_API_SECRET = originalEnvironment.apiSecret;
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it("uploads photos with Cloudinary authenticated delivery", async () => {
    process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
    process.env.CLOUDINARY_API_KEY = "test-key";
    process.env.CLOUDINARY_API_SECRET = "test-secret";
    const storage = new CloudinaryConstellationPhotoStorage();

    await storage.upload("users/owner/constellation/entry", Buffer.from("photo"), "image/jpeg");

    expect(mockCloudinary.uploader.upload_stream).toHaveBeenCalledWith(
      expect.objectContaining({
        public_id: "users/owner/constellation/entry",
        resource_type: "image",
        type: "authenticated",
        headers: "X-Robots-Tag: noindex",
      }),
      expect.any(Function),
    );
    expect(mockUploadStream.end).toHaveBeenCalledWith(Buffer.from("photo"));
  });

  it("downloads from an internally signed authenticated URL and returns image bytes", async () => {
    process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
    process.env.CLOUDINARY_API_KEY = "test-key";
    process.env.CLOUDINARY_API_SECRET = "test-secret";
    mockCloudinary.url.mockReturnValue("https://cloudinary.example.test/signed");
    const fetch = jest.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(Buffer.from("photo"), {
        status: 200,
        headers: { "content-length": "5" },
      }),
    );
    const storage = new CloudinaryConstellationPhotoStorage();

    await expect(storage.download("users/owner/constellation/entry")).resolves.toEqual(Buffer.from("photo"));
    expect(mockCloudinary.url).toHaveBeenCalledWith(
      "users/owner/constellation/entry",
      expect.objectContaining({
        type: "authenticated",
        sign_url: true,
        secure: true,
      }),
    );
    expect(fetch).toHaveBeenCalledWith(
      "https://cloudinary.example.test/signed",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("deletes only the authenticated image asset", async () => {
    process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
    process.env.CLOUDINARY_API_KEY = "test-key";
    process.env.CLOUDINARY_API_SECRET = "test-secret";
    const storage = new CloudinaryConstellationPhotoStorage();

    await storage.remove("users/owner/constellation/entry");

    expect(mockCloudinary.uploader.destroy).toHaveBeenCalledWith(
      "users/owner/constellation/entry",
      {
        resource_type: "image",
        type: "authenticated",
        invalidate: true,
      },
    );
  });
});
