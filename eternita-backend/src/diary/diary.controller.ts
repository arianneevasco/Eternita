import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import { DiaryService } from "./diary.service";
import { AuthGuard } from "../auth/auth.guard";
import { HttpExceptionFilter } from "../common/http-exception.filter";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import {
  createEntrySchema,
  futureMessageSchema,
  FutureMessageDto,
  editFutureMessageSchema,
  EditFutureMessageDto,
  editEntrySchema,
  CreateEntryDto,
  EditEntryDto,
} from "./dto";
import { ApiBadRequestResponse, ApiBearerAuth, ApiBody, ApiCreatedResponse, ApiOperation, ApiQuery, ApiResponse, ApiTags, ApiUnauthorizedResponse } from "@nestjs/swagger";
import { entryAccessSchema, EntryAccessDto, favoriteSchema, FavoriteDto } from "./access.dto";
import { ListEntriesQueryDto } from "./list-entries-query.dto";
import { RequireRoles } from "../auth/require-roles.decorator";
import { moodCalendarQuerySchema, MoodCalendarQueryDto } from "./mood-calendar-query.dto";
import { onThisDayQuerySchema, OnThisDayQueryDto } from "./on-this-day-query.dto";

@Controller("entries")
@UseGuards(AuthGuard)
@UseFilters(HttpExceptionFilter)
@ApiTags("Diary entries")
@ApiBearerAuth()
export class DiaryController {
  constructor(
    private readonly diaryService: DiaryService
  ) {}

  @Post()
  @RequireRoles("owner")
  @ApiOperation({ summary: "Create a diary entry" })
  @ApiBody({ schema: { type: "object", required: ["title", "originalText", "journal", "entryDate", "entryTime", "mood"], properties: { title: { type: "string", minLength: 1, maxLength: 200 }, originalText: { type: "string", minLength: 1, maxLength: 20000 }, journal: { type: "string", minLength: 1, maxLength: 100 }, entryDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, entryTime: { type: "string", pattern: "^\\d{2}:\\d{2}$" }, releaseDate: { type: "string" }, mood: { type: "integer", minimum: 1, maximum: 5 }, people: { type: "array", items: { type: "string" } }, tags: { type: "array", items: { type: "string" } }, isFavorite: { type: "boolean" }, isDraft: { type: "boolean", default: true } } } })
  @ApiCreatedResponse({ description: "Entry document with generated identifiers, version and hash fields" })
  @ApiBadRequestResponse({ description: "Invalid request data" })
  create(
    @Req() request: any,
    @Body(new ZodValidationPipe(createEntrySchema))
    body: CreateEntryDto
  ) {
    return this.diaryService.createEntry(
      request.uid,
      body
    );
  }

  @Post("future-messages")
  @RequireRoles("owner")
  createFutureMessage(@Req() request: any, @Body(new ZodValidationPipe(futureMessageSchema)) body: FutureMessageDto) {
    return this.diaryService.createFutureMessage(request.uid, body);
  }

  @Get("future-messages")
  @RequireRoles("owner")
  listFutureMessages(@Req() request: any) {
    return this.diaryService.listFutureMessages(request.uid);
  }

  @Patch("future-messages/:entryId")
  @RequireRoles("owner")
  editFutureMessage(@Req() request: any, @Param("entryId") entryId: string, @Body(new ZodValidationPipe(editFutureMessageSchema)) body: EditFutureMessageDto) {
    return this.diaryService.editFutureMessage(request.uid, entryId, body);
  }

  @Post("future-messages/:entryId/publish")
  @RequireRoles("owner")
  publishFutureMessage(@Req() request: any, @Param("entryId") entryId: string) {
    return this.diaryService.publishFutureMessage(request.uid, entryId);
  }

  @Get()
  @RequireRoles("owner")
  @ApiOperation({ summary: "List the authenticated owner's visible diary entries, optionally filtered by journal" })
  @ApiQuery({ name: "journal", required: false, example: "Personal" })
  @ApiResponse({ status: 200, description: "Array of visible entry documents sorted newest first" })
  @ApiBadRequestResponse({ description: "Invalid journal filter" })
  @ApiUnauthorizedResponse({ description: "Missing, invalid, or expired Firebase ID token" })
  list(@Req() request: any, @Query() query: ListEntriesQueryDto) {
    return this.diaryService.listEntries(request.uid, query.journal);
  }

  @Get("journals")
  @RequireRoles("owner")
  @ApiOperation({ summary: "List journals represented by the owner's visible entries" })
  @ApiResponse({ status: 200, schema: { example: { journals: ["Personal", "Family"] } } })
  @ApiUnauthorizedResponse({ description: "Missing, invalid, or expired Firebase ID token" })
  journals(@Req() request: any) {
    return this.diaryService.listJournals(request.uid);
  }

  @Get("mood-calendar")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Get the authenticated owner's visible entry moods grouped by date" })
  @ApiQuery({ name: "startDate", required: false, description: "Inclusive start date in YYYY-MM-DD format.", example: "2026-11-01" })
  @ApiQuery({ name: "endDate", required: false, description: "Inclusive end date in YYYY-MM-DD format.", example: "2026-11-30" })
  @ApiQuery({ name: "journal", required: false, description: "Exact journal name filter.", example: "Personal" })
  @ApiResponse({ status: 200, schema: { example: { days: [{ date: "2026-11-29", entries: [{ entryId: "entry-123", mood: 4, journal: "Personal", entryTime: "20:30", createdAt: "2026-11-29T12:30:00.000Z" }] }], totalEntries: 1 } } })
  @ApiBadRequestResponse({ description: "Invalid date range or journal query." })
  @ApiUnauthorizedResponse({ description: "Missing, invalid, or expired Firebase ID token" })
  moodCalendar(
    @Req() request: any,
    @Query(new ZodValidationPipe(moodCalendarQuerySchema)) query: MoodCalendarQueryDto,
  ) {
    return this.diaryService.listMoodCalendar(request.uid, query);
  }

  @Get("mood-insights")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Get the owner's monthly average moods and most frequent writing weekday" })
  @ApiResponse({ status: 200, schema: { example: {
    monthlyAverages: [{ month: "2026-11", averageMood: 4.25, entryCount: 4 }],
    bestWeekday: { weekdays: ["Monday"], entryCount: 5 },
  } } })
  moodInsights(@Req() request: any) {
    return this.diaryService.getMoodInsights(request.uid);
  }

  @Get("on-this-day")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Get the authenticated owner's visible entries from this calendar day in previous years" })
  @ApiQuery({ name: "date", required: false, description: "Reference date in YYYY-MM-DD format; defaults to the server's current date.", example: "2026-11-29" })
  @ApiResponse({ status: 200, schema: { example: { date: "2026-11-29", entries: [{ entryId: "entry-123", title: "A family memory", entryDate: "2024-11-29", entryTime: "20:30", journal: "Personal", mood: 4, createdAt: "2024-11-29T12:30:00.000Z" }], totalEntries: 1 } } })
  @ApiBadRequestResponse({ description: "Invalid reference date or unknown query field." })
  @ApiUnauthorizedResponse({ description: "Missing, invalid, or expired Firebase ID token" })
  onThisDay(
    @Req() request: any,
    @Query(new ZodValidationPipe(onThisDayQuerySchema)) query: OnThisDayQueryDto,
  ) {
    return this.diaryService.listOnThisDay(request.uid, query.date);
  }

  @Get("constellation/:personHandle")
  @RequireRoles("owner", "recipient")
  @ApiOperation({ summary: "List published entries connected to one person handle" })
  @ApiResponse({ status: 200, description: "Entries that form the selected person's constellation" })
  constellation(
    @Req() request: any,
    @Param("personHandle") personHandle: string,
    @Query("ownerUid") ownerUid?: string,
  ) {
    const effectiveOwnerUid = ownerUid ?? request.uid;
    return this.diaryService.listConstellationEntries(effectiveOwnerUid, personHandle, request.uid);
  }

  @Get(":entryId")
  @RequireRoles("owner", "recipient")
  @ApiOperation({ summary: "Get an entry under owner or policy-controlled access" })
  @ApiQuery({ name: "ownerUid", required: false, example: "owner-uid" })
  @ApiQuery({ name: "access", required: false, enum: ["existence", "summary", "full"], example: "full" })
  @ApiBadRequestResponse({ description: "Invalid access query value" })
  getOne(
    @Req() request: any,
    @Param("entryId") entryId: string,
    @Query("ownerUid") ownerUid?: string,
    @Query("access", new ZodValidationPipe(entryAccessSchema)) access: EntryAccessDto = "full",
  ) {
    return this.diaryService.getEntryForViewer(
      request.uid,
      ownerUid ?? request.uid,
      entryId,
      access,
    );
  }

  @Patch(":entryId")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Edit an unpublished draft entry" })
  @ApiResponse({ status: 200, schema: { example: { entryId: "entry-123", currentVersion: 2, updatedAt: "2026-11-28T10:30:00.000Z" } } })
  @ApiBadRequestResponse({ description: "Invalid request data" })
  edit(
    @Req() request: any,
    @Param("entryId") entryId: string,
    @Body(new ZodValidationPipe(editEntrySchema))
    body: EditEntryDto,
  ) {
    return this.diaryService.editEntry(
      request.uid,
      request.uid,
      entryId,
      body
    );
  }

  @Post(":entryId/publish")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Publish a draft into the owner's append-only hash chain" })
  @ApiCreatedResponse({ schema: { example: { entryId: "entry-123", previousHash: "GENESIS", entryHash: "sha256-hex", sequence: 1, publishedAt: "2026-11-28T10:30:00.000Z" } } })
  publish(
    @Req() request: any,
    @Param("entryId") entryId: string,
  ) {
    return this.diaryService.publishDraft(request.uid, request.uid, entryId);
  }

  @Patch(":entryId/favorite")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Set an entry's favorite state" })
  @ApiBody({ schema: { type: "object", additionalProperties: false, required: ["isFavorite"], properties: { isFavorite: { type: "boolean", example: true } } } })
  @ApiResponse({ status: 200, schema: { example: { entryId: "entry-123", isFavorite: true } } })
  @ApiBadRequestResponse({ description: "Invalid request data" })
  favorite(
    @Req() request: any,
    @Param("entryId") entryId: string,
    @Body(new ZodValidationPipe(favoriteSchema)) body: FavoriteDto,
  ) {
    return this.diaryService.setFavorite(
      request.uid,
      request.uid,
      entryId,
      body.isFavorite
    );
  }

  @Delete(":entryId")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Hide an entry from the owner's visible diary list" })
  @ApiResponse({ status: 200, schema: { example: { entryId: "entry-123", tombstoneId: "hide_entry-123", sequence: 4, entryHash: "sha256-hex", isHidden: true } } })
  hide(
    @Req() request: any,
    @Param("entryId") entryId: string,
  ) {
    return this.diaryService.hideEntry(
      request.uid,
      request.uid,
      entryId
    );
  }

  @Get(":entryId/versions")
  @RequireRoles("owner")
  @ApiOperation({ summary: "List the owner's saved draft versions" })
  @ApiResponse({ status: 200, description: "Array of entry version snapshots" })
  versions(
    @Req() request: any,
    @Param("entryId") entryId: string
  ) {
    return this.diaryService.listVersions(
      request.uid,
      entryId
    );
  }
}
