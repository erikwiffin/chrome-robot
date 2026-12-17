// Typed request/response messaging between the content scripts, extension
// pages and the background service worker. Every message type is declared
// once, here.

import type { DetectorStatus, Explanation, Interpretation } from "./detection";

export type Result<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

export type ConvertResult = Result<{ filename: string; truncated: boolean }>;
export type DetectResult = Result<{ id: string; words: number; chunks: number; flaggedChunks: number; interpretation: Interpretation }>;

/** Messages sent to the background service worker. */
interface MessageMap {
  "convert-element": {
    request: { html: string; pageTitle: string };
    response: ConvertResult;
  };
  "detect-text": {
    request: { text: string; pageTitle: string; pageUrl: string };
    response: DetectResult;
  };
  "open-detection-details": {
    request: { id: string };
    response: Result;
  };
  "explain-detection": {
    request: { id: string };
    response: Result<{ explanation: Explanation }>;
  };
  "detector-status": {
    request: object;
    response: Result<{ status: DetectorStatus }>;
  };
}

export type MessageType = keyof MessageMap;
export type MessageRequest<T extends MessageType> = { type: T } & MessageMap[T]["request"];
export type MessageResponse<T extends MessageType> = MessageMap[T]["response"];

type Handlers = {
  [T in MessageType]: (
    message: MessageRequest<T>,
    sender: chrome.runtime.MessageSender,
  ) => Promise<MessageResponse<T>>;
};

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Send a message to the background and await its typed response. */
export function sendToBackground<T extends MessageType>(
  message: MessageRequest<T>,
): Promise<MessageResponse<T>> {
  return chrome.runtime.sendMessage(message);
}

function isKnownMessage(value: unknown, handlers: Handlers): value is MessageRequest<MessageType> {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string" &&
    Object.hasOwn(handlers, value.type)
  );
}

/**
 * Register one async handler per message type. Must be called at the top
 * level of the service worker so the listener survives worker restarts.
 */
export function handleMessages(handlers: Handlers): void {
  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (!isKnownMessage(message, handlers)) return false;
    const handler = handlers[message.type] as (
      m: typeof message,
      s: chrome.runtime.MessageSender,
    ) => Promise<Result>;
    handler(message, sender).then(sendResponse, (err: unknown) =>
      sendResponse({ ok: false, error: errorMessage(err) } satisfies Result),
    );
    return true; // keep the channel open for the async response
  });
}
