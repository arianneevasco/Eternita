import { Entry } from "./Entry";

export class DiaryEntry extends Entry {
  private readonly entryMood: number;

  constructor(
    id: string,
    date: string,
    text: string,
    tags: string[] = [],
    mood: number = 3
  ) {
    super(id, date, text, tags);

    if (!Number.isInteger(mood) || mood < 1 || mood > 5) {
      throw new Error("Mood must be an integer from 1 to 5.");
    }

    this.entryMood = mood;
  }

  get mood(): number {
    return this.entryMood;
  }

  describe(): string {
    return `Diary entry from ${this.date}: ${this.text}`;
  }

  summarize(): string {
    const firstSentence = this.text.split(".")[0].trim();

    return firstSentence || "No summary available.";
  }

  isReadable(): boolean {
    return this.text.trim().length > 0;
  }
}