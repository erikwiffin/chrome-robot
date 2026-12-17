export const MENU = {
  convertToMarkdown: "convert-to-markdown",
  detectAiText: "detect-ai-text",
  openPageInFirefox: "open-page-in-firefox",
  openLinkInFirefox: "open-link-in-firefox",
} as const;

export function registerMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU.convertToMarkdown, title: "Convert to Markdown", contexts: ["all"] });
    chrome.contextMenus.create({ id: MENU.detectAiText, title: "Detect AI text", contexts: ["selection"] });
    chrome.contextMenus.create({ id: MENU.openPageInFirefox, title: "Open page in Firefox", contexts: ["all"] });
    chrome.contextMenus.create({ id: MENU.openLinkInFirefox, title: "Open link in Firefox", contexts: ["link"] });
  });
}
