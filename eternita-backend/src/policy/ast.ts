export const WRITING_MODES = [
  "verbatim",
  "lightfix",
  "review",
] as const;

export type WritingMode = typeof WRITING_MODES[number];

export interface SeeStatement {
  type: "see";
  allow: boolean;
  kind: "existence" | "summary" | "full";
  by: "mentions" | "tag";
  value: string;
  line: number;
}

export interface ReleaseStatement {
  type: "release";
  title: string;
  to: string;
  on: string;
  comparison: ">=" | "on";
  line: number;
}

export interface CustodyStatement {
  type: "custody";
  to: string;
  condition?: { kind: "trustee-unavailable"; days: number };
  line: number;
}

export interface ModeStatement {
  type: "mode";
  mode: WritingMode;
  line: number;
}

export type PolicyStatement =
  | SeeStatement
  | ReleaseStatement
  | CustodyStatement
  | ModeStatement;

export interface Protocol {
  name: string;
  statements: PolicyStatement[];
  line: number;
}

export interface PolicyProgram {
  protocols: Protocol[];
}
