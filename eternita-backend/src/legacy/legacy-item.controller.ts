import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AuthGuard } from "../auth/auth.guard";
import { RequireRoles } from "../auth/require-roles.decorator";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { LegacyItemService } from "./legacy-item.service";
import {
  createFinalWishesSchema, createLetterOfWishesSchema, editLetterOfWishesSchema, publishLetterOfWishesSchema,
  type CreateFinalWishesDto, type CreateLetterOfWishesDto, type EditLetterOfWishesDto, type PublishLetterOfWishesDto,
} from "./legacy-item.dto";

@Controller("legacy/items/letters-of-wishes")
@UseGuards(AuthGuard)
@ApiTags("Legacy items")
@ApiBearerAuth()
export class LegacyItemController {
  constructor(private readonly items: LegacyItemService) {}

  @Post()
  @RequireRoles("owner")
  create(@Req() request: { uid: string }, @Body(new ZodValidationPipe(createLetterOfWishesSchema)) body: CreateLetterOfWishesDto) {
    return this.items.createLetterOfWishes(request.uid, body);
  }

  @Get()
  @RequireRoles("owner")
  listOwner(@Req() request: { uid: string }) {
    return this.items.listOwnerLetters(request.uid);
  }

  @Get("for-owner/:ownerUid")
  @RequireRoles("recipient")
  listRecipient(@Req() request: { uid: string }, @Param("ownerUid") ownerUid: string) {
    return this.items.listRecipientLetters(request.uid, ownerUid);
  }

  @Get(":itemId")
  @RequireRoles("owner", "recipient")
  getOne(@Req() request: { uid: string }, @Param("itemId") itemId: string, @Query("ownerUid") ownerUid?: string) {
    return this.items.getLetterOfWishes(request.uid, ownerUid ?? request.uid, itemId);
  }

  @Patch(":itemId")
  @RequireRoles("owner")
  edit(@Req() request: { uid: string }, @Param("itemId") itemId: string, @Body(new ZodValidationPipe(editLetterOfWishesSchema)) body: EditLetterOfWishesDto) {
    return this.items.editLetterOfWishes(request.uid, itemId, body);
  }

  @Post(":itemId/publish")
  @RequireRoles("owner")
  publish(@Req() request: { uid: string }, @Param("itemId") itemId: string, @Body(new ZodValidationPipe(publishLetterOfWishesSchema)) body: PublishLetterOfWishesDto) {
    return this.items.publishLetterOfWishes(request.uid, itemId, body.acknowledged, body.disclaimerVersion);
  }

  @Delete(":itemId")
  @RequireRoles("owner")
  hide(@Req() request: { uid: string }, @Param("itemId") itemId: string) {
    return this.items.hideLetterOfWishes(request.uid, itemId);
  }
}

@Controller("legacy/items/final-wishes")
@UseGuards(AuthGuard)
@ApiTags("Legacy items")
@ApiBearerAuth()
export class FinalWishesController {
  constructor(private readonly items: LegacyItemService) {}

  @Post()
  @RequireRoles("owner")
  create(@Req() request: { uid: string }, @Body(new ZodValidationPipe(createFinalWishesSchema)) body: CreateFinalWishesDto) {
    return this.items.createFinalWishes(request.uid, body);
  }

  @Get()
  @RequireRoles("owner")
  listOwner(@Req() request: { uid: string }) {
    return this.items.listOwnerFinalWishes(request.uid);
  }

  @Get("for-owner/:ownerUid")
  @RequireRoles("recipient")
  listRecipient(@Req() request: { uid: string }, @Param("ownerUid") ownerUid: string) {
    return this.items.listRecipientFinalWishes(request.uid, ownerUid);
  }

  @Get(":itemId")
  @RequireRoles("owner", "recipient")
  getOne(@Req() request: { uid: string }, @Param("itemId") itemId: string, @Query("ownerUid") ownerUid?: string) {
    return this.items.getFinalWishes(request.uid, ownerUid ?? request.uid, itemId);
  }

  @Post(":itemId/publish")
  @RequireRoles("owner")
  publish(@Req() request: { uid: string }, @Param("itemId") itemId: string, @Body(new ZodValidationPipe(publishLetterOfWishesSchema)) body: PublishLetterOfWishesDto) {
    return this.items.publishFinalWishes(request.uid, itemId, body.acknowledged, body.disclaimerVersion);
  }

  @Delete(":itemId")
  @RequireRoles("owner")
  hide(@Req() request: { uid: string }, @Param("itemId") itemId: string) {
    return this.items.hideFinalWishes(request.uid, itemId);
  }
}
