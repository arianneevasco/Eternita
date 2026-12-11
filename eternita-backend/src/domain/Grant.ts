export type GrantAction = "existence" | "summary" | "full" | "metadata" | "quotation";

export type GrantEffect = "allow" | "deny";

export type GrantTopic =
  | { type: "mentioning"; value: string }
  | { type: "tagged"; value: string };

export class Grant {
  private readonly grantTopic: GrantTopic;

  constructor(
    public readonly id: string,
    public readonly action: GrantAction,
    topic: GrantTopic,
    public readonly effect: GrantEffect
  ) {
    this.grantTopic = Object.freeze({ ...topic });
  }

  get topic(): GrantTopic {
    return { ...this.grantTopic };
  }

  matches(action: GrantAction, topic: GrantTopic): boolean {
    return (
      this.action === action &&
      this.grantTopic.type === topic.type &&
      this.grantTopic.value === topic.value
    );
  }

  isAllow(): boolean {
    return this.effect === "allow";
  }

  isDeny(): boolean {
    return this.effect === "deny";
  }
}