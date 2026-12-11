import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  UseGuards,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { getDb } from "../config/firebase";
import { initializeFirebase } from "../config/firebase";
import { AuthGuard } from "../auth/auth.guard";
import { RegisterOwnerDto } from "./dto/register-owner.dto";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import { ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOperation, ApiResponse, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { RequireRoles } from "../auth/require-roles.decorator";
import { getDeathReportState } from "./trigger-state";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { writeActivityInTransaction } from "../activity/activity.service";
import { createHash } from "node:crypto";
import { z } from "zod";
import { ZodValidationPipe } from "../common/zod-validation.pipe";

const sessionStartedSchema = z.object({ sessionId: z.string().uuid() }).strict();

@Controller("auth")
@ApiTags("Authentication and profile")
export class AccountController {
  @Get("death-trigger")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get the authenticated owner's death trigger status" })
  @RequireRoles("owner")
  @UseGuards(AuthGuard)
  async deathTriggerStatus(@Req() request: any) {
    const db = getDb();
    const snapshot = await db.collection("users").doc(request.uid).get();
    if (!snapshot.exists) throw new NotFoundException(CLIENT_MESSAGES.PROFILE_NOT_FOUND);
    const profile = snapshot.data() ?? {};
    const confirmedAt = profile.deathConfirmedAt;
    const triggerDate = confirmedAt && typeof confirmedAt.toDate === "function"
      ? confirmedAt.toDate().toISOString()
      : confirmedAt instanceof Date ? confirmedAt.toISOString() : null;
    const state = await getDeathReportState(db, request.uid, profile.deceased === true);
    return { state: state.deathReportState, triggerDate, confirmAfter: state.confirmAfter };
  }

  @Post("session-started")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Record a session start once per client session" })
  async sessionStarted(@Req() request: any, @Body(new ZodValidationPipe(sessionStartedSchema)) body: { sessionId: string }) {
    const db = getDb();
    const sessionIdHash = createHash("sha256").update(body.sessionId, "utf8").digest("hex");
    const reference = db.collection("users").doc(request.uid).collection("activity").doc(`session-${sessionIdHash}`);
    try {
      const recorded = await db.runTransaction(async (transaction) => {
        const existing = await transaction.get(reference);
        if (existing.exists) return false;
        const now = new Date();
        transaction.create(reference, {
          activityId: reference.id,
          ownerUid: request.uid,
          actorUid: request.uid,
          action: "sessionStarted",
          createdAt: now,
          details: { sessionIdHash },
        });
        return true;
      });
      return { recorded };
    } catch {
      // This telemetry endpoint must never turn an otherwise authenticated
      // session into an authentication failure.
      return { recorded: false };
    }
  }

  @Post("register-owner")
  @ApiOperation({ summary: "Register an owner and create their profile" })
  @ApiBody({ type: RegisterOwnerDto })
  @ApiCreatedResponse({ schema: { example: { uid: "firebase-uid", role: "owner", name: "Owner Name", handle: "owner" } } })
  async registerOwner(@Body() body: RegisterOwnerDto) {
    initializeFirebase();
    const { getAuth } = await import("firebase-admin/auth");
    const auth = getAuth();
    let user: Awaited<ReturnType<typeof auth.createUser>>;

    try {
      user = await auth.createUser({
        email: body.email,
        password: body.password,
        displayName: body.displayName,
      });
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === "auth/email-already-exists") {
        throw new ConflictException(CLIENT_MESSAGES.EMAIL_ALREADY_EXISTS);
      }
      if (code === "auth/invalid-email" || code === "auth/weak-password") {
        throw new BadRequestException(CLIENT_MESSAGES.INVALID_CREDENTIALS);
      }
      throw error;
    }

    const db = getDb();
    const uid = user.uid;
    const userRef = db.collection("users").doc(uid);
    const now = new Date();
    const handle = body.email
      .split("@", 1)[0]
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_")
      .replace(/^_+|_+$/g, "") || uid;

    try {
      await db.runTransaction(async (transaction) => {
        transaction.create(userRef, {
        role: "owner",
        name: body.displayName,
        handle,
        deceased: false,
        settings: {
          reminderTime: "20:00",
          autoLockMinutes: 5,
          darkMode: false,
        },
        lastSeq: 0,
        lastHash: "0".repeat(64),
        createdAt: now,
      });
        writeActivityInTransaction(transaction, uid, uid, {
          action: "registerOwner", details: { ownerUid: uid },
        }, now, db);
      });
    } catch (error) {
      await auth.deleteUser(uid).catch(() => undefined);
      throw error;
    }

    return {
      uid,
      role: "owner",
      name: body.displayName,
      handle,
    };
  }

  @Get("me")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get the authenticated user's profile" })
  @UseGuards(AuthGuard)
  async me(@Req() request: any) {
    const db = getDb();
    const uid = request.uid;

    const snapshot = await db.collection("users").doc(uid).get();

    if (!snapshot.exists) {
      return {
        error: "Register an Alaala profile first",
      };
    }

    const profile = snapshot.data();
    const deathConfirmedAt = profile?.deathConfirmedAt;
    const deathConfirmedDate = deathConfirmedAt && typeof deathConfirmedAt.toDate === "function"
      ? deathConfirmedAt.toDate()
      : deathConfirmedAt instanceof Date
        ? deathConfirmedAt
        : null;

    if (profile?.role !== "owner") {
      return {
        uid,
        role: profile?.role,
        ownerUid: profile?.ownerUid,
        name: profile?.name,
        handle: profile?.handle,
        settings: profile?.settings,
      };
    }

    const reportState = await getDeathReportState(
      db,
      uid,
      profile.deceased === true,
    );

    return {
      uid,
      role: profile.role,
      name: profile.name,
      handle: profile.handle,
      settings: profile.settings,
      deceased: profile.deceased === true,
      deathConfirmedAt: deathConfirmedDate?.toISOString() ?? null,
      deathReportState: reportState.deathReportState,
      confirmAfter: reportState.confirmAfter,
    };
  }

  @Patch("me")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Update the authenticated owner's profile settings" })
  @ApiBody({ type: UpdateProfileDto })
  @ApiResponse({ status: 200, schema: { example: { uid: "firebase-uid", role: "owner", name: "Alaaya Santos", handle: "owner", settings: { reminderTime: "20:00", autoLockMinutes: 10, darkMode: false } } } })
  @ApiBadRequestResponse({ description: "Invalid request data" })
  @ApiUnauthorizedResponse({ description: "Missing, invalid, or expired Firebase ID token" })
  @ApiForbiddenResponse({ description: "Only owner profiles can be updated through this route" })
  @ApiNotFoundResponse({ description: "Profile not found" })
  @RequireRoles("owner")
  @UseGuards(AuthGuard)
  async updateMe(@Req() request: any, @Body() body: UpdateProfileDto) {
    const db = getDb();
    const userRef = db.collection("users").doc(request.uid);
    const snapshot = await userRef.get();

    if (!snapshot.exists) throw new NotFoundException(CLIENT_MESSAGES.PROFILE_NOT_FOUND);
    const profile = snapshot.data() as Record<string, any>;
    if (profile.role !== "owner") {
      throw new ForbiddenException(CLIENT_MESSAGES.OWNER_PROFILE_ONLY);
    }
    if (body.displayName === undefined && body.reminderTime === undefined && body.autoLockMinutes === undefined) {
      throw new BadRequestException({ message: CLIENT_MESSAGES.INVALID_REQUEST, errors: { body: [CLIENT_MESSAGES.FIELD_REQUIRED] } });
    }

    const settings = {
      ...(profile.settings ?? {}),
      ...(body.reminderTime !== undefined ? { reminderTime: body.reminderTime } : {}),
      ...(body.autoLockMinutes !== undefined ? { autoLockMinutes: body.autoLockMinutes } : {}),
    };
    const changedFields = [
      ...(body.displayName !== undefined ? ["displayName"] : []),
      ...(body.reminderTime !== undefined ? ["reminderTime"] : []),
      ...(body.autoLockMinutes !== undefined ? ["autoLockMinutes"] : []),
    ];
    const now = new Date();
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(userRef);
      if (!current.exists) throw new NotFoundException(CLIENT_MESSAGES.PROFILE_NOT_FOUND);
      transaction.update(userRef, {
        ...(body.displayName !== undefined ? { name: body.displayName } : {}),
        settings,
      });
      writeActivityInTransaction(transaction, request.uid, request.uid, {
        action: "profileUpdated", details: { changedFields },
      }, now, db);
      if (body.autoLockMinutes !== undefined) {
        writeActivityInTransaction(transaction, request.uid, request.uid, {
          action: "securitySettingsChanged", details: { changedFields: ["autoLockMinutes"] },
        }, now, db);
      }
    });

    return {
      uid: request.uid,
      role: profile.role,
      name: body.displayName ?? profile.name,
      handle: profile.handle,
      settings,
    };
  }
}
