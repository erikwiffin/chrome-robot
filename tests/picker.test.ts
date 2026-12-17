// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Picker } from "../src/content/picker";
import type { ConvertResult } from "../src/shared/messages";

let pageClicks: number;
const onPageClick = () => pageClicks++;

beforeEach(() => {
  pageClicks = 0;
  document.body.innerHTML = `<main><p id="target">Hello <!-- note --><script>1</script></p><a id="link" href="#x">link</a></main>`;
  document.addEventListener("click", onPageClick);
});

afterEach(() => {
  document.removeEventListener("click", onPageClick);
  document.querySelectorAll("chrome-robot-overlay").forEach((el) => el.remove());
});

const click = (el: Element) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
const key = (k: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

describe("Picker", () => {
  it("sends the clicked element's cleaned HTML and blocks the page's click handler", async () => {
    const convert = vi.fn(async (): Promise<ConvertResult> => ({ ok: true, filename: "T.md", truncated: false }));
    document.title = "T";
    const picker = new Picker(window, convert);
    picker.start();
    expect(picker.currentState).toBe("picking");
    expect(document.querySelector("chrome-robot-overlay")).not.toBeNull();

    click(document.getElementById("target")!);
    expect(picker.currentState).toBe("converting");
    expect(pageClicks).toBe(0);
    expect(convert).toHaveBeenCalledWith('<p id="target">Hello </p>', "T");

    await vi.waitFor(() => expect(picker.currentState).toBe("idle"));
  });

  it("stops intercepting clicks once an element is picked", async () => {
    const picker = new Picker(window, async () => ({ ok: true, filename: "x.md", truncated: false }));
    picker.start();
    click(document.getElementById("target")!);
    await vi.waitFor(() => expect(picker.currentState).toBe("idle"));
    click(document.getElementById("link")!);
    expect(pageClicks).toBe(1);
  });

  it("cancels on Escape without converting", () => {
    const convert = vi.fn();
    const picker = new Picker(window, convert);
    picker.start();
    key("Escape");
    expect(picker.currentState).toBe("idle");
    click(document.getElementById("target")!);
    expect(convert).not.toHaveBeenCalled();
    expect(pageClicks).toBe(1);
  });

  it("ignores non-primary clicks", () => {
    const convert = vi.fn();
    const picker = new Picker(window, convert);
    picker.start();
    document.getElementById("target")!.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 1 }));
    expect(convert).not.toHaveBeenCalled();
    expect(picker.currentState).toBe("picking");
    picker.cancel();
  });

  it("returns to idle when the conversion fails or throws", async () => {
    for (const convert of [
      async (): Promise<ConvertResult> => ({ ok: false, error: "boom" }),
      async (): Promise<ConvertResult> => {
        throw new Error("port closed");
      },
    ]) {
      const picker = new Picker(window, convert);
      picker.start();
      click(document.getElementById("target")!);
      await vi.waitFor(() => expect(picker.currentState).toBe("idle"));
    }
  });

  it("does not restart while a conversion is in progress", () => {
    const picker = new Picker(window, () => new Promise(() => {}));
    picker.start();
    click(document.getElementById("target")!);
    picker.start();
    expect(picker.currentState).toBe("converting");
  });
});
