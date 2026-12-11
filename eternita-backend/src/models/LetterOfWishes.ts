import { Entry } from "./Entry";
import { isLetterReleaseDateReached } from "../diary/letter-release-date";

export class LetterOfWishes extends Entry {
  private readonly letterReleaseDate: string;
  private readonly letterRecipient: string;

  constructor(
    id: string,
    date: string,
    text: string,
    releaseDate: string,
    recipient: string,
    tags: string[] = []
  ) {
    super(id, date, text, tags);

    if (!releaseDate.trim()) {
      throw new Error("Release date cannot be empty.");
    }

    if (!recipient.trim()) {
      throw new Error("Recipient cannot be empty.");
    }

    this.letterReleaseDate = releaseDate;
    this.letterRecipient = recipient;
  }

  get releaseDate(): string {
    return this.letterReleaseDate;
  }

  get recipient(): string {
    return this.letterRecipient;
  }

  describe(): string {
    return `Letter of wishes for ${this.recipient}, to be released on ${this.releaseDate}: ${this.text}`;
  }

  summarize(): string {
    return `A letter of wishes for ${this.recipient}, scheduled for release on ${this.releaseDate}.`;
  }

  isReadable(): boolean {
    return this.text.trim().length > 0 && isLetterReleaseDateReached(this.releaseDate);
  }
}
