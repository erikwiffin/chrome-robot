// Chrome Robot - "Detect AI text", injected into the frame where the user
// right-clicked a selection. Reads the selection, asks the background to
// run the local detector, and shows the result in a small card (the simple
// view) with a link to the full details page.

import { formatPercent, MIN_RELIABLE_WORDS, type VerdictKey } from "../shared/detection";
import { errorMessage, sendToBackground, type DetectResult } from "../shared/messages";
import { withTimeout } from "./timeout";

declare global {
  interface Window {
    __chromeRobotDetector?: DetectCard;
  }
}

/** Longer than the background's own timeout, so its error message wins. */
const DETECT_TIMEOUT_MS = 6 * 60 * 1000;

const TONE: Record<VerdictKey, string> = {
  ai: "#d93025",
  "likely-ai": "#e37400",
  "not-flagged": "#188038",
};

const CSS = `
  .card {
    position: fixed; right: 16px; bottom: 16px; width: 300px; box-sizing: border-box;
    padding: 14px 16px; border-radius: 10px; background: #fff; color: #202124;
    font: 13px/1.4 system-ui, sans-serif; box-shadow: 0 4px 16px rgba(0,0,0,.25);
    pointer-events: auto; border-top: 4px solid var(--tone, #1a73e8);
  }
  .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .title { font-weight: 600; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #5f6368; }
  .close { all: unset; cursor: pointer; font-size: 18px; line-height: 1; color: #5f6368; padding: 0 2px; }
  .close:hover { color: #202124; }
  .pct { font-size: 34px; font-weight: 700; color: var(--tone); margin-top: 6px; }
  .verdict { font-weight: 600; font-size: 15px; }
  .meta, .note { color: #5f6368; margin-top: 4px; }
  .note { color: #b06000; }
  .error { color: #d93025; overflow-wrap: anywhere; margin-top: 6px; }
  .details { all: unset; cursor: pointer; display: inline-block; margin-top: 10px; color: #1a73e8; font-weight: 600; }
  .details:hover { text-decoration: underline; }
  .spinner { display: inline-block; width: 14px; height: 14px; border: 2px solid #dadce0;
    border-top-color: #1a73e8; border-radius: 50%; animation: spin .8s linear infinite; vertical-align: -2px; margin-right: 8px; }
  @keyframes spin { to { transform: rotate(360deg); } }
`;

export class DetectCard {
  private host: HTMLElement | null = null;
  private card: HTMLDivElement | null = null;
  private running = false;

  constructor(
    private readonly win: Window = window,
    private readonly detect: (text: string) => Promise<DetectResult> = (text) =>
      withTimeout(
        sendToBackground({ type: "detect-text", text, pageTitle: this.win.document.title, pageUrl: this.win.location.href }),
        DETECT_TIMEOUT_MS,
        "Timed out waiting for the AI detector.",
      ),
    private readonly openDetails: (id: string) => void = (id) => void sendToBackground({ type: "open-detection-details", id }),
  ) {}

  async run(): Promise<void> {
    if (this.running) return;
    const text = readSelection(this.win);
    if (!text.trim()) {
      this.render((c) => c.append(this.el("div", "error", "Select some text first, then right-click it.")));
      return;
    }
    this.running = true;
    this.render((c) => {
      const msg = this.el("div", "meta");
      msg.append(this.el("span", "spinner"), "Checking for AI text…");
      c.append(msg, this.el("div", "meta", "The first check loads the model, which can take a little while."));
    });
    try {
      this.show(await this.detect(text));
    } catch (err) {
      this.show({ ok: false, error: errorMessage(err) });
    } finally {
      this.running = false;
    }
  }

  private show(result: DetectResult): void {
    if (!result.ok) {
      this.render((c) => c.append(this.el("div", "error", result.error)));
      return;
    }
    const { interpretation: i, words, chunks, flaggedChunks } = result;
    this.render((c) => {
      c.style.setProperty("--tone", TONE[i.verdict.key]);
      c.append(
        this.el("div", "pct", formatPercent(i.likelihood)),
        this.el("div", "verdict", `${i.verdict.label}`),
        this.el("div", "meta", `AI likelihood · ${words.toLocaleString()} words${chunks > 1 ? ` · ${chunks} chunks` : ""}`),
      );
      if (chunks > 1 && flaggedChunks > 0 && flaggedChunks < chunks) {
        c.append(this.el("div", "note", `${flaggedChunks} of ${chunks} parts score as likely AI on their own: it may be mixed.`));
      }
      if (i.lowConfidence) {
        c.append(this.el("div", "note", `Under ${MIN_RELIABLE_WORDS} words: the score is unreliable.`));
      }
      const details = this.el("button", "details", "Show details →");
      details.addEventListener("click", () => this.openDetails(result.id));
      c.append(details);
    });
  }

  close(): void {
    this.host?.remove();
    this.host = this.card = null;
  }

  /** Replace the card's body (keeping its header), creating the card if needed. */
  private render(fill: (card: HTMLDivElement) => void): void {
    const card = this.ensureCard();
    card.replaceChildren();
    card.style.removeProperty("--tone");
    const head = this.el("div", "head");
    const close = this.el("button", "close", "×");
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", () => this.close());
    head.append(this.el("span", "title", "Chrome Robot · AI text check"), close);
    card.append(head);
    fill(card);
  }

  private ensureCard(): HTMLDivElement {
    if (this.card && this.host?.isConnected) return this.card;
    const doc = this.win.document;
    const host = doc.createElement("chrome-robot-detector");
    for (const [prop, value] of Object.entries({ all: "initial", position: "fixed", inset: "0", "pointer-events": "none", "z-index": "2147483647" })) {
      host.style.setProperty(prop, value, "important");
    }
    const root = host.attachShadow({ mode: "closed" });
    const style = doc.createElement("style");
    style.textContent = CSS;
    const card = doc.createElement("div");
    card.className = "card";
    card.setAttribute("role", "status");
    root.append(style, card);
    doc.documentElement.append(host);
    this.host = host;
    this.card = card;
    return card;
  }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
    const el = this.win.document.createElement(tag);
    el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }
}

/**
 * The selected text, with line breaks kept. window.getSelection() doesn't
 * see selections inside text fields, so read those from the field itself.
 */
export function readSelection(win: Window): string {
  const active = win.document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
  if (active?.tagName === "TEXTAREA" || active?.tagName === "INPUT") {
    const { selectionStart: start, selectionEnd: end, value } = active;
    if (start !== null && end !== null && end > start) return value.slice(start, end);
  }
  return win.getSelection()?.toString() ?? "";
}

// Entry point when injected. Later injections reuse the same card.
if (!import.meta.env?.VITEST) {
  window.__chromeRobotDetector ??= new DetectCard();
  void window.__chromeRobotDetector.run();
}
