import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { PolicyStorageService } from "./policy-storage.service";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { z } from "zod";
import { ApiBearerAuth, ApiBody, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { RequireRoles } from "../auth/require-roles.decorator";

const createPolicySchema = z.object({
  policyText: z.string().trim().min(1).max(100_000),
});

@Controller("policies")
@UseGuards(AuthGuard)
@ApiTags("Policies")
@ApiBearerAuth()
export class PolicyController {
  constructor(private readonly policyStorage: PolicyStorageService) {}

  @Post()
  @RequireRoles("owner")
  @ApiOperation({ summary: "Create and activate an owner policy" })
  @ApiBody({ schema: { type: "object", required: ["policyText"], properties: { policyText: { type: "string", minLength: 1, maxLength: 100000 } } } })
  @ApiCreatedResponse({ description: "Created policy and compiled facts" })
  async createPolicy(
    @Req() request: any,
    @Body(new ZodValidationPipe(createPolicySchema)) body: { policyText: string },
  ) {
    return this.policyStorage.savePolicy(
      request.uid,
      body.policyText,
    );
  }

  @Get("active")
  @RequireRoles("owner")
  async getActivePolicy(@Req() request: any) {
    return this.policyStorage.getActivePolicy(request.uid);
  }

  @Patch(":policyId")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Update an active owner policy" })
  @ApiBody({ schema: { type: "object", required: ["policyText"], properties: { policyText: { type: "string", minLength: 1, maxLength: 100000 } } } })
  @ApiOkResponse({ description: "Updated policy and compiled facts" })
  @ApiForbiddenResponse({ description: "Only owners may update policies" })
  @ApiNotFoundResponse({ description: "Policy not found" })
  async updatePolicy(@Req() request: any, @Param("policyId") policyId: string,
    @Body(new ZodValidationPipe(createPolicySchema)) body: { policyText: string }) {
    return this.policyStorage.updatePolicy(request.uid, policyId, body.policyText);
  }

  @Delete(":policyId")
  @RequireRoles("owner")
  @ApiOperation({ summary: "Delete an owner policy" })
  @ApiOkResponse({ description: "Policy deleted" })
  @ApiForbiddenResponse({ description: "Only owners may delete policies" })
  @ApiNotFoundResponse({ description: "Policy not found" })
  async deletePolicy(@Req() request: any, @Param("policyId") policyId: string) {
    return this.policyStorage.deletePolicy(request.uid, policyId);
  }

  @Post(":policyId/freeze")
  @RequireRoles("owner")
  async freezePolicy(
    @Req() request: any,
    @Param("policyId") policyId: string,
  ) {
    return this.policyStorage.freezePolicy(request.uid, policyId);
  }
}
