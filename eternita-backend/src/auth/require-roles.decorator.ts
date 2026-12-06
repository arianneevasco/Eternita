import { UseGuards } from "@nestjs/common";
import { ApiExtension, ApiForbiddenResponse, ApiNotFoundResponse } from "@nestjs/swagger";
import { AccountRole, REQUIRED_ROLES, RoleGuard } from "./role.guard";

export function RequireRoles(...roles: AccountRole[]) {
  return (target: object, propertyKey: string | symbol, descriptor: PropertyDescriptor) => {
    const handler = descriptor.value as object;
    Reflect.defineMetadata(REQUIRED_ROLES, roles, handler);
    UseGuards(RoleGuard)(target, propertyKey, descriptor);
    ApiExtension("x-required-roles", roles)(target, propertyKey, descriptor);
    ApiForbiddenResponse({
      description: `Authenticated profile must have one of these roles: ${roles.join(", ")}.`,
      schema: {
        example: {
          statusCode: 403,
          code: "FORBIDDEN",
          message: "You are not authorized to perform this action.",
        },
      },
    })(target, propertyKey, descriptor);
    ApiNotFoundResponse({
      description: "A profile is required for this operation.",
      schema: {
        example: {
          statusCode: 404,
          code: "NOT_FOUND",
          message: "The requested resource was not found.",
        },
      },
    })(target, propertyKey, descriptor);
  };
}
