import "reflect-metadata";

export const ALLOW_UNVERIFIED_EMAIL = "allow_unverified_email";

export function AllowUnverifiedEmail() {
  return (_target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor) => {
    Reflect.defineMetadata(ALLOW_UNVERIFIED_EMAIL, true, descriptor.value);
  };
}
