import { describe, expect, it } from "vitest";
import { ConversionError, convertHtmlToMarkdown, MAX_OUTPUT_TOKENS, parseMarkdownResponse } from "../src/lib/anthropic";
import { findModel } from "../src/shared/settings";

interface Captured {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

/** A fetch that answers with a streamed Messages API response. */
function streamingFetch(text: string, stopReason: string, captured: Captured[] = []): typeof fetch {
  const events = [
    ["message_start", { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "m", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 5 } }],
    ["message_stop", { type: "message_stop" }],
  ] as const;
  const sse = events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join("");
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    captured.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
  }) as typeof fetch;
}

function errorFetch(status: number): typeof fetch {
  return (async () =>
    new Response(JSON.stringify({ type: "error", error: { type: "error", message: "nope" } }), {
      status,
      headers: { "content-type": "application/json", "retry-after-ms": "0" },
    })) as typeof fetch;
}

describe("convertHtmlToMarkdown", () => {
  it("streams a conversion with low effort and no fallback on Haiku", async () => {
    const captured: Captured[] = [];
    const result = await convertHtmlToMarkdown({
      apiKey: "sk-test",
      model: findModel("claude-haiku-5-5"),
      html: "<h1>Hi</h1>",
      fetch: streamingFetch("# Hi", "end_turn", captured),
    });

    expect(result).toEqual({ markdown: "# Hi", truncated: false });
    expect(captured).toHaveLength(1);
    const [request] = captured;
    expect(request.url).toMatch(/\/v1\/messages(\?|$)/);
    // SDK 1.x sends API keys as a bearer token.
    expect(request.headers.get("authorization")).toBe("Bearer sk-test");
    expect(request.body).toMatchObject({
      model: "claude-haiku-5-5",
      max_tokens: MAX_OUTPUT_TOKENS,
      stream: true,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: "<h1>Hi</h1>" }],
    });
    expect(request.body).not.toHaveProperty("fallbacks");
  });

  it("enables the server-side fallback on Sonnet and Opus", async () => {
    for (const id of ["claude-sonnet-5-5", "claude-opus-5-5"]) {
      const captured: Captured[] = [];
      await convertHtmlToMarkdown({ apiKey: "k", model: findModel(id), html: "<p>x</p>", fetch: streamingFetch("x", "end_turn", captured) });
      expect(captured[0].body).toMatchObject({ model: id, fallbacks: "default" });
      expect(captured[0].headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    }
  });

  it("flags truncated output", async () => {
    const result = await convertHtmlToMarkdown({
      apiKey: "k",
      model: findModel("claude-haiku-5-5"),
      html: "<p>x</p>",
      fetch: streamingFetch("partial", "max_tokens"),
    });
    expect(result).toEqual({ markdown: "partial", truncated: true });
  });

  it.each([
    [401, /API key was rejected/],
    [403, /doesn't have access/],
    [404, /model wasn't found/],
    [429, /Rate limited/],
    [400, /rejected the request/],
  ])("turns HTTP %i into a readable error", async (status, message) => {
    const attempt = convertHtmlToMarkdown({ apiKey: "k", model: findModel("claude-haiku-5-5"), html: "<p>x</p>", fetch: errorFetch(status) });
    await expect(attempt).rejects.toBeInstanceOf(ConversionError);
    await expect(
      convertHtmlToMarkdown({ apiKey: "k", model: findModel("claude-haiku-5-5"), html: "<p>x</p>", fetch: errorFetch(status) }),
    ).rejects.toThrow(message);
  });
});

describe("parseMarkdownResponse", () => {
  const text = (t: string) => ({ type: "text", text: t, citations: null }) as const;

  it("joins text blocks and ignores others", () => {
    const result = parseMarkdownResponse({
      stop_reason: "end_turn",
      content: [{ type: "thinking", thinking: "", signature: "s" }, text("# A\n"), text("B\n")],
    } as Parameters<typeof parseMarkdownResponse>[0]);
    expect(result).toEqual({ markdown: "# A\nB", truncated: false });
  });

  it("throws on refusal", () => {
    expect(() => parseMarkdownResponse({ stop_reason: "refusal", content: [] } as Parameters<typeof parseMarkdownResponse>[0])).toThrow(/declined/);
  });

  it("throws when truncated before any text", () => {
    expect(() => parseMarkdownResponse({ stop_reason: "max_tokens", content: [] } as Parameters<typeof parseMarkdownResponse>[0])).toThrow(/output budget/);
  });
});
