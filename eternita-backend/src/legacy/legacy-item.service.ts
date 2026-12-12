import { ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import { PolicyEvaluationService } from "../policy/policy-evaluation.service";
import { LegacyService } from "./legacy.service";
import { CreateFinalWishesDto, CreateLetterOfWishesDto, EditLetterOfWishesDto } from "./legacy-item.dto";
import { isLetterReleaseDateReached, LETTER_RELEASE_CLOCK } from "../diary/letter-release-date";
import { LETTER_OF_WISHES_DISCLAIMER_V1, LETTER_OF_WISHES_DISCLAIMER_VERSION } from "../config/disclaimer.constants";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";

@Injectable()
export class LegacyItemService {
  constructor(
    private readonly policyEvaluation: PolicyEvaluationService,
    private readonly legacyService: LegacyService,
    private readonly db: Firestore = getFirestore(),
    private readonly clock: () => Date = () => new Date(),
  ) {}

  private get disclaimer() {
    return { disclaimer: LETTER_OF_WISHES_DISCLAIMER_V1, disclaimerVersion: LETTER_OF_WISHES_DISCLAIMER_VERSION };
  }

  async createLetterOfWishes(ownerUid: string, dto: CreateLetterOfWishesDto) {
    const itemReference = this.db.collection("users").doc(ownerUid).collection("legacyItems").doc();
    const now = Timestamp.now();
    const recipientIds = [...new Set(dto.recipientIds)];
    await this.db.runTransaction(async (transaction) => {
      await this.assertNoDuplicatePairs(transaction, ownerUid, dto.title, recipientIds);
      const owner = await transaction.get(this.db.collection("users").doc(ownerUid));
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.LEGACY_ITEMS_AFTER_DEATH);
      transaction.create(itemReference, {
        itemId: itemReference.id,
        ownerUid,
        itemType: "LETTEROFWISHES",
        title: dto.title,
        content: dto.content,
        releaseDate: dto.releaseDate ?? null,
        isReleased: false,
        isDraft: true,
        isHidden: false,
        people: dto.people,
        tags: dto.tags,
        recipientIds,
        currentVersion: 1,
        createdAt: now,
        updatedAt: now,
      });
      for (const recipientId of recipientIds) {
        transaction.create(itemReference.collection("recipients").doc(recipientId), { recipientId, active: true, createdAt: now, updatedAt: now });
      }
      this.writeActivity(transaction, ownerUid, ownerUid, "letterOfWishesCreated", { itemId: itemReference.id, recipientIds });
    });
    return { itemId: itemReference.id, ...((await itemReference.get()).data() ?? {}), ...this.disclaimer };
  }

  async createFinalWishes(ownerUid: string, dto: CreateFinalWishesDto) {
    const itemReference = this.db.collection("users").doc(ownerUid).collection("legacyItems").doc();
    const now = Timestamp.now();
    const recipientIds = [...new Set(dto.recipientIds)];
    await this.db.runTransaction(async (transaction) => {
      const owner = await transaction.get(this.db.collection("users").doc(ownerUid));
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.LEGACY_ITEMS_AFTER_DEATH);
      transaction.create(itemReference, {
        itemId: itemReference.id,
        ownerUid,
        itemType: "FINALWISHES",
        title: dto.title,
        content: dto.content,
        releaseDate: null,
        isReleased: false,
        isDraft: true,
        isHidden: false,
        people: dto.people,
        tags: dto.tags,
        recipientIds,
        currentVersion: 1,
        createdAt: now,
        updatedAt: now,
      });
      for (const recipientId of recipientIds) {
        transaction.create(itemReference.collection("recipients").doc(recipientId), { recipientId, active: true, createdAt: now, updatedAt: now });
      }
      this.writeActivity(transaction, ownerUid, ownerUid, "finalWishesCreated", { itemId: itemReference.id, recipientIds });
    });
    return { itemId: itemReference.id, ...((await itemReference.get()).data() ?? {}), ...this.disclaimer };
  }

  async listOwnerLetters(ownerUid: string) {
    const snapshot = await this.db.collection("users").doc(ownerUid).collection("legacyItems")
      .where("itemType", "==", "LETTEROFWISHES").orderBy("createdAt", "desc").get();
    return snapshot.docs.map((document) => ({ itemId: document.id, ...document.data(), ...this.disclaimer }));
  }

  async listOwnerFinalWishes(ownerUid: string) {
    const snapshot = await this.db.collection("users").doc(ownerUid).collection("legacyItems")
      .where("itemType", "==", "FINALWISHES").orderBy("createdAt", "desc").get();
    return snapshot.docs.map((document) => ({ itemId: document.id, ...document.data(), ...this.disclaimer }));
  }

  async editLetterOfWishes(ownerUid: string, itemId: string, dto: EditLetterOfWishesDto) {
    const itemReference = this.itemRef(ownerUid, itemId);
    await this.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(itemReference);
      if (!snapshot.exists || snapshot.data()?.itemType !== "LETTEROFWISHES") throw new NotFoundException(CLIENT_MESSAGES.LETTER_WISHES_NOT_FOUND);
      const current = snapshot.data() as Record<string, any>;
      if (current.isDraft !== true) throw new ConflictException(CLIENT_MESSAGES.PUBLISHED_LETTER_WISHES_EDIT);
      const owner = await transaction.get(this.db.collection("users").doc(ownerUid));
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.LEGACY_ITEMS_AFTER_DEATH);
      const title = dto.title ?? current.title;
      const recipientIds = dto.recipientIds ? [...new Set(dto.recipientIds)] : current.recipientIds as string[];
      await this.assertNoDuplicatePairs(transaction, ownerUid, title, recipientIds, itemId);
      const recipientLinkSnapshots = dto.recipientIds
        ? await Promise.all(recipientIds.map((recipientId) => transaction.get(itemReference.collection("recipients").doc(recipientId))))
        : [];
      const nextVersion = (current.currentVersion ?? 1) + 1;
      transaction.create(this.db.collection("users").doc(ownerUid).collection("legacyItemVersions").doc(itemId).collection("versions").doc(), {
        itemId, version: current.currentVersion ?? 1, content: current.content, title: current.title, createdAt: Timestamp.now(),
      });
      transaction.update(itemReference, { ...dto, recipientIds, currentVersion: nextVersion, updatedAt: Timestamp.now() });
      if (dto.recipientIds) {
        const oldIds = current.recipientIds as string[];
        for (const [index, recipientId] of recipientIds.entries()) {
          const link = itemReference.collection("recipients").doc(recipientId);
          const linkSnapshot = recipientLinkSnapshots[index];
          if (!linkSnapshot.exists || linkSnapshot.data()?.active !== true) {
            transaction.set(link, { recipientId, active: true, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
            this.writeActivity(transaction, ownerUid, ownerUid, "letterOfWishesRecipientLinked", { itemId, recipientId });
          }
        }
        for (const recipientId of oldIds.filter((id) => !recipientIds.includes(id))) {
          transaction.set(itemReference.collection("recipients").doc(recipientId), { recipientId, active: false, revokedAt: Timestamp.now(), updatedAt: Timestamp.now() }, { merge: true });
          this.writeActivity(transaction, ownerUid, ownerUid, "letterOfWishesRecipientUnlinked", { itemId, recipientId });
        }
      }
      this.writeActivity(transaction, ownerUid, ownerUid, "letterOfWishesUpdated", { itemId, recipientIds });
    });
    return { itemId, ...((await itemReference.get()).data() ?? {}), ...this.disclaimer };
  }

  async publishLetterOfWishes(ownerUid: string, itemId: string, acknowledged: boolean, version: string) {
    if (!acknowledged || version !== LETTER_OF_WISHES_DISCLAIMER_VERSION) throw new ForbiddenException(CLIENT_MESSAGES.LETTER_WISHES_ACK_REQUIRED);
    const itemReference = this.itemRef(ownerUid, itemId);
    await this.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(itemReference);
      if (!snapshot.exists || snapshot.data()?.itemType !== "LETTEROFWISHES") throw new NotFoundException(CLIENT_MESSAGES.LETTER_WISHES_NOT_FOUND);
      const item = snapshot.data() as Record<string, any>;
      if (item.isDraft !== true) throw new ConflictException(CLIENT_MESSAGES.LETTER_WISHES_ALREADY_PUBLISHED);
      const owner = await transaction.get(this.db.collection("users").doc(ownerUid));
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.LEGACY_ITEMS_AFTER_DEATH);
      const now = Timestamp.now();
      transaction.update(itemReference, { isDraft: false, publishedAt: now, updatedAt: now, disclaimerVersion: version, acknowledgedAt: now });
      this.writeActivity(transaction, ownerUid, ownerUid, "letterOfWishesPublished", { itemId, recipientIds: item.recipientIds ?? [], disclaimerVersion: version });
    });
    return { itemId, ...((await itemReference.get()).data() ?? {}), ...this.disclaimer };
  }

  async publishFinalWishes(ownerUid: string, itemId: string, acknowledged: boolean, version: string) {
    if (!acknowledged || version !== LETTER_OF_WISHES_DISCLAIMER_VERSION) throw new ForbiddenException(CLIENT_MESSAGES.LETTER_WISHES_ACK_REQUIRED);
    const itemReference = this.itemRef(ownerUid, itemId);
    await this.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(itemReference);
      if (!snapshot.exists || snapshot.data()?.itemType !== "FINALWISHES") throw new NotFoundException(CLIENT_MESSAGES.FINAL_WISHES_NOT_FOUND);
      const item = snapshot.data() as Record<string, any>;
      if (item.isDraft !== true) throw new ConflictException(CLIENT_MESSAGES.FINAL_WISHES_ALREADY_PUBLISHED);
      const owner = await transaction.get(this.db.collection("users").doc(ownerUid));
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.LEGACY_ITEMS_AFTER_DEATH);
      const now = Timestamp.now();
      transaction.update(itemReference, { isDraft: false, publishedAt: now, updatedAt: now, disclaimerVersion: version, acknowledgedAt: now });
      this.writeActivity(transaction, ownerUid, ownerUid, "finalWishesPublished", { itemId, recipientIds: item.recipientIds ?? [], disclaimerVersion: version });
    });
    return { itemId, ...((await itemReference.get()).data() ?? {}), ...this.disclaimer };
  }

  async hideLetterOfWishes(ownerUid: string, itemId: string) {
    const ref = this.itemRef(ownerUid, itemId);
    const now = Timestamp.now();
    await this.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists || snapshot.data()?.itemType !== "LETTEROFWISHES") throw new NotFoundException(CLIENT_MESSAGES.LETTER_WISHES_NOT_FOUND);
      const owner = await transaction.get(this.db.collection("users").doc(ownerUid));
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.LEGACY_ITEMS_AFTER_DEATH);
      transaction.update(ref, { isHidden: true, updatedAt: now });
      this.writeActivity(transaction, ownerUid, ownerUid, "letterOfWishesHidden", { itemId });
    });
    return { itemId, isHidden: true, ...this.disclaimer };
  }

  async hideFinalWishes(ownerUid: string, itemId: string) {
    const ref = this.itemRef(ownerUid, itemId);
    const now = Timestamp.now();
    await this.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists || snapshot.data()?.itemType !== "FINALWISHES") throw new NotFoundException(CLIENT_MESSAGES.FINAL_WISHES_NOT_FOUND);
      const owner = await transaction.get(this.db.collection("users").doc(ownerUid));
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.LEGACY_ITEMS_AFTER_DEATH);
      transaction.update(ref, { isHidden: true, updatedAt: now });
      this.writeActivity(transaction, ownerUid, ownerUid, "finalWishesHidden", { itemId });
    });
    return { itemId, isHidden: true, ...this.disclaimer };
  }

  async listRecipientLetters(requesterUid: string, ownerUid: string) {
    const links = await this.db.collectionGroup("recipients").where("recipientId", "==", requesterUid).get();
    const results = [];
    for (const link of links.docs) {
      const itemRef = link.ref.parent.parent;
      if (!itemRef || itemRef.parent.parent?.id !== ownerUid || link.data()?.active !== true) continue;
      const itemId = itemRef.id;
      const result = await this.getLetterOfWishes(requesterUid, ownerUid, itemId);
      if (result.accessGranted === true) results.push({ itemId, ...result, ...this.disclaimer });
    }
    return results;
  }

  async listRecipientFinalWishes(requesterUid: string, ownerUid: string) {
    const links = await this.db.collectionGroup("recipients").where("recipientId", "==", requesterUid).get();
    const results = [];
    for (const link of links.docs) {
      const itemRef = link.ref.parent.parent;
      if (!itemRef || itemRef.parent.parent?.id !== ownerUid || link.data()?.active !== true) continue;
      const result = await this.getFinalWishes(requesterUid, ownerUid, itemRef.id);
      if (result.accessGranted === true) results.push({ itemId: itemRef.id, ...result, ...this.disclaimer });
    }
    return results;
  }

  async getLetterOfWishes(requesterUid: string, ownerUid: string, itemId: string) {
    const ref = this.itemRef(ownerUid, itemId);
    const snapshot = await ref.get();
    const unavailable = () => ({ accessGranted: false, message: CLIENT_MESSAGES.LETTER_NOT_AVAILABLE, ...this.disclaimer });
    if (!snapshot.exists) return unavailable();
    const item = snapshot.data() as Record<string, any>;
    if (item.itemType !== "LETTEROFWISHES") return unavailable();
    if (requesterUid === ownerUid) return { accessGranted: true, ...item, itemId, ...this.disclaimer };
    if (item.isHidden === true || item.isDraft === true) return unavailable();
    const link = await ref.collection("recipients").doc(requesterUid).get();
    if (!link.exists || link.data()?.active !== true) return unavailable();
    const grant = await this.legacyService.getLegacyGrantState(requesterUid, ownerUid);
    if (!grant.active) return unavailable();
    if (!isLetterReleaseDateReached(item.releaseDate, undefined, this.clock)) return unavailable();
    const decision = await this.policyEvaluation.evaluateAccess({
      requesterUid, ownerUid, entryId: itemId, requestedAccess: "full",
      releaseDate: item.releaseDate, entryType: "LETTEROFWISHES", allowFrozenPolicy: grant.released,
      entry: { entryId: itemId, title: item.title, people: item.people, tags: item.tags },
    });
    if (!decision.allowed) return unavailable();
    return { accessGranted: true, title: item.title, content: item.content, releaseDate: item.releaseDate, publishedAt: item.publishedAt, ...this.disclaimer };
  }

  async getFinalWishes(requesterUid: string, ownerUid: string, itemId: string) {
    const ref = this.itemRef(ownerUid, itemId);
    const snapshot = await ref.get();
    const unavailable = () => ({ accessGranted: false, message: CLIENT_MESSAGES.FINAL_WISHES_NOT_AVAILABLE, ...this.disclaimer });
    if (!snapshot.exists) return unavailable();
    const item = snapshot.data() as Record<string, any>;
    if (item.itemType !== "FINALWISHES") return unavailable();
    if (requesterUid === ownerUid) return { accessGranted: true, ...item, itemId, ...this.disclaimer };
    if (item.isHidden === true || item.isDraft === true) return unavailable();
    const [link, owner, grant] = await Promise.all([
      ref.collection("recipients").doc(requesterUid).get(),
      this.db.collection("users").doc(ownerUid).get(),
      this.legacyService.getLegacyGrantState(requesterUid, ownerUid),
    ]);
    if (!link.exists || link.data()?.active !== true || owner.data()?.deceased !== true || !grant.active || !grant.released) return unavailable();
    const decision = await this.policyEvaluation.evaluateAccess({
      requesterUid, ownerUid, entryId: itemId, requestedAccess: "full",
      entryType: "FINALWISHES", allowFrozenPolicy: true,
      entry: { entryId: itemId, title: item.title, people: item.people, tags: item.tags },
    });
    if (!decision.allowed) return unavailable();
    return { accessGranted: true, itemType: "FINALWISHES", title: item.title, content: item.content, ...this.disclaimer };
  }

  private itemRef(ownerUid: string, itemId: string) {
    return this.db.collection("users").doc(ownerUid).collection("legacyItems").doc(itemId);
  }

  private async assertNoDuplicatePairs(transaction: FirebaseFirestore.Transaction, ownerUid: string, title: string, recipientIds: string[], excludingItemId?: string) {
    const entries = await transaction.get(this.db.collection("users").doc(ownerUid).collection("entries")
      .where("entryType", "==", "LETTERENTRY").where("title", "==", title));
    for (const entry of entries.docs) {
      if (entry.data().recipientId && recipientIds.includes(entry.data().recipientId)) {
        throw new ConflictException({ code: "DUPLICATE_LETTER_TITLE_RECIPIENT", message: CLIENT_MESSAGES.DUPLICATE_LETTER });
      }
    }
    const items = await transaction.get(this.db.collection("users").doc(ownerUid).collection("legacyItems").where("itemType", "==", "LETTEROFWISHES").where("title", "==", title));
    for (const item of items.docs) {
      if (item.id === excludingItemId) continue;
      for (const recipientId of recipientIds) {
        const link = await transaction.get(item.ref.collection("recipients").doc(recipientId));
        if (link.exists && link.data()?.active === true) throw new ConflictException({ code: "DUPLICATE_LETTER_TITLE_RECIPIENT", message: CLIENT_MESSAGES.DUPLICATE_LETTER });
      }
    }
  }

  private writeActivity(transaction: FirebaseFirestore.Transaction, ownerUid: string, actorUid: string, action: string, details: Record<string, unknown>) {
    const reference = this.db.collection("users").doc(ownerUid).collection("activity").doc();
    transaction.create(reference, { activityId: reference.id, ownerUid, actorUid, action, createdAt: Timestamp.now(), ...details });
  }
}
