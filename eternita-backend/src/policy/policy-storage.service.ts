import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AmbiguousName } from "../common/ambiguous-name";
import { getDb } from "../config/firebase";
import { writeActivityInTransaction } from "../activity/activity.service";
import { compilePolicy } from "./compiler";
import { parsePolicy } from "./parser";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { getHiddenEntryIds } from "../diary/entry-visibility";
import { removePersonAccessRules } from "./person-access-policy";

@Injectable()
export class PolicyStorageService {
  async savePolicy(ownerUid: string, policyText: string) {
    const db = getDb();
    const identityMap = await this.getPolicyIdentityMap(ownerUid, policyText);
    const entriesSnapshot = await db
      .collection("users")
      .doc(ownerUid)
      .collection("entries")
      .get();
    const hiddenIds = await getHiddenEntryIds(ownerUid);
    const compiled = compilePolicy(policyText, entriesSnapshot.docs
      .filter((document) => document.data().recordType !== "tombstone"
        && document.data().isHidden !== true
        && !hiddenIds.has(document.id))
      .map((document) => ({
      entryId: document.id,
      people: (document.data().people as string[] | undefined) ?? [],
      tags: (document.data().tags as string[] | undefined) ?? [],
      })), identityMap, { knownPeople: new Set(Object.keys(identityMap)) });

    const policyReference = db
      .collection("users")
      .doc(ownerUid)
      .collection("policies")
      .doc();

    const now = new Date();

    const policyData = {
      policyId: policyReference.id,
      ownerUid,
      policyText,
      compiledFacts: compiled.facts,
      compiledPolicy: compiled,
      version: 1,
      status: "active",
      createdAt: now,
      updatedAt: now,
    };

    // The death-trigger transaction updates this same owner document. Reading
    // it here makes policy creation conflict/retry against death confirmation.
    await db.runTransaction(async (transaction) => {
      const ownerReference = db.collection("users").doc(ownerUid);
      const ownerSnapshot = await transaction.get(ownerReference);
      if (ownerSnapshot.data()?.deceased === true) {
        throw new ConflictException(CLIENT_MESSAGES.POLICY_AFTER_DEATH);
      }
      const activePolicies = await transaction.get(
        policyReference.parent.where("status", "==", "active"),
      );
      const supersededPolicyIds = activePolicies.docs.map((document) => document.id);
      for (const document of activePolicies.docs) {
        transaction.update(document.ref, { status: "superseded", updatedAt: now });
      }
      transaction.create(policyReference, policyData);
      writeActivityInTransaction(transaction, ownerUid, ownerUid, {
        action: "policyCreated",
        details: { policyId: policyReference.id, version: 1, status: "active", supersededPolicyIds },
      }, now, db);
    });

    return {
      policyId: policyReference.id,
      ownerUid,
      policyText,
      compiledFacts: compiled.facts,
      compiledPolicy: compiled,
      version: 1,
      status: "active"
    };
  }

  async getPolicyIdentityMap(ownerUid: string, policyText: string): Promise<Record<string, string>> {
    // Resolve references against this owner's registered relationships first;
    // handles are not globally unique. A globally unique registered handle is
    // also usable before that person has submitted a legacy request.
    const program = parsePolicy(policyText);
    const references = new Set<string>();
    for (const protocol of program.protocols) {
      references.add(protocol.name);
      for (const statement of protocol.statements) {
        if (statement.type === "custody") references.add(statement.to);
        if (statement.type === "see" && statement.by === "mentions") {
          references.add(statement.value);
        }
      }
    }

    const db = getDb();
    const requestSnapshot = await db.collection("users").doc(ownerUid)
      .collection("legacyRequests").get();
    const requesterUids = [...new Set(requestSnapshot.docs
      .map((document) => document.data().requesterUid)
      .filter((uid): uid is string => typeof uid === "string" && uid.length > 0))];
    const relatedProfiles = await Promise.all(requesterUids.map(async (uid) => {
      const profile = await db.collection("users").doc(uid).get();
      return { uid, handle: profile.data()?.handle };
    }));

    const resolved = await Promise.all([...references].map(async (reference) => {
      const relatedMatches = relatedProfiles.filter((profile) => profile.handle === reference);
      if (relatedMatches.length > 1) {
        throw new AmbiguousName(reference);
      }
      if (relatedMatches.length === 1) return [reference, relatedMatches[0].uid] as const;

      // A registered UID used directly as a symbolic protocol name takes
      // precedence over an unrelated profile that happens to share the text
      // as its handle.
      const directProfile = await db.collection("users").doc(reference).get();
      if (directProfile.exists) return [reference, reference] as const;

      const matches = await db.collection("users")
        .where("handle", "==", reference)
        .limit(2)
        .get();
      if (matches.size > 1) {
        throw new AmbiguousName(reference);
      }
      if (matches.size === 1) return [reference, matches.docs[0].id] as const;
      throw new BadRequestException(CLIENT_MESSAGES.UNKNOWN_POLICY_PERSON(reference));
    }));

    return Object.fromEntries(resolved);
  }

  async getActivePolicy(
    ownerUid: string,
  ): Promise<(Record<string, unknown> & { policyId: string }) | null> {
    const snapshot = await getDb()
      .collection("users")
      .doc(ownerUid)
      .collection("policies")
      .where("status", "==", "active")
      .orderBy("createdAt", "desc")
      .limit(1)
      .get();

    if (snapshot.empty) {
      return null;
    }

    const document = snapshot.docs[0];

    return { ...document.data(), policyId: document.id };
  }

  async removePersonAccess(ownerUid: string, handle: string) {
    const policy = await this.getActivePolicy(ownerUid);
    if (!policy || typeof policy.policyText !== "string") return undefined;

    const policyText = removePersonAccessRules(policy.policyText, handle);
    if (policyText === policy.policyText) {
      return {
        policyId: policy.policyId,
        policyText,
        compiledFacts: Array.isArray(policy.compiledFacts)
          ? policy.compiledFacts.filter((fact): fact is string => typeof fact === "string")
          : [],
      };
    }
    if (policyText === undefined) {
      await this.deletePolicy(ownerUid, policy.policyId);
      return { policyId: null, policyText: "", compiledFacts: [] };
    }

    return this.updatePolicy(ownerUid, policy.policyId, policyText);
  }

  async updatePolicy(ownerUid: string, policyId: string, policyText: string) {
    const db = getDb();
    const identityMap = await this.getPolicyIdentityMap(ownerUid, policyText);
    const entries = await db.collection("users").doc(ownerUid).collection("entries").get();
    const hiddenIds = await getHiddenEntryIds(ownerUid);
    const compiled = compilePolicy(policyText, entries.docs
      .filter((document) => document.data().recordType !== "tombstone"
        && document.data().isHidden !== true
        && !hiddenIds.has(document.id))
      .map((document) => ({
      entryId: document.id,
      people: (document.data().people as string[] | undefined) ?? [],
      tags: (document.data().tags as string[] | undefined) ?? [],
      })), identityMap, { knownPeople: new Set(Object.keys(identityMap)) });
    const ownerReference = db.collection("users").doc(ownerUid);
    const policyReference = ownerReference.collection("policies").doc(policyId);
    await db.runTransaction(async (transaction) => {
      const owner = await transaction.get(ownerReference);
      const policy = await transaction.get(policyReference);
      // The death trigger locks policy changes.
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.POLICY_AFTER_DEATH);
      if (!policy.exists) throw new NotFoundException(CLIENT_MESSAGES.POLICY_NOT_FOUND);
      if (policy.data()?.status !== "active") throw new ConflictException(CLIENT_MESSAGES.POLICY_NOT_ACTIVE);
      transaction.update(policyReference, { policyText, compiledFacts: compiled.facts, compiledPolicy: compiled, updatedAt: new Date() });
    });
    return { policyId, ownerUid, policyText, compiledFacts: compiled.facts, compiledPolicy: compiled, status: "active" };
  }

  async deletePolicy(ownerUid: string, policyId: string) {
    const db = getDb();
    const ownerReference = db.collection("users").doc(ownerUid);
    const policyReference = ownerReference.collection("policies").doc(policyId);
    await db.runTransaction(async (transaction) => {
      const owner = await transaction.get(ownerReference);
      const policy = await transaction.get(policyReference);
      // The death trigger locks policy changes.
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.POLICY_AFTER_DEATH);
      if (!policy.exists) throw new NotFoundException(CLIENT_MESSAGES.POLICY_NOT_FOUND);
      transaction.delete(policyReference);
    });
    return { policyId, deleted: true };
  }

  async getLatestFrozenPolicy(ownerUid: string) {
    const snapshot = await getDb()
      .collection("users")
      .doc(ownerUid)
      .collection("policies")
      .where("status", "==", "frozen")
      .orderBy("createdAt", "desc")
      .limit(1)
      .get();

    if (snapshot.empty) {
      return null;
    }

    const document = snapshot.docs[0];
    return { policyId: document.id, ...document.data() };
  }

  async freezePolicy(ownerUid: string, policyId: string) {
    const db = getDb();
    const policyReference = db
      .collection("users")
      .doc(ownerUid)
      .collection("policies")
      .doc(policyId);
    await db.runTransaction(async (transaction) => {
      const ownerReference = db.collection("users").doc(ownerUid);
      const owner = await transaction.get(ownerReference);
      const snapshot = await transaction.get(policyReference);
      // The death trigger locks policy changes.
      if (owner.data()?.deceased === true) throw new ConflictException(CLIENT_MESSAGES.POLICY_AFTER_DEATH);
      if (!snapshot.exists) throw new NotFoundException(CLIENT_MESSAGES.POLICY_NOT_FOUND);
      const now = new Date();
      transaction.update(policyReference, {
        status: "frozen",
        frozenAt: now,
      });
      writeActivityInTransaction(transaction, ownerUid, ownerUid, {
        action: "policyFrozen",
        details: { policyId, status: "frozen" },
      }, now, db);
    });

    return { policyId, status: "frozen" };
  }
}
