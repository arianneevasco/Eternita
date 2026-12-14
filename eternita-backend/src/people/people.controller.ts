import { Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { FieldValue } from "firebase-admin/firestore";
import { getDb } from "../config/firebase";
import { AuthGuard } from "../auth/auth.guard";
import { AllowUnverifiedEmail } from "../auth/allow-unverified-email.decorator";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { bucketListAccessSchema, BucketListAccessDto, createInviteSchema, CreateInviteDto, deathReporterSchema, DeathReporterDto, joinInviteSchema, JoinInviteDto } from "./people.dto";
import { ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiCreatedResponse, ApiOperation, ApiResponse, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { RequireRoles } from "../auth/require-roles.decorator";
import { writeActivityInTransaction } from "../activity/activity.service";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { PolicyStorageService } from "../policy/policy-storage.service";

@Controller()
@UseGuards(AuthGuard)
@ApiTags("People and invitations")
@ApiBearerAuth()
export class PeopleController {
  constructor(private readonly policyStorage: PolicyStorageService) {}

  @Post("invites")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Create a beneficiary invitation" })
  @ApiBody({ schema: { type: "object", additionalProperties: false, required: ["handle", "name"], properties: { handle: { type: "string", minLength: 1, maxLength: 100, example: "maria_santos" }, name: { type: "string", minLength: 1, maxLength: 100, example: "Maria Santos" }, canReportDeath: { type: "boolean", default: false, description: "Allows submitting the simulated death report only; does not grant diary access." } } } })
  @ApiCreatedResponse({ schema: { example: { inviteId: "invite-123", code: "A1B2C3", handle: "maria_santos", name: "Maria Santos", canReportDeath: false, expiresAt: "2026-12-05T10:30:00.000Z" } } })
  @ApiBadRequestResponse({ description: "Invalid request data", schema: { example: { statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid request data", errors: { handle: ["Too small: expected string to have >=1 characters"] } } } })
  @ApiUnauthorizedResponse({ description: "Missing, invalid, or expired Firebase ID token" })
  async createInvite(
    @Req() request: any,
    @Body(new ZodValidationPipe(createInviteSchema)) body: CreateInviteDto
  ) {
    const db = getDb();
    const ownerUid = request.uid;

    const code = Math.random()
      .toString(36)
      .slice(2, 8)
      .toUpperCase();

    const expiresAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000
    );

    const inviteRef = db.collection("invites").doc();
    const now = new Date();
    await db.runTransaction(async (transaction) => {
      transaction.create(inviteRef, {
        ownerUid,
        code,
        handle: body.handle,
        name: body.name,
        canReportDeath: body.canReportDeath,
        status: "pending",
        createdAt: now,
        expiresAt,
      });
      writeActivityInTransaction(transaction, ownerUid, ownerUid, {
        action: "inviteCreated", details: { inviteId: inviteRef.id, role: "recipient" },
      }, now, db);
    });

    return {
      inviteId: inviteRef.id,
      code,
      handle: body.handle,
      name: body.name,
      canReportDeath: body.canReportDeath,
      expiresAt,
    };
  }

  @Post("auth/join")
  @AllowUnverifiedEmail()
  @ApiOperation({ summary: "Join using an invitation code" })
  @ApiBody({ schema: { type: "object", additionalProperties: false, required: ["code", "name"], properties: { code: { type: "string", pattern: "^[A-Z0-9-]{6,64}$", example: "A1B2C3" }, name: { type: "string", minLength: 1, maxLength: 100, example: "Maria Santos" } } } })
  @ApiCreatedResponse({ schema: { example: { uid: "firebase-uid", role: "recipient", ownerUid: "owner-uid", name: "Maria Santos", handle: "maria_santos" } } })
  @ApiBadRequestResponse({ description: "Invalid request data" })
  @ApiUnauthorizedResponse({ description: "Missing, invalid, or expired Firebase ID token" })
  async join(
    @Req() request: any,
    @Body(new ZodValidationPipe(joinInviteSchema)) body: JoinInviteDto
  ) {
    const db = getDb();
    const uid = request.uid;

    return db.runTransaction(async (transaction) => {
      const invites = await transaction.get(
        db
          .collection("invites")
          .where("code", "==", body.code)
          .where("status", "==", "pending")
          .limit(1),
      );

      if (invites.empty) {
        return {
          error: "Invalid or already used invitation code",
        };
      }

      const invite = invites.docs[0];
      const inviteData = invite.data();
      const now = new Date();
      const expiresAt = typeof inviteData.expiresAt?.toDate === "function"
        ? inviteData.expiresAt.toDate()
        : new Date(inviteData.expiresAt);

      if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now.getTime()) {
        return {
          error: "Invitation expired",
        };
      }

      const ownerRef = db.collection("users").doc(inviteData.ownerUid);
      const ownerSnapshot = await transaction.get(ownerRef);
      if (!ownerSnapshot.exists || ownerSnapshot.data()?.deceased === true) {
        return { error: "Invitation is no longer available" };
      }

      const userRef = db.collection("users").doc(uid);
      const userSnapshot = await transaction.get(userRef);

      if (userSnapshot.exists) {
        const existingProfile = userSnapshot.data() ?? {};
        if (existingProfile.role !== "recipient"
          || (existingProfile.ownerUid !== undefined && existingProfile.ownerUid !== null)) {
          return {
            error: "This account already has an Alaala profile",
          };
        }
        transaction.update(userRef, {
          ownerUid: inviteData.ownerUid,
          name: body.name,
          handle: inviteData.handle,
          canReportDeath: inviteData.canReportDeath === true,
          deceased: false,
          updatedAt: now,
        });
      } else {
        transaction.create(userRef, {
          role: "recipient",
          ownerUid: inviteData.ownerUid,
          name: body.name,
          handle: inviteData.handle,
          canReportDeath: inviteData.canReportDeath === true,
          deceased: false,
          settings: {
            reminderTime: "20:00",
            autoLockMinutes: 5,
            darkMode: false,
          },
          createdAt: now,
        });
      }

      transaction.update(invite.ref, {
        status: "used",
        usedByUid: uid,
        usedAt: now,
      });
      const grantReference = ownerRef.collection("legacyRequests").doc();
      // Redeeming an owner-issued invitation records the owner's prior
      // authorization. It is dormant: only death confirmation releases it.
      transaction.create(grantReference, {
        requestId: grantReference.id,
        ownerUid: inviteData.ownerUid,
        requesterUid: uid,
        status: "preauthorized",
        canReportDeath: inviteData.canReportDeath === true,
        decision: "approved",
        decisionByUid: inviteData.ownerUid,
        decisionAt: now,
        activatedAt: null,
        revokedAt: null,
        releasedAt: null,
        createdAt: now,
        updatedAt: now,
        requestedAt: now,
        inviteId: invite.id,
      });
      writeActivityInTransaction(transaction, inviteData.ownerUid, uid, {
        action: "roleAssigned", details: { inviteId: invite.id, recipientUid: uid, role: "recipient" },
      }, now, db);

      return {
        uid,
        role: "recipient",
        ownerUid: inviteData.ownerUid,
        name: body.name,
        handle: inviteData.handle,
      };
    });
  }

  @Get("people")
  @RequireRoles("owner")
  @ApiOperation({ summary: "List trusted people associated with the owner" })
  @ApiResponse({ status: 200, schema: { example: { people: [{ uid: "recipient-uid", role: "recipient", ownerUid: "owner-uid", name: "Maria Santos", handle: "maria_santos" }] } } })
  @ApiUnauthorizedResponse({ description: "Missing, invalid, or expired Firebase ID token" })
  async getPeople(@Req() request: any) {
    const db = getDb();
    const ownerUid = request.uid;

    const snapshot = await db
      .collection("users")
      .where("ownerUid", "==", ownerUid)
      .get();

    const people = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        uid: doc.id,
        role: data.role,
        ownerUid: data.ownerUid,
        name: data.name,
        handle: data.handle,
        canReportDeath: data.canReportDeath === true,
        canViewBucketList: data.canViewBucketList === true,
      };
    });

    return { people };
  }

  @Patch("people/:personUid/death-reporter")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Designate or remove a trusted person as simulated death reporter" })
  async setDeathReporter(
    @Req() request: any,
    @Param("personUid") personUid: string,
    @Body(new ZodValidationPipe(deathReporterSchema)) body: DeathReporterDto,
  ) {
    const db = getDb();
    const ownerUid = request.uid;
    const ownerReference = db.collection("users").doc(ownerUid);
    const personReference = db.collection("users").doc(personUid);

    await db.runTransaction(async (transaction) => {
      const [ownerSnapshot, personSnapshot] = await Promise.all([
        transaction.get(ownerReference),
        transaction.get(personReference),
      ]);
      if (ownerSnapshot.data()?.deceased === true) {
        throw new ConflictException(CLIENT_MESSAGES.POLICY_AFTER_DEATH);
      }
      const person = personSnapshot.data();
      if (!ownerSnapshot.exists || !personSnapshot.exists || person?.role !== "recipient" || person.ownerUid !== ownerUid) {
        throw new NotFoundException(CLIENT_MESSAGES.TRUSTED_PERSON_NOT_FOUND);
      }
      const grants = await transaction.get(ownerReference.collection("legacyRequests").where("requesterUid", "==", personUid));
      const now = new Date();
      transaction.update(personReference, { canReportDeath: body.enabled, updatedAt: now });
      for (const grant of grants.docs) {
        if (["preauthorized", "active", "released"].includes(grant.data().status)) {
          transaction.update(grant.ref, { canReportDeath: body.enabled, updatedAt: now });
        }
      }
      writeActivityInTransaction(transaction, ownerUid, ownerUid, {
        action: "deathReporterChanged",
        details: { requesterUid: personUid, canReportDeath: body.enabled },
      }, now, db);
    });

    return { uid: personUid, canReportDeath: body.enabled };
  }

  @Patch("people/:personUid/bucket-list-access")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Allow or stop a trusted person from viewing the owner's bucket list" })
  async setBucketListAccess(
    @Req() request: any,
    @Param("personUid") personUid: string,
    @Body(new ZodValidationPipe(bucketListAccessSchema)) body: BucketListAccessDto,
  ) {
    const db = getDb();
    const ownerUid = request.uid;
    const ownerReference = db.collection("users").doc(ownerUid);
    const personReference = db.collection("users").doc(personUid);

    await db.runTransaction(async (transaction) => {
      const [ownerSnapshot, personSnapshot] = await Promise.all([
        transaction.get(ownerReference),
        transaction.get(personReference),
      ]);
      if (ownerSnapshot.data()?.deceased === true) {
        throw new ConflictException(CLIENT_MESSAGES.POLICY_AFTER_DEATH);
      }
      const person = personSnapshot.data();
      if (!ownerSnapshot.exists || !personSnapshot.exists || person?.role !== "recipient" || person.ownerUid !== ownerUid) {
        throw new NotFoundException(CLIENT_MESSAGES.TRUSTED_PERSON_NOT_FOUND);
      }

      const now = new Date();
      transaction.update(personReference, { canViewBucketList: body.enabled, updatedAt: now });
      writeActivityInTransaction(transaction, ownerUid, ownerUid, {
        action: "bucketListAccessChanged",
        details: { recipientUid: personUid, canViewBucketList: body.enabled },
      }, now, db);
    });

    return { uid: personUid, canViewBucketList: body.enabled };
  }

  @Delete("people/:personUid")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Unregister a trusted person from this owner" })
  @ApiResponse({ status: 200, schema: { example: { uid: "recipient-uid", unregistered: true } } })
  async unregisterPerson(@Req() request: any, @Param("personUid") personUid: string) {
    const db = getDb();
    const ownerUid = request.uid;
    const personReference = db.collection("users").doc(personUid);
    const personSnapshot = await personReference.get();
    const person = personSnapshot.data();
    if (!personSnapshot.exists || person?.role !== "recipient" || person.ownerUid !== ownerUid) {
      throw new NotFoundException(CLIENT_MESSAGES.TRUSTED_PERSON_NOT_FOUND);
    }
    const policyResult = typeof person.handle === "string" && person.handle.length > 0
      ? await this.policyStorage.removePersonAccess(ownerUid, person.handle)
      : undefined;

    await db.runTransaction(async (transaction) => {
      const ownerReference = db.collection("users").doc(ownerUid);
      const requestsQuery = ownerReference.collection("legacyRequests")
        .where("requesterUid", "==", personUid);
      const invitesQuery = db.collection("invites").where("ownerUid", "==", ownerUid);
      const [ownerSnapshot, currentPersonSnapshot, requestsSnapshot, invitesSnapshot] = await Promise.all([
        transaction.get(ownerReference),
        transaction.get(personReference),
        transaction.get(requestsQuery),
        transaction.get(invitesQuery),
      ]);

      if (ownerSnapshot.data()?.deceased === true) {
        throw new ConflictException(CLIENT_MESSAGES.POLICY_AFTER_DEATH);
      }
      if (!ownerSnapshot.exists) {
        throw new NotFoundException(CLIENT_MESSAGES.TRUSTED_PERSON_NOT_FOUND);
      }
      const currentPerson = currentPersonSnapshot.data();
      if (!currentPersonSnapshot.exists || currentPerson?.role !== "recipient" || currentPerson.ownerUid !== ownerUid) {
        throw new NotFoundException(CLIENT_MESSAGES.TRUSTED_PERSON_NOT_FOUND);
      }

      const now = new Date();
      for (const requestDocument of requestsSnapshot.docs) {
        const request = requestDocument.data();
        if (request.status === "pending") {
          transaction.update(requestDocument.ref, {
            status: "denied",
            decision: "denied",
            decisionByUid: ownerUid,
            decisionAt: now,
            updatedAt: now,
          });
        } else if (["approved", "preauthorized", "active", "released"].includes(request.status)) {
          transaction.update(requestDocument.ref, {
            status: "revoked",
            revokedAt: now,
            updatedAt: now,
          });
        }
      }

      for (const inviteDocument of invitesSnapshot.docs) {
        const invite = inviteDocument.data();
        const belongsToPerson = invite.usedByUid === personUid
          || (invite.status === "pending" && invite.handle === currentPerson.handle);
        if (belongsToPerson && invite.status !== "revoked") {
          transaction.update(inviteDocument.ref, { status: "revoked", revokedAt: now });
        }
      }

      transaction.update(personReference, {
        ownerUid: FieldValue.delete(),
        unregisteredAt: now,
        updatedAt: now,
      });
      writeActivityInTransaction(transaction, ownerUid, ownerUid, {
        action: "recipientUnregistered",
        details: { recipientUid: personUid },
      }, now, db);
    });

    return {
      uid: personUid,
      unregistered: true,
      ...(policyResult ? {
        policyId: policyResult.policyId,
        policyText: policyResult.policyText,
        compiledFacts: policyResult.compiledFacts,
      } : {}),
    };
  }
}
