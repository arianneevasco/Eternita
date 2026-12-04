import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { getDb } from "../config/firebase";
import "reflect-metadata";

export type AccountRole = "owner" | "recipient";
export const REQUIRED_ROLES = "required_account_roles";

@Injectable()
export class RoleGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const controller = context.getClass();
    const requiredRoles = Reflect.getMetadata(REQUIRED_ROLES, handler)
      ?? Reflect.getMetadata(REQUIRED_ROLES, controller) as AccountRole[] | undefined;

    if (!requiredRoles?.length) return true;

    const request = context.switchToHttp().getRequest<{ uid?: string }>();
    if (!request.uid) throw new ForbiddenException();

    const profile = await getDb().collection("users").doc(request.uid).get();
    if (!profile.exists) throw new NotFoundException("Profile not found.");

    const role = profile.data()?.role;
    if (!requiredRoles.includes(role)) throw new ForbiddenException();

    return true;
  }
}
