// AI-text detection: the shape of what the local detector host returns
// (detector/detector.py) and how the extension turns its logit into a
// percentage and a verdict.

/** Everything the detector host returns for one check. */
export interface DetectorOutput {
  model: {
    repo: string;
    revision: string;
    labels: string[];
    max_tokens: number;
    device: string | null;
    dtype: string;
    torch?: string;
    transformers?: string;
  };
  input: {
    chars: number;
    words: number;
    tokens: number;
    normalization: { changed: boolean; invisible_chars_removed: number; lookalikes_mapped: number | null };
  };
  chunking: { chunks: number; max_tokens_per_chunk: number; aggregation: string };
  overall: { logit: number; p_machine: number };
  chunks: DetectorChunk[];
  timing_ms: { model_load: number; tokenize: number; inference: number };
  /** Present only when normalization changed the text; chunk offsets index into it. */
  normalized_text?: string;
}

export interface DetectorChunk {
  index: number;
  token_start: number;
  token_end: number;
  tokens: number;
  /** Offsets in Unicode code points (Python string indices) into the normalized text. */
  char_start: number;
  char_end: number;
  logits: { human: number; machine: number };
  logit: number;
  probabilities: { human: number; machine: number };
}

export interface DetectorStatus {
  model: DetectorOutput["model"];
  loaded: boolean;
  model_present: boolean;
  /** The model's folder in the Hugging Face cache, when found. */
  model_dir: string | null;
}

/** Per-sentence attribution from the detector host ("explain" request). */
export interface Explanation {
  method: string;
  sentences: ExplainedSentence[];
  chunks: { index: number; logit: number }[];
  truncated: boolean;
  model_passes: number;
  timing_ms: { tokenize: number; inference: number };
}

export interface ExplainedSentence {
  index: number;
  chunk: number;
  /** Code-point offsets into the normalized text, like DetectorChunk's. */
  char_start: number;
  char_end: number;
  tokens: number;
  logit_without: number | null;
  /** Chunk logit minus logit without this sentence: > 0 pushes towards AI. Null if the sentence is the whole chunk. */
  delta: number | null;
}

// chrome.storage.session keys shared by the background and the sidebar.
export const RECORD_PREFIX = "detection:";
export const recordKey = (id: string) => RECORD_PREFIX + id;
/** The check the sidebar shows: the newest, or the one whose details were asked for. */
export const SELECTED_KEY = "sidebar:selected";
/** Which sidebar view to show: "check" or "settings". */
export const VIEW_KEY = "sidebar:view";
export type SidebarView = "check" | "settings";

/** A stored check (chrome.storage.session), shown by the details page. */
export interface DetectionRecord {
  id: string;
  checkedAt: string;
  pageTitle: string;
  pageUrl: string;
  text: string;
  output: DetectorOutput;
  explanation?: Explanation;
}

/**
 * Calibrated thresholds from the v8s model card, set on the pooled human
 * texts of its benchmarks: a logit of 9.3 flags 1% of human texts and 10.7
 * flags 0.5%. The raw cut-off (logit 0, i.e. softmax 50%) flags far more
 * human writing, so it is not used for the verdict.
 */
export const THRESHOLDS = { ai: 10.7, likelyAi: 9.3 } as const;

/** The model card: texts under ~150 words are unreliable. */
export const MIN_RELIABLE_WORDS = 150;

export type VerdictKey = "ai" | "likely-ai" | "not-flagged";

export interface Interpretation {
  /** 0-1. The logit shifted so 50% sits at the 1%-false-positive threshold. */
  likelihood: number;
  /** 0-1. The model's own softmax probability for "machine". */
  rawProbability: number;
  logit: number;
  verdict: { key: VerdictKey; label: string };
  lowConfidence: boolean;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function interpret(output: Pick<DetectorOutput, "overall" | "input">): Interpretation {
  const { logit } = output.overall;
  const verdict =
    logit >= THRESHOLDS.ai
      ? { key: "ai" as const, label: "AI-generated" }
      : logit >= THRESHOLDS.likelyAi
        ? { key: "likely-ai" as const, label: "Likely AI-generated" }
        : { key: "not-flagged" as const, label: "Not flagged as AI" };
  return {
    likelihood: sigmoid(logit - THRESHOLDS.likelyAi),
    rawProbability: sigmoid(logit),
    logit,
    verdict,
    lowConfidence: output.input.words < MIN_RELIABLE_WORDS,
  };
}

/** Likelihood of a single chunk, on the same scale as the overall one. */
export const chunkLikelihood = (logit: number) => sigmoid(logit - THRESHOLDS.likelyAi);

export function formatPercent(p: number): string {
  const pct = p * 100;
  if (pct > 99.9) return ">99.9%";
  if (pct < 0.1) return "<0.1%";
  return `${pct.toFixed(pct >= 10 && pct <= 90 ? 0 : 1)}%`;
}

/** Slice by code points, matching the Python offsets the host returns. */
export function sliceCodePoints(text: string, start: number, end: number): string {
  return Array.from(text).slice(start, end).join("");
}

/** Maps a code-point offset (Python) to a UTF-16 index (JavaScript) in text. */
export function codePointIndexer(text: string): (codePoint: number) => number {
  const utf16: number[] = [];
  let i = 0;
  for (const ch of text) {
    utf16.push(i);
    i += ch.length;
  }
  utf16.push(i);
  return (cp) => utf16[Math.max(0, Math.min(cp, utf16.length - 1))];
}
