import { ConversionError, convertHtmlToMarkdown } from "../../lib/anthropic";
import { sanitizeFilename } from "../../lib/filename";
import { errorMessage, type ConvertResult } from "../../shared/messages";
import { findModel, getSettings } from "../../shared/settings";

export const TRUNCATION_NOTE =
  "\n\n<!-- Chrome Robot: output was truncated because it reached the model's output limit. -->\n";

export async function convertElement(html: string, pageTitle: string): Promise<ConvertResult> {
  const settings = await getSettings();
  if (!settings.apiKey) {
    return { ok: false, error: "No Anthropic API key set. Add one in the extension options." };
  }

  try {
    const { markdown, truncated } = await convertHtmlToMarkdown({
      apiKey: settings.apiKey,
      model: findModel(settings.model),
      html,
    });
    const filename = `${sanitizeFilename(pageTitle)}.md`;
    await downloadText(truncated ? markdown + TRUNCATION_NOTE : markdown, filename);
    return { ok: true, filename, truncated };
  } catch (err) {
    return { ok: false, error: err instanceof ConversionError ? err.message : errorMessage(err) };
  }
}

async function downloadText(text: string, filename: string): Promise<void> {
  // Service workers have no URL.createObjectURL, so use a data: URL.
  const url = `data:text/markdown;charset=utf-8,${encodeURIComponent(text)}`;
  await chrome.downloads.download({ url, filename, conflictAction: "uniquify" });
}
