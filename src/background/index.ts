// Chrome Robot - background service worker (MV3).
// Routes browser events to features. Every listener must be registered
// synchronously at the top level so it survives service worker restarts.

import pickerScript from "../content/picker.ts?script&iife";
import { errorMessage, handleMessages } from "../shared/messages";
import { getSettings } from "../shared/settings";
import { clearError, flashError } from "./badge";
import { openInFirefox } from "./features/firefox";
import { convertElement } from "./features/markdown";
import { MENU, registerMenus } from "./menus";

chrome.runtime.onInstalled.addListener(registerMenus);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  switch (info.menuItemId) {
    case MENU.convertToMarkdown:
      void startPicker(tab?.id);
      break;
    case MENU.openPageInFirefox:
      void openInFirefox(info.pageUrl, tab?.id);
      break;
    case MENU.openLinkInFirefox:
      void openInFirefox(info.linkUrl, tab?.id);
      break;
  }
});

chrome.action.onClicked.addListener(() => {
  void chrome.runtime.openOptionsPage();
});

handleMessages({
  "convert-element": ({ html, pageTitle }) => convertElement(html, pageTitle),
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
