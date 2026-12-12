import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { v2 as cloudinary } from "cloudinary";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { MAX_CONSTELLATION_PHOTO_BYTES, type ConstellationPhotoStorage } from "./constellation-photo.service";

@Injectable()
export class CloudinaryConstellationPhotoStorage implements ConstellationPhotoStorage {
  private readonly logger = new Logger(CloudinaryConstellationPhotoStorage.name);

  async upload(publicId: string, buffer: Buffer, contentType: string): Promise<void> {
    const client = this.getClient();
    await new Promise<void>((resolve, reject) => {
      let failureReported = false;
      const fail = (error?: unknown) => {
        if (!failureReported) {
          this.logProviderFailure("upload", error);
          failureReported = true;
        }
        reject(new ServiceUnavailableException(CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE));
      };
      const uploadStream = client.uploader.upload_stream({
        public_id: publicId,
        resource_type: "image",
        type: "authenticated",
        overwrite: true,
        invalidate: true,
        headers: "X-Robots-Tag: noindex",
        context: `content_type=${contentType}`,
      }, (error, result) => {
        if (error || !result) {
          fail(error);
          return;
        }
        resolve();
      });
      uploadStream.on("error", fail);
      uploadStream.end(buffer);
    });
  }

  async download(publicId: string): Promise<Buffer> {
    const client = this.getClient();
    const signedUrl = client.url(publicId, {
      resource_type: "image",
      type: "authenticated",
      sign_url: true,
      secure: true,
    });

    let response: Response;
    try {
      response = await fetch(signedUrl, { signal: AbortSignal.timeout(15_000) });
    } catch (error) {
      this.logProviderFailure("image download", error);
      throw new ServiceUnavailableException(CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE);
    }
    if (!response.ok) {
      this.logger.error(`Cloudinary image download failed (HTTP ${response.status}).`);
      throw new ServiceUnavailableException(CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE);
    }

    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_CONSTELLATION_PHOTO_BYTES) {
      throw new ServiceUnavailableException(CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE);
    }
    let buffer: Buffer;
    try {
      buffer = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      this.logProviderFailure("image download", error);
      throw new ServiceUnavailableException(CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE);
    }
    if (buffer.length > MAX_CONSTELLATION_PHOTO_BYTES) {
      throw new ServiceUnavailableException(CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE);
    }
    return buffer;
  }

  async remove(publicId: string): Promise<void> {
    let result: { result?: string };
    try {
      result = await this.getClient().uploader.destroy(publicId, {
        resource_type: "image",
        type: "authenticated",
        invalidate: true,
      });
    } catch (error) {
      this.logProviderFailure("image removal", error);
      throw new ServiceUnavailableException(CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE);
    }
    if (result.result !== "ok" && result.result !== "not found") {
      this.logger.error("Cloudinary image removal failed.");
      throw new ServiceUnavailableException(CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE);
    }
  }

  private getClient() {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
    const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
    if (!cloudName || !apiKey || !apiSecret) {
      this.logger.error("Cloudinary configuration is incomplete; check CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.");
      throw new ServiceUnavailableException(CLIENT_MESSAGES.PHOTO_STORAGE_UNAVAILABLE);
    }
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
    return cloudinary;
  }

  private logProviderFailure(operation: string, error: unknown) {
    const httpCode = error && typeof error === "object" && "http_code" in error
      ? error.http_code
      : undefined;
    const identifier = typeof httpCode === "number"
      ? `HTTP ${httpCode}`
      : error instanceof Error
        ? error.name
        : "unknown error";
    this.logger.error(`Cloudinary ${operation} failed (${identifier}).`);
  }
}
