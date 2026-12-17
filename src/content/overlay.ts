// All of the picker's on-page UI, isolated in a closed shadow root so page
// CSS can't restyle it and it can't restyle the page. The host covers the
// viewport with pointer-events: none, so it never intercepts input and
// event targets are always page elements.

const ACCENT = "#1a73e8";

const CSS = `
  .bar {
    position: fixed; top: 0; left: 0; right: 0;
    padding: 8px 16px; background: ${ACCENT}; color: #fff;
    font: 14px/1.4 system-ui, sans-serif; text-align: center;
    box-shadow: 0 1px 4px rgba(0,0,0,.25);
  }
  .box {
    position: fixed; box-sizing: border-box;
    border: 2px solid ${ACCENT}; background: rgba(26,115,232,.08);
    border-radius: 2px; transition: all 40ms linear;
  }
  .toasts {
    position: fixed; right: 16px; bottom: 16px;
    display: flex; flex-direction: column; gap: 8px; align-items: flex-end;
  }
  .toast {
    max-width: 360px; padding: 12px 16px; border-radius: 6px; color: #fff;
    font: 13px/1.4 system-ui, sans-serif; box-shadow: 0 2px 8px rgba(0,0,0,.3);
    overflow-wrap: anywhere;
  }
  .toast.success { background: #188038; }
  .toast.warning { background: #b06000; }
  .toast.error { background: #d93025; }
  [hidden] { display: none !important; }
`;

export type ToastKind = "success" | "warning" | "error";

const TOAST_DURATION_MS: Record<ToastKind, number> = {
  success: 3000,
  warning: 8000,
  error: 6000,
};

export class Overlay {
  readonly host: HTMLElement;
  private readonly bar: HTMLDivElement;
  private readonly box: HTMLDivElement;
  private readonly toasts: HTMLDivElement;

  constructor(doc: Document = document) {
    this.host = doc.createElement("chrome-robot-overlay");
    const hostStyles: Record<string, string> = {
      all: "initial",
      position: "fixed",
      inset: "0",
      "pointer-events": "none",
      "z-index": "2147483647",
    };
    for (const [prop, value] of Object.entries(hostStyles)) {
      this.host.style.setProperty(prop, value, "important");
    }

    const root = this.host.attachShadow({ mode: "closed" });
    const style = doc.createElement("style");
    style.textContent = CSS;
    this.bar = this.div("bar");
    this.box = this.div("box");
    this.toasts = this.div("toasts");
    root.append(style, this.box, this.bar, this.toasts);
    this.bar.hidden = true;
    this.box.hidden = true;

    doc.documentElement.append(this.host);
  }

  setStatus(text: string | null): void {
    this.bar.hidden = text === null;
    this.bar.textContent = text ?? "";
  }

  highlight(target: Element | null): void {
    if (!target) {
      this.box.hidden = true;
      return;
    }
    const rect = target.getBoundingClientRect();
    Object.assign(this.box.style, {
      top: `${rect.top}px`,
      left: `${rect.left}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
    this.box.hidden = false;
  }

  toast(kind: ToastKind, message: string): void {
    const el = this.div(`toast ${kind}`);
    el.setAttribute("role", kind === "error" ? "alert" : "status");
    el.textContent = message;
    this.toasts.append(el);
    setTimeout(() => el.remove(), TOAST_DURATION_MS[kind]);
  }

  private div(className: string): HTMLDivElement {
    const el = this.host.ownerDocument.createElement("div");
    el.className = className;
    return el;
  }
}
