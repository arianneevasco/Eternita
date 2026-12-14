export abstract class Entry {
  private readonly entryId: string;
  private readonly entryDate: string;
  private readonly entryText: string;
  private readonly entryTags: string[];

  constructor(id: string, date: string, text: string, tags: string[] = []) {
    if (!id.trim()) {
      throw new Error("Entry id cannot be empty.");
    }

    if (!date.trim()) {
      throw new Error("Entry date cannot be empty.");
    }

    this.entryId = id;
    this.entryDate = date;
    this.entryText = text;
    this.entryTags = [...tags];
  }

  get id(): string {
    return this.entryId;
  }

  get date(): string {
    return this.entryDate;
  }

  get text(): string {
    return this.entryText;
  }

  get tags(): string[] {
    return [...this.entryTags];
  }

  addTag(tag: string): void {
    const cleanTag = tag.trim();

    if (!cleanTag) {
      throw new Error("Tag cannot be empty.");
    }

    if (!this.entryTags.includes(cleanTag)) {
      this.entryTags.push(cleanTag);
    }
  }

  hasTag(tag: string): boolean {
    return this.entryTags.includes(tag.trim());
  }

  abstract describe(): string;

  abstract summarize(): string;

  abstract isReadable(): boolean;
}