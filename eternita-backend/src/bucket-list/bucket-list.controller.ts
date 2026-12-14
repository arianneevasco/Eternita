import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AuthGuard } from "../auth/auth.guard";
import { RequireRoles } from "../auth/require-roles.decorator";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import {
  createBucketItemSchema,
  listBucketItemsQuerySchema,
  updateBucketItemSchema,
  type CreateBucketItemDto,
  type ListBucketItemsQueryDto,
  type UpdateBucketItemDto,
} from "./dto";
import { BucketListService } from "./bucket-list.service";

@Controller("bucket-list")
@UseGuards(AuthGuard)
@ApiTags("Bucket list")
@ApiBearerAuth()
export class BucketListController {
  constructor(private readonly bucketList: BucketListService) {}

  @Post()
  @RequireRoles("owner")
  create(@Req() request: { uid: string }, @Body(new ZodValidationPipe(createBucketItemSchema)) body: CreateBucketItemDto) {
    return this.bucketList.create(request.uid, body);
  }

  @Get()
  @RequireRoles("owner")
  list(@Req() request: { uid: string }, @Query(new ZodValidationPipe(listBucketItemsQuerySchema)) query: ListBucketItemsQueryDto) {
    return this.bucketList.list(request.uid, query.status);
  }

  @Get("shared/:ownerUid")
  @RequireRoles("recipient")
  listShared(@Req() request: { uid: string }, @Param("ownerUid") ownerUid: string) {
    return this.bucketList.listShared(ownerUid, request.uid);
  }

  @Patch(":id")
  @RequireRoles("owner")
  update(@Req() request: { uid: string }, @Param("id") id: string, @Body(new ZodValidationPipe(updateBucketItemSchema)) body: UpdateBucketItemDto) {
    return this.bucketList.update(request.uid, id, body);
  }

  @Delete(":id")
  @RequireRoles("owner")
  remove(@Req() request: { uid: string }, @Param("id") id: string) {
    return this.bucketList.remove(request.uid, id);
  }
}
