export class AmbiguousName extends Error {
  constructor(public readonly reference: string) {
    super('AMBIGUOUS_NAME');
    this.name = 'AmbiguousName';
    Object.setPrototypeOf(this, AmbiguousName.prototype);
  }
}