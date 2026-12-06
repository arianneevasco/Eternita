import { Body, Controller, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiBody, ApiOperation, ApiTags } from "@nestjs/swagger";
import { RequireRoles } from "../auth/require-roles.decorator";
import { AuthGuard } from "../auth/auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import {
  lifeStorySummarySchema,
  monthlySummarySchema,
  type LifeStorySummaryDto,
  type MonthlySummaryDto,
  type WeeklySummaryDto,
  weeklySummarySchema,
} from "./memory-summary.dto";
import { MemorySummaryService } from "./memory-summary.service";

@Controller("entries/summaries")
@UseGuards(AuthGuard)
@ApiTags("Memory summaries")
@ApiBearerAuth()
export class MemorySummaryController {
  constructor(private readonly summaries: MemorySummaryService) {}

  @Post("weekly")
  @RequireRoles("owner", "recipient")
  @ApiOperation({ summary: "Summarize permitted memories for a Monday-Sunday week in Asia/Manila" })
  @ApiBody({ schema: { type: "object", additionalProperties: false, required: ["weekOf"], properties: { ownerUid: { type: "string", minLength: 1 }, weekOf: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } } } })
  weekly(@Req() request: { uid: string }, @Body(new ZodValidationPipe(weeklySummarySchema)) body: WeeklySummaryDto) {
    return this.summaries.summarizeWeekly(request.uid, body.ownerUid ?? request.uid, body.weekOf);
  }

  @Post("monthly")
  @RequireRoles("owner", "recipient")
  @ApiOperation({ summary: "Summarize important permitted memories for a calendar month in Asia/Manila" })
  @ApiBody({ schema: { type: "object", additionalProperties: false, required: ["month"], properties: { ownerUid: { type: "string", minLength: 1 }, month: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" } } } })
  monthly(@Req() request: { uid: string }, @Body(new ZodValidationPipe(monthlySummarySchema)) body: MonthlySummaryDto) {
    return this.summaries.summarizeMonthly(request.uid, body.ownerUid ?? request.uid, body.month);
  }

  @Post("life-story")
  @RequireRoles("owner", "recipient")
  @ApiOperation({ summary: "Summarize the owner's favorite permitted entries as a life story" })
  @ApiBody({ schema: { type: "object", additionalProperties: false, properties: { ownerUid: { type: "string", minLength: 1 } } } })
  lifeStory(@Req() request: { uid: string }, @Body(new ZodValidationPipe(lifeStorySummarySchema)) body: LifeStorySummaryDto) {
    return this.summaries.summarizeLifeStory(request.uid, body.ownerUid ?? request.uid);
  }
}
