// GPTTrace's writing cues: pattern checks (many from Wikipedia's "Signs of
// AI writing") and text statistics. They explain, they don't decide: on
// GPTTrace's labelled data they reach a cross-validated AUC of about 0.8,
// far below the neural model, so the verdict never uses them.

import { runSigns, type SignResult } from "../vendor/gpttrace/signs.js";
import { statEvidence, statistics, type StatEvidence, type TextStatistics } from "../vendor/gpttrace/stats.js";

export type { SignResult, StatEvidence };

export interface Cues {
  signs: SignResult[];
  stats: TextStatistics;
  /** Statistics read as evidence (only for texts of 80+ words). */
  statNotes: StatEvidence[];
}

const SEVERITY = { high: 0, med: 1, low: 2, info: 3 } as const;

export function findCues(text: string): Cues {
  const stats = statistics(text);
  const signs = runSigns(text, { words: stats.wordCount, sentences: stats.sentCount })
    // Signs whose feature is 0 (e.g. a single em dash) don't lean either way.
    .filter((s) => s.x > 0)
    .sort((a, b) => SEVERITY[a.sev] - SEVERITY[b.sev] || b.x - a.x);
  return { signs, stats, statNotes: statEvidence(stats) };
}

export const GROUP_COLOR: Record<SignResult["group"], string> = {
  vocabulary: "#7c3aed",
  tone: "#d97706",
  structure: "#2563eb",
  content: "#0891b2",
  artifacts: "#dc2626",
  typography: "#64748b",
};
