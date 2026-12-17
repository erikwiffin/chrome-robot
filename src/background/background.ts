// Chrome Robot - Background Service Worker (MV3)
// All addListener calls must be at top level (not inside async functions)

import pickerScript from "../content/picker.ts?script&iife";
import { errorMessage, handleMessages } from "../shared/messages";
import { getSettings } from "../shared/settings";
import { convertElement } from "./features/markdown";
import { clearError, flashError } from "./badge";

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
  if (!(await getSettings()).apiKey) {
    await flashError(tabId, "Add your Anthropic API key in the options page first.");
    await chrome.runtime.openOptionsPage();
    return;
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [pickerScript] });
    await clearError(tabId);
  } catch (err) {
    await flashError(tabId, `Can't run on this page (${errorMessage(err)})`);
  }
}

chrome.action.onClicked.addListener(() => {
  void chrome.runtime.openOptionsPage();
});

handleMessages({
  "convert-element": ({ html, pageTitle }) => convertElement(html, pageTitle),
});
