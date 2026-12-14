export class AccessDenied extends Error {
  constructor(public readonly reason: string) {
    super('ACCESS_DENIED');
    this.name = 'AccessDenied';
    Object.setPrototypeOf(this, AccessDenied.prototype);
  }
}