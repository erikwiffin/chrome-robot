// Chrome Robot - Background Service Worker (MV3)
// All addListener calls must be at top level (not inside async functions)

import pickerScript from "../content/picker.ts?script&iife";
import { errorMessage, handleMessages, type ConvertedMarkdown, type Result } from "../shared/messages";
import { clearError, flashError } from "./badge";

const MODEL = "claude-haiku-4-5-20251001";

function sanitizeFilename(title: string): string {
  const sanitized = title.replace(/[/\\:*?"<>|]/g, "-").trim();
  return sanitized || "converted";
}

// Register context menus on install/update
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "convert-to-markdown",
      title: "Convert to Markdown",
      contexts: ["all"],
    });
    chrome.contextMenus.create({
      id: "open-in-firefox",
      title: "Open in Firefox",
      contexts: ["all"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "convert-to-markdown") {
    void startPicker(tab?.id);
  }

  if (info.menuItemId === "open-in-firefox") {
    const url = info.pageUrl;
    if (!url) return;
    chrome.runtime.sendNativeMessage(
      "com.chrome_robot.firefox_opener",
      { url },
      (response) => {
        if (chrome.runtime.lastError) {
          console.error(
            "[Chrome Robot] Native messaging error:",
            chrome.runtime.lastError.message,
          );
          return;
        }
        if (response && !response.success) {
          console.error("[Chrome Robot] Firefox opener error:", response.error);
        }
      },
    );
  }
});

async function startPicker(tabId: number | undefined): Promise<void> {
  if (tabId === undefined) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [pickerScript] });
    await clearError(tabId);
  } catch (err) {
    await flashError(tabId, `Can't run on this page (${errorMessage(err)})`);
  }
}

async function convertToMarkdown(html: string, pageTitle: string): Promise<Result<ConvertedMarkdown>> {
  const stored = await chrome.storage.local.get("anthropicApiKey");
  const apiKey = stored["anthropicApiKey"];
  if (typeof apiKey !== "string" || !apiKey) {
    return { ok: false, error: "No Anthropic API key set. Please add it in the extension popup." };
  }

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 8192,
      system:
        "You are an expert at converting HTML to clean, well-formatted Markdown. Convert the provided HTML to Markdown. Output only the Markdown, no preamble or explanation.",
      messages: [{ role: "user", content: html }],
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    return { ok: false, error: `API error ${response.status}: ${errText}` };
  }

  const data = (await response.json()) as {
    content: Array<{ type: string; text: string }>;
  };
  const markdown = data.content.find((b) => b.type === "text")?.text ?? "";
  return { ok: true, markdown, filename: sanitizeFilename(pageTitle) + ".md" };
}

handleMessages({
  "convert-element": ({ html, pageTitle }) => convertToMarkdown(html, pageTitle),
});
