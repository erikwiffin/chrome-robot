import { describe, expect, it } from "vitest";
import { sanitizeFilename } from "../src/lib/filename";

describe("sanitizeFilename", () => {
  it.each([
    ["My Page", "My Page"],
    ["a/b\\c:d*e?f\"g<h>i|j~k", "a-b-c-d-e-f-g-h-i-j-k"],
    ["  spaced   out  ", "spaced out"],
    ["...hidden.", "hidden"],
    ["tab\tand\nnewline", "tab and newline"],
    ["bell\u0007char", "bellchar"],
    ["Café — résumé", "Café — résumé"],
  ])("%j -> %j", (input, expected) => {
    expect(sanitizeFilename(input)).toBe(expected);
  });

  it("falls back when nothing is left", () => {
    expect(sanitizeFilename("")).toBe("converted");
    expect(sanitizeFilename(" ... ")).toBe("converted");
  });

  it("caps the length", () => {
    expect(sanitizeFilename("x".repeat(500))).toHaveLength(120);
  });
});
