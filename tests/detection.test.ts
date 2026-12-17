import { describe, expect, it } from "vitest";
import { chunkLikelihood, formatPercent, interpret, sliceCodePoints, THRESHOLDS } from "../src/shared/detection";

const output = (logit: number, words = 300) => ({ overall: { logit, p_machine: 1 / (1 + Math.exp(-logit)) }, input: { words } as never });

describe("interpret", () => {
  it("puts 50% at the 1%-false-positive threshold, not at the raw cut-off", () => {
    const at = interpret(output(THRESHOLDS.likelyAi));
    expect(at.likelihood).toBeCloseTo(0.5);
    expect(at.verdict.key).toBe("likely-ai");

    const raw = interpret(output(5));
    expect(raw.rawProbability).toBeGreaterThan(0.99); // what a naive softmax would show
    expect(raw.likelihood).toBeLessThan(0.02);
    expect(raw.verdict.key).toBe("not-flagged");
  });

  it.each([
    [12, "ai"],
    [THRESHOLDS.ai, "ai"],
    [10, "likely-ai"],
    [9.29, "not-flagged"],
    [-8, "not-flagged"],
  ])("logit %s → %s", (logit, key) => {
    expect(interpret(output(logit)).verdict.key).toBe(key);
  });

  it("flags short texts as low confidence", () => {
    expect(interpret(output(12, 149)).lowConfidence).toBe(true);
    expect(interpret(output(12, 150)).lowConfidence).toBe(false);
  });

  it("scores chunks on the same scale", () => {
    expect(chunkLikelihood(THRESHOLDS.likelyAi)).toBeCloseTo(0.5);
  });
});

describe("formatPercent", () => {
  it.each([
    [0.5, "50%"],
    [0.953, "95.3%"],
    [0.0123, "1.2%"],
    [0.99999, ">99.9%"],
    [0.00001, "<0.1%"],
  ])("%s → %s", (p, s) => expect(formatPercent(p)).toBe(s));
});

describe("sliceCodePoints", () => {
  it("indexes by code point like Python, not UTF-16 unit", () => {
    const text = "😀 hi there";
    expect(sliceCodePoints(text, 2, 4)).toBe("hi"); // Python: text[2:4]
    expect(text.slice(2, 4)).not.toBe("hi");
  });
});
