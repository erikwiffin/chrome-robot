// Chrome Robot - background service worker (MV3).
// Routes browser events to features. Every listener must be registered
// synchronously at the top level so it survives service worker restarts.

import detectScript from "../content/detect.ts?script&iife";
import pickerScript from "../content/picker.ts?script&iife";
import { errorMessage, handleMessages } from "../shared/messages";
import { getSettings } from "../shared/settings";
import { clearError, flashError } from "./badge";
import { openInFirefox } from "./features/firefox";
import { detectorStatus, detectText, explainDetection, openDetails, showInSidebar } from "./features/detect";
import { convertElement } from "./features/markdown";
import { MENU, registerMenus } from "./menus";

chrome.runtime.onInstalled.addListener(registerMenus);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  switch (info.menuItemId) {
    case MENU.convertToMarkdown:
      void startPicker(tab?.id);
      break;
    case MENU.detectAiText:
      void startDetection(tab?.id, info.frameId);
      break;
    case MENU.openPageInFirefox:
      void openInFirefox(info.pageUrl, tab?.id);
      break;
    case MENU.openLinkInFirefox:
      void openInFirefox(info.linkUrl, tab?.id);
      break;
  }
});

// The toolbar icon opens the sidebar (settings and AI-text checks).
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

handleMessages({
  "convert-element": ({ html, pageTitle }) => convertElement(html, pageTitle),
  "detect-text": ({ text, pageTitle, pageUrl }) => detectText(text, pageTitle, pageUrl),
  "open-detection-details": ({ id }, sender) => openDetails(id, sender.tab?.id),
  "explain-detection": ({ id }) => explainDetection(id),
  "detector-status": () => detectorStatus(),
});

async function startPicker(tabId: number | undefined): Promise<void> {
  if (tabId === undefined) return;
  if (!(await getSettings()).apiKey) {
    // The sidebar can't be opened from here (the click's user gesture is spent
    // after the await above), so point at the toolbar icon and land on Settings.
    await showInSidebar(null, "settings");
    await flashError(tabId, "Add your Anthropic API key first: click the Chrome Robot toolbar icon.");
    return;
  }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: [pickerScript] });
    await clearError(tabId);
  } catch (err) {
    await flashError(tabId, `Can't run on this page (${errorMessage(err)})`);
  }
}

async function startDetection(tabId: number | undefined, frameId: number | undefined): Promise<void> {
  if (tabId === undefined) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId ?? 0] }, files: [detectScript] });
    await clearError(tabId);
  } catch (err) {
    await flashError(tabId, `Can't run on this page (${errorMessage(err)})`);
  }
}
