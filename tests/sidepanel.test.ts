import { describe, expect, it } from "vitest";
import { codePointIndexer } from "../src/shared/detection";
import { findCues } from "../src/sidepanel/cues";
import { deltaColor, segments } from "../src/sidepanel/highlight";

describe("segments", () => {
  it("combines non-overlapping shades with overlapping marks", () => {
    const text = "aaaa bbbb cccc";
    const shades = [
      { start: 0, end: 4, color: "red", title: "s0", id: "sentence-0" },
      { start: 5, end: 14, color: "green", title: "s1", id: "sentence-1" },
    ];
    const marks = [
      { start: 2, end: 7, color: "blue", label: "cue A" },
      { start: 6, end: 9, color: "gray", label: "cue B" },
    ];
    const parts = segments(text.length, shades, marks).map((p) => ({
      text: text.slice(p.start, p.end),
      shade: p.shade?.title,
      marks: p.marks.map((m) => m.label),
      anchor: p.anchor,
    }));
    expect(parts).toEqual([
      { text: "aa", shade: "s0", marks: [], anchor: "sentence-0" },
      { text: "aa", shade: "s0", marks: ["cue A"], anchor: undefined },
      { text: " ", shade: undefined, marks: ["cue A"], anchor: undefined },
      { text: "b", shade: "s1", marks: ["cue A"], anchor: "sentence-1" },
      { text: "b", shade: "s1", marks: ["cue A", "cue B"], anchor: undefined },
      { text: "bb", shade: "s1", marks: ["cue B"], anchor: undefined },
      { text: " cccc", shade: "s1", marks: [], anchor: undefined },
    ]);
    expect(parts.map((p) => p.text).join("")).toBe(text);
  });

  it("returns the whole text as one segment with no highlights", () => {
    expect(segments(5, [], [])).toEqual([{ start: 0, end: 5, shade: undefined, marks: [], anchor: undefined }]);
  });

  it("colours by direction", () => {
    expect(deltaColor(2)).toMatch(/^rgba\(220/);
    expect(deltaColor(-2)).toMatch(/^rgba\(22,/);
  });
});

describe("codePointIndexer", () => {
  it("maps Python offsets past astral characters", () => {
    const text = "😀 hi 😀 there";
    const at = codePointIndexer(text);
    expect(text.slice(at(2), at(4))).toBe("hi");
    expect(text.slice(at(7), at(12))).toBe("there");
    expect(at(999)).toBe(text.length);
  });
});

describe("findCues", () => {
  it("finds GPTTrace's AI-writing signs with positions", () => {
    const text =
      "In today's digital world, it is important to note that innovation plays a pivotal role. " +
      "Moreover, this delves into a rich tapestry of ideas. I hope this helps!";
    const { signs } = findCues(text);
    const ids = signs.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["ai-vocabulary", "editorial", "chatbot-phrases", "summary-closers"]));
    const vocab = signs.find((s) => s.id === "ai-vocabulary")!;
    for (const m of vocab.matches) expect(text.slice(m.index, m.index + m.length)).toBe(m.value);
  });

  it("finds nothing in plain prose", () => {
    expect(findCues("The cat sat on the mat. Then it went outside to look at birds.").signs).toEqual([]);
  });
});
