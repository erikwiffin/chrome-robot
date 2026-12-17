// Chrome Robot - element picker, injected into the page on demand by the
// background service worker each time "Convert to Markdown" is clicked.

import { errorMessage, sendToBackground, type ConvertResult } from "../shared/messages";
import { cleanHtml } from "./clean-html";
import { Overlay } from "./overlay";

declare global {
  interface Window {
    __chromeRobotPicker?: Picker;
  }
}

/** Give up waiting for the background after this long. */
const CONVERT_TIMEOUT_MS = 3 * 60 * 1000;

/** Events swallowed while picking so the page never reacts to them. */
const BLOCKED_EVENTS = [
  "pointerdown",
  "pointerup",
  "mousedown",
  "mouseup",
  "click",
  "auxclick",
  "dblclick",
] as const;

type State = "idle" | "picking" | "converting";

export class Picker {
  private state: State = "idle";
  private overlay: Overlay | null = null;
  private hovered: Element | null = null;

  constructor(
    private readonly win: Window = window,
    private readonly convert: (html: string, title: string) => Promise<ConvertResult> = (html, pageTitle) =>
      withTimeout(sendToBackground({ type: "convert-element", html, pageTitle }), CONVERT_TIMEOUT_MS),
  ) {}

  get currentState(): State {
    return this.state;
  }

  start(): void {
    if (this.state === "picking") return;
    if (this.state === "converting") {
      this.ui().toast("warning", "A conversion is already in progress.");
      return;
    }
    this.state = "picking";
    this.ui().setStatus("Click an element to convert it to Markdown — Esc to cancel");
    const opts = { capture: true };
    this.win.addEventListener("mousemove", this.onMouseMove, opts);
    this.win.addEventListener("keydown", this.onKeyDown, opts);
    this.win.addEventListener("scroll", this.onViewportChange, { capture: true, passive: true });
    this.win.addEventListener("resize", this.onViewportChange, { passive: true });
    for (const type of BLOCKED_EVENTS) this.win.addEventListener(type, this.onPointer, opts);
  }

  cancel(): void {
    if (this.state !== "picking") return;
    this.stopPicking();
    this.state = "idle";
  }

  /** Remove every listener and highlight added by start(). */
  private stopPicking(): void {
    const opts = { capture: true };
    this.win.removeEventListener("mousemove", this.onMouseMove, opts);
    this.win.removeEventListener("keydown", this.onKeyDown, opts);
    this.win.removeEventListener("scroll", this.onViewportChange, opts);
    this.win.removeEventListener("resize", this.onViewportChange);
    for (const type of BLOCKED_EVENTS) this.win.removeEventListener(type, this.onPointer, opts);
    this.hovered = null;
    this.overlay?.highlight(null);
    this.overlay?.setStatus(null);
  }

  private async select(target: Element): Promise<void> {
    this.stopPicking();
    this.state = "converting";
    const ui = this.ui();
    ui.setStatus("Converting to Markdown…");
    try {
      const result = await this.convert(cleanHtml(target), this.win.document.title);
      if (!result.ok) {
        ui.toast("error", result.error);
      } else if (result.truncated) {
        ui.toast(
          "warning",
          `Saved ${result.filename}, but it is incomplete: the output hit the model's length limit.`,
        );
      } else {
        ui.toast("success", `Saved ${result.filename}`);
      }
    } catch (err) {
      ui.toast("error", errorMessage(err));
    } finally {
      ui.setStatus(null);
      this.state = "idle";
    }
  }

  private ui(): Overlay {
    if (!this.overlay?.host.isConnected) this.overlay = new Overlay(this.win.document);
    return this.overlay;
  }

  private readonly onMouseMove = (e: MouseEvent): void => {
    const target = e.target;
    if (!isElement(target) || target === this.overlay?.host) return;
    if (target !== this.hovered) {
      this.hovered = target;
      this.overlay?.highlight(target);
    }
  };

  private readonly onViewportChange = (): void => {
    if (this.hovered) this.overlay?.highlight(this.hovered);
  };

  private readonly onPointer = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type !== "click" || (e as MouseEvent).button !== 0) return;
    const target = e.target;
    if (isElement(target) && target !== this.overlay?.host) {
      void this.select(target);
    }
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.cancel();
  };
}

function isElement(target: EventTarget | null): target is Element {
  return (target as Node | null)?.nodeType === Node.ELEMENT_NODE;
}

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for the conversion.")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

// Entry point when injected. The first injection creates the picker;
// later ones restart the existing instance. Skipped under test.
if (!import.meta.env?.VITEST) {
  window.__chromeRobotPicker ??= new Picker();
  window.__chromeRobotPicker.start();
}
