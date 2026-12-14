import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { getDb } from "../config/firebase";
import { ConstellationPhotoController } from "./constellation-photo.controller";
import { ConstellationPhotoService } from "./constellation-photo.service";
import { CloudinaryConstellationPhotoStorage } from "./cloudinary-constellation-photo.storage";

@Module({
  imports: [AuthModule],
  controllers: [ConstellationPhotoController],
  providers: [
    CloudinaryConstellationPhotoStorage,
    {
      provide: ConstellationPhotoService,
      useFactory: (storage: CloudinaryConstellationPhotoStorage) =>
        new ConstellationPhotoService(getDb(), storage),
      inject: [CloudinaryConstellationPhotoStorage],
    },
  ],
})
export class ConstellationPhotoModule {}
