// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { DetectCard, readSelection } from "../src/content/detect";
import { interpret } from "../src/shared/detection";
import type { DetectResult } from "../src/shared/messages";

afterEach(() => {
  document.querySelectorAll("chrome-robot-detector").forEach((el) => el.remove());
  document.body.innerHTML = "";
  window.getSelection()?.removeAllRanges();
});

const cardOf = (c: DetectCard) => (c as unknown as { card: HTMLDivElement }).card;

function select(el: Element) {
  const range = document.createRange();
  range.selectNodeContents(el);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
}

const ok = (logit: number, words = 400): DetectResult => ({
  ok: true,
  id: "abc",
  words,
  chunks: 2,
  flaggedChunks: 2,
  interpretation: interpret({ overall: { logit, p_machine: 0 }, input: { words } as never }),
});

describe("readSelection", () => {
  it("reads the page selection", () => {
    document.body.innerHTML = `<p id="p">Some selected words</p>`;
    select(document.getElementById("p")!);
    expect(readSelection(window)).toBe("Some selected words");
  });

  it("reads a selection inside a textarea", () => {
    document.body.innerHTML = `<textarea id="t">hello brave new world</textarea>`;
    const t = document.getElementById("t") as HTMLTextAreaElement;
    t.focus();
    t.setSelectionRange(6, 15);
    expect(readSelection(window)).toBe("brave new");
  });
});

describe("DetectCard", () => {
  it("sends the selection and shows the calibrated percentage and verdict", async () => {
    document.body.innerHTML = `<p id="p">Text to check</p>`;
    select(document.getElementById("p")!);
    const detect = vi.fn(async () => ok(12));
    const openDetails = vi.fn();
    const card = new DetectCard(window, detect, openDetails);
    await card.run();
    expect(detect).toHaveBeenCalledWith("Text to check");
    const el = cardOf(card);
    expect(el.querySelector(".pct")?.textContent).toBe("93.7%");
    expect(el.querySelector(".verdict")?.textContent).toBe("AI-generated");
    expect(el.querySelector(".meta")?.textContent).toContain("400 words · 2 chunks");
    expect(el.querySelector(".note")).toBeNull();
    (el.querySelector(".details") as HTMLButtonElement).click();
    expect(openDetails).toHaveBeenCalledWith("abc");
  });

  it("points out a mix of flagged and unflagged chunks", async () => {
    document.body.innerHTML = `<p id="p">Long text</p>`;
    select(document.getElementById("p")!);
    const card = new DetectCard(window, async () => ({ ...ok(9.7), flaggedChunks: 1 }) as DetectResult, vi.fn());
    await card.run();
    expect(cardOf(card).querySelector(".note")?.textContent).toBe("1 of 2 parts score as likely AI on their own: it may be mixed.");
  });

  it("warns on short texts", async () => {
    document.body.innerHTML = `<p id="p">Short</p>`;
    select(document.getElementById("p")!);
    const card = new DetectCard(window, async () => ok(0, 20), vi.fn());
    await card.run();
    expect(cardOf(card).querySelector(".note")?.textContent).toMatch(/unreliable/);
    expect(cardOf(card).querySelector(".verdict")?.textContent).toBe("Not flagged as AI");
  });

  it("asks for a selection instead of sending nothing", async () => {
    const detect = vi.fn();
    const card = new DetectCard(window, detect, vi.fn());
    await card.run();
    expect(detect).not.toHaveBeenCalled();
    expect(cardOf(card).querySelector(".error")?.textContent).toMatch(/Select some text/);
  });

  it("shows errors from the detector", async () => {
    document.body.innerHTML = `<p id="p">Text</p>`;
    select(document.getElementById("p")!);
    const card = new DetectCard(window, async () => ({ ok: false, error: "The AI detector isn't installed." }), vi.fn());
    await card.run();
    expect(cardOf(card).querySelector(".error")?.textContent).toBe("The AI detector isn't installed.");
  });

  it("reuses one card and closes it", async () => {
    document.body.innerHTML = `<p id="p">Text</p>`;
    select(document.getElementById("p")!);
    const card = new DetectCard(window, async () => ok(1), vi.fn());
    await card.run();
    await card.run();
    expect(document.querySelectorAll("chrome-robot-detector")).toHaveLength(1);
    (cardOf(card).querySelector(".close") as HTMLButtonElement).click();
    expect(document.querySelectorAll("chrome-robot-detector")).toHaveLength(0);
  });
});
