import { IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";
import { ApiPropertyOptional } from "@nestjs/swagger";

export class ListEntriesQueryDto {
  @ApiPropertyOptional({ example: "Personal", maxLength: 100 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  journal?: string;
}
