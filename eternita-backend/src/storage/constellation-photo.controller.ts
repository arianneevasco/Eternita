import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiConsumes, ApiTags } from "@nestjs/swagger";
import { AuthGuard } from "../auth/auth.guard";
import { CLIENT_MESSAGES } from "../config/error-messages.constants";
import { RequireRoles } from "../auth/require-roles.decorator";
import {
  ConstellationPhotoService,
  MAX_CONSTELLATION_PHOTO_BYTES,
  type ConstellationPhotoFile,
} from "./constellation-photo.service";

@Controller("entries/:entryId/constellation-photo")
@UseGuards(AuthGuard)
@ApiTags("Constellation")
@ApiBearerAuth()
export class ConstellationPhotoController {
  constructor(private readonly photos: ConstellationPhotoService) {}

  @Get()
  @RequireRoles("owner")
  get(@Req() request: { uid: string }, @Param("entryId") entryId: string) {
    return this.photos.get(request.uid, entryId);
  }

  @Get("image")
  @RequireRoles("owner")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async getImage(@Req() request: { uid: string }, @Param("entryId") entryId: string) {
    const image = await this.photos.getImage(request.uid, entryId);
    return new StreamableFile(image.buffer, {
      type: image.contentType,
      disposition: "inline",
      length: image.buffer.length,
    });
  }

  @Post()
  @RequireRoles("owner")
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(FileInterceptor("photo", { limits: { fileSize: MAX_CONSTELLATION_PHOTO_BYTES, files: 1 } }))
  upload(
    @Req() request: { uid: string },
    @Param("entryId") entryId: string,
    @UploadedFile() file?: ConstellationPhotoFile,
  ) {
    if (!file) throw new BadRequestException(CLIENT_MESSAGES.CONSTELLATION_PHOTO_REQUIRED);
    return this.photos.upload(request.uid, entryId, file);
  }

  @Delete()
  @RequireRoles("owner")
  remove(@Req() request: { uid: string }, @Param("entryId") entryId: string) {
    return this.photos.remove(request.uid, entryId);
  }
}
