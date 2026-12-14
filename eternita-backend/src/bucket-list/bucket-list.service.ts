import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { Firestore } from "firebase-admin/firestore";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import type { BucketItem, BucketItemStatus, CreateBucketItemDto, UpdateBucketItemDto } from "./dto";

@Injectable()
export class BucketListService {
  constructor(private readonly db: Firestore) {}

  async create(ownerId: string, dto: CreateBucketItemDto): Promise<BucketItem> {
    const itemReference = this.collection(ownerId).doc();
    const ownerReference = this.db.collection("users").doc(ownerId);
    const now = new Date().toISOString();
    const item: BucketItem = {
      id: itemReference.id,
      ownerId,
      title: dto.title,
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
      status: "open",
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    };

    await this.db.runTransaction(async (transaction) => {
      const owner = await transaction.get(ownerReference);
      this.assertOwnerCanWrite(owner.data()?.deceased === true);
      transaction.create(itemReference, item);
    });
    return item;
  }

  async list(ownerId: string, status?: BucketItemStatus): Promise<BucketItem[]> {
    let query: FirebaseFirestore.Query = this.collection(ownerId);
    if (status) query = query.where("status", "==", status);
    const snapshot = await query.get();
    return snapshot.docs
      .map((document) => ({ ...document.data(), id: document.id }) as BucketItem)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id));
  }

  async listShared(ownerId: string, recipientUid: string): Promise<{ accessGranted: boolean; items: BucketItem[] }> {
    const ownerReference = this.db.collection("users").doc(ownerId);
    const recipientReference = this.db.collection("users").doc(recipientUid);
    const [ownerSnapshot, recipientSnapshot] = await Promise.all([
      ownerReference.get(),
      recipientReference.get(),
    ]);
    const owner = ownerSnapshot.data();
    const recipient = recipientSnapshot.data();

    if (
      !ownerSnapshot.exists
      || owner?.role !== "owner"
      || !recipientSnapshot.exists
      || recipient?.role !== "recipient"
      || recipient.ownerUid !== ownerId
      || recipient.canViewBucketList !== true
    ) {
      return { accessGranted: false, items: [] };
    }

    return { accessGranted: true, items: await this.list(ownerId) };
  }

  async update(ownerId: string, id: string, dto: UpdateBucketItemDto): Promise<BucketItem> {
    const ownerReference = this.db.collection("users").doc(ownerId);
    const itemReference = this.collection(ownerId).doc(id);
    let updated: BucketItem | undefined;

    await this.db.runTransaction(async (transaction) => {
      const owner = await transaction.get(ownerReference);
      this.assertOwnerCanWrite(owner.data()?.deceased === true);
      const snapshot = await transaction.get(itemReference);
      if (!snapshot.exists) throw new NotFoundException(CLIENT_MESSAGES.NOT_FOUND);

      const current = { ...snapshot.data(), id: snapshot.id } as BucketItem;
      const now = new Date().toISOString();
      const status = dto.status ?? current.status;
      updated = {
        ...current,
        ...dto,
        status,
        updatedAt: now,
        completedAt: status === "done" ? current.completedAt ?? now : null,
      };
      transaction.set(itemReference, updated);
    });

    if (!updated) throw new NotFoundException(CLIENT_MESSAGES.NOT_FOUND);
    return updated;
  }

  async remove(ownerId: string, id: string): Promise<{ id: string; deleted: true }> {
    const ownerReference = this.db.collection("users").doc(ownerId);
    const itemReference = this.collection(ownerId).doc(id);

    await this.db.runTransaction(async (transaction) => {
      const owner = await transaction.get(ownerReference);
      this.assertOwnerCanWrite(owner.data()?.deceased === true);
      const snapshot = await transaction.get(itemReference);
      if (!snapshot.exists) throw new NotFoundException(CLIENT_MESSAGES.NOT_FOUND);
      transaction.delete(itemReference);
    });

    return { id, deleted: true };
  }

  private collection(ownerId: string): FirebaseFirestore.CollectionReference {
    return this.db.collection("users").doc(ownerId).collection("bucketList");
  }

  private assertOwnerCanWrite(deceased: boolean): void {
    if (deceased) throw new ConflictException(CLIENT_MESSAGES.LEGACY_ITEMS_AFTER_DEATH);
  }
}
