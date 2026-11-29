import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
jest.mock("@nestjs/swagger", () => ({ ApiPropertyOptional: () => () => undefined }));
import { UpdateProfileDto } from "../src/account/dto/update-profile.dto";
import { ListEntriesQueryDto } from "../src/diary/list-entries-query.dto";

describe("frontend support DTO validation", () => {
  it("accepts profile fields and trims the display name", async () => {
    const dto = plainToInstance(UpdateProfileDto, {
      displayName: "  Alaaya Santos  ",
      reminderTime: "20:00",
      autoLockMinutes: 10,
    });

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.displayName).toBe("Alaaya Santos");
  });

  it("rejects invalid reminder time and auto-lock range", async () => {
    const dto = plainToInstance(UpdateProfileDto, {
      reminderTime: "25:61",
      autoLockMinutes: 0,
    });

    const errors = await validate(dto);
    expect(errors.map((error) => error.property).sort()).toEqual(["autoLockMinutes", "reminderTime"]);
  });

  it("accepts a journal filter and rejects empty or oversized values", async () => {
    expect(await validate(plainToInstance(ListEntriesQueryDto, { journal: "Personal" }))).toHaveLength(0);
    expect(await validate(plainToInstance(ListEntriesQueryDto, { journal: "" }))).not.toHaveLength(0);
    expect(await validate(plainToInstance(ListEntriesQueryDto, { journal: "x".repeat(101) }))).not.toHaveLength(0);
  });
});
