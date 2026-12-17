export interface TextStatistics {
  charCount: number;
  wordCount: number;
  sentCount: number;
  avgLen: number;
  sdLen: number;
  burstiness: number;
  ttr: number;
  paraCv: number | null;
  paraCount: number;
  topRepeats: [string, number][];
}

export interface StatEvidence {
  id: string;
  group: "statistics";
  label: string;
  /** Signed feature; positive leans AI. */
  x: number;
  detail: string;
}

export function statistics(text: string): TextStatistics;
export function statEvidence(stats: TextStatistics): StatEvidence[];
