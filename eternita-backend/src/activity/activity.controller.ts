import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBadRequestResponse, ApiBearerAuth, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from "@nestjs/swagger";
import { AuthGuard } from "../auth/auth.guard";
import { RequireRoles } from "../auth/require-roles.decorator";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { ActivityQueryDto, activityQuerySchema } from "./activity.dto";
import { ActivityService } from "./activity.service";

@Controller("activity")
@UseGuards(AuthGuard)
@ApiTags("Activity")
@ApiBearerAuth()
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get()
  @RequireRoles("owner")
  @ApiOperation({ summary: "List the authenticated owner's activity log" })
  @ApiQuery({ name: "limit", required: false, description: "Page size, 1–100 (default 20).", example: 20 })
  @ApiQuery({ name: "cursor", required: false, description: "activityId returned as nextCursor by the previous page." })
  @ApiQuery({ name: "action", required: false, description: "Exact action name filter.", example: "deathReportSubmitted" })
  @ApiOkResponse({ schema: { example: { items: [{ activityId: "activity-123", action: "deathReportSubmitted", actorUid: "recipient-uid", createdAt: "2026-11-29T12:00:00.000Z", details: { reportId: "report-123" } }], nextCursor: null } } })
  @ApiBadRequestResponse({ description: "Invalid limit, cursor, or action query value." })
  async list(
    @Req() request: { uid: string },
    @Query(new ZodValidationPipe(activityQuerySchema)) query: ActivityQueryDto,
  ) {
    return this.activityService.list(request.uid, query);
  }
}
