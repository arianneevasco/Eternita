import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";

export const MAX_CONSTELLATION_PHOTO_BYTES = 5 * 1024 * 1024;
const SUPPORTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export type ConstellationPhotoFile = {
  buffer: Buffer;
  mimetype: string;
};

export interface ConstellationPhotoStorage {
  upload(publicId: string, buffer: Buffer, contentType: string): Promise<void>;
  download(publicId: string): Promise<Buffer>;
  remove(publicId: string): Promise<void>;
}

function detectImageMimeType(buffer: Buffer): string | undefined {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  return undefined;
}

@Injectable()
export class ConstellationPhotoService {
  constructor(
    private readonly db: Firestore,
    private readonly storage: ConstellationPhotoStorage,
  ) {}

  async upload(ownerUid: string, entryId: string, file: ConstellationPhotoFile) {
    if (!file?.buffer?.length) throw new BadRequestException(CLIENT_MESSAGES.CONSTELLATION_PHOTO_REQUIRED);
    if (file.buffer.length > MAX_CONSTELLATION_PHOTO_BYTES) throw new BadRequestException(CLIENT_MESSAGES.CONSTELLATION_PHOTO_TOO_LARGE);
    const detectedMimeType = detectImageMimeType(file.buffer);
    if (!detectedMimeType || detectedMimeType !== file.mimetype) {
      throw new BadRequestException(CLIENT_MESSAGES.INVALID_CONSTELLATION_PHOTO);
    }

    await this.assertPublishedEntry(ownerUid, entryId);
    const publicId = this.publicId(ownerUid, entryId);
    await this.storage.upload(publicId, file.buffer, detectedMimeType);
    await this.photoReference(ownerUid, entryId).set({
      provider: "cloudinary",
      publicId,
      contentType: detectedMimeType,
      updatedAt: Timestamp.now(),
    });
    return { entryId, hasPhoto: true };
  }

  async get(ownerUid: string, entryId: string) {
    await this.assertPublishedEntry(ownerUid, entryId);
    const photo = await this.photoReference(ownerUid, entryId).get();
    if (!photo.exists) return { entryId, hasPhoto: false };
    this.assertCloudinaryPhoto(photo.data(), ownerUid, entryId);
    return { entryId, hasPhoto: true };
  }

  async getImage(ownerUid: string, entryId: string) {
    await this.assertPublishedEntry(ownerUid, entryId);
    const photo = await this.photoReference(ownerUid, entryId).get();
    if (!photo.exists) throw new NotFoundException(CLIENT_MESSAGES.CONSTELLATION_PHOTO_NOT_FOUND);
    const data = photo.data();
    this.assertCloudinaryPhoto(data, ownerUid, entryId);
    const contentType = data?.contentType;
    if (typeof contentType !== "string" || !SUPPORTED_IMAGE_TYPES.has(contentType)) {
      throw new NotFoundException(CLIENT_MESSAGES.CONSTELLATION_PHOTO_NOT_FOUND);
    }
    return {
      buffer: await this.storage.download(this.publicId(ownerUid, entryId)),
      contentType,
    };
  }

  async remove(ownerUid: string, entryId: string) {
    await this.assertPublishedEntry(ownerUid, entryId);
    const photoReference = this.photoReference(ownerUid, entryId);
    const photo = await photoReference.get();
    if (!photo.exists) return { entryId, removed: false };
    this.assertCloudinaryPhoto(photo.data(), ownerUid, entryId);
    await this.storage.remove(this.publicId(ownerUid, entryId));
    await photoReference.delete();
    return { entryId, removed: true };
  }

  private assertCloudinaryPhoto(
    data: FirebaseFirestore.DocumentData | undefined,
    ownerUid: string,
    entryId: string,
  ) {
    if (data?.provider !== "cloudinary" || data.publicId !== this.publicId(ownerUid, entryId)) {
      throw new ConflictException({
        code: "CONSTELLATION_PHOTO_REUPLOAD_REQUIRED",
        message: CLIENT_MESSAGES.PHOTO_REUPLOAD_REQUIRED,
      });
    }
  }

  private async assertPublishedEntry(ownerUid: string, entryId: string) {
    const entry = await this.db.collection("users").doc(ownerUid).collection("entries").doc(entryId).get();
    if (!entry.exists || entry.data()?.isDraft === true || entry.data()?.isHidden === true) {
      throw new NotFoundException(CLIENT_MESSAGES.ENTRY_NOT_FOUND);
    }
  }

  private publicId(ownerUid: string, entryId: string) {
    return `users/${ownerUid}/constellation/${entryId}`;
  }

  private photoReference(ownerUid: string, entryId: string) {
    return this.db.collection("users").doc(ownerUid).collection("constellationPhotos").doc(entryId);
  }
}
