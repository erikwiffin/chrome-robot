export interface SignMatch {
  index: number;
  length: number;
  value: string;
}

export interface SignResult {
  id: string;
  group: "vocabulary" | "tone" | "structure" | "content" | "artifacts" | "typography";
  label: string;
  sev: "high" | "med" | "low" | "info";
  wiki: string;
  desc: string;
  matches: SignMatch[];
  count: number;
  /** Signed feature for GPTTrace's scorer; positive leans AI. */
  x: number;
}

export function runSigns(text: string, ctx: { words: number; sentences: number }): SignResult[];
