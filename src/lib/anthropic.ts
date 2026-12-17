import Anthropic from "@anthropic-ai/sdk";
import type { ModelOption } from "../shared/settings";

const SYSTEM_PROMPT =
  "You are an expert at converting HTML to clean, well-formatted Markdown. " +
  "Convert the provided HTML to Markdown. Output only the Markdown, no preamble or explanation.";

/** Room for long pages; streaming keeps large outputs clear of HTTP timeouts. */
export const MAX_OUTPUT_TOKENS = 64_000;

export interface MarkdownResult {
  markdown: string;
  /** The model hit MAX_OUTPUT_TOKENS, so the markdown is incomplete. */
  truncated: boolean;
}

/** Errors whose message is ready to show the user. */
export class ConversionError extends Error {}

export async function convertHtmlToMarkdown(options: {
  apiKey: string;
  model: ModelOption;
  html: string;
  /** Override for tests. */
  fetch?: typeof fetch;
}): Promise<MarkdownResult> {
  const client = new Anthropic({
    apiKey: options.apiKey,
    ...(options.fetch && { fetch: options.fetch }),
    // The key belongs to the user and never leaves their browser.
    dangerouslyAllowBrowser: true,
  });

  let message: Anthropic.Beta.BetaMessage;
  try {
    message = await client.beta.messages
      .stream({
        model: options.model.id,
        max_tokens: MAX_OUTPUT_TOKENS,
        // Mechanical conversion: low effort keeps it quick and cheap.
        output_config: { effort: "low" },
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: options.html }],
        ...(options.model.serverFallback && {
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        }),
      })
      .finalMessage();
  } catch (err) {
    throw new ConversionError(describeApiError(err));
  }

  return parseMarkdownResponse(message);
}

export function parseMarkdownResponse(
  message: Pick<Anthropic.Beta.BetaMessage, "content" | "stop_reason">,
): MarkdownResult {
  if (message.stop_reason === "refusal") {
    throw new ConversionError("Claude declined to convert this content.");
  }
  const markdown = message.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();
  const truncated = message.stop_reason === "max_tokens";
  if (!markdown) {
    throw new ConversionError(
      truncated
        ? "The model used its whole output budget without producing Markdown. Try a smaller element."
        : "The model returned no Markdown.",
    );
  }
  return { markdown, truncated };
}

export function describeApiError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) {
    return "Your Anthropic API key was rejected. Update it in the extension options.";
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return "Your API key doesn't have access to this model. Pick another model in the extension options.";
  }
  if (err instanceof Anthropic.NotFoundError) {
    return "The selected model wasn't found. Pick another model in the extension options.";
  }
  if (err instanceof Anthropic.RateLimitError) {
    return "Rate limited by the Anthropic API. Wait a moment and try again.";
  }
  if (err instanceof Anthropic.BadRequestError) {
    return `The Anthropic API rejected the request: ${err.message}`;
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return "Couldn't reach the Anthropic API. Check your connection.";
  }
  if (err instanceof Anthropic.APIError) {
    return `Anthropic API error${err.status ? ` ${err.status}` : ""}: ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}
