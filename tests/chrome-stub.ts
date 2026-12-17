// Minimal in-memory stand-ins for the chrome.* APIs the shared modules use.
import { vi } from "vitest";

export function installChromeStub(storage: Record<string, unknown> = {}) {
  const messageListeners: Array<(msg: unknown, sender: unknown, respond: (r: unknown) => void) => boolean | void> = [];
  const chromeStub = {
    storage: {
      local: {
        get: vi.fn(async (keys: string[]) => Object.fromEntries(keys.filter((k) => k in storage).map((k) => [k, storage[k]]))),
        set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(storage, items)),
      },
    },
    runtime: {
      onMessage: { addListener: (fn: (typeof messageListeners)[number]) => messageListeners.push(fn) },
    },
  };
  vi.stubGlobal("chrome", chromeStub);

  /** Deliver a message to the registered listeners, as chrome.runtime would. */
  function dispatch(message: unknown): { handled: boolean; response: Promise<unknown> } {
    let respond!: (r: unknown) => void;
    const response = new Promise((resolve) => (respond = resolve));
    const handled = messageListeners.some((fn) => fn(message, {}, respond) === true);
    return { handled, response };
  }

  return { storage, dispatch };
}
