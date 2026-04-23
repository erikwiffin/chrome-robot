// Chrome Robot - Background Service Worker (MV3)
// All addListener calls must be at top level (not inside async functions)

interface Status {
  enabled: boolean;
}

interface MessageRequest {
  type: "GET_STATUS" | "SET_STATUS" | "ELEMENT_SELECTED";
  payload?: Partial<Status> | { innerHTML: string; pageTitle: string };
}

interface MessageResponse {
  success: boolean;
  data?: Status;
  error?: string;
}

enum MODELS {
  OPUS = "claude-opus-4-6",
  SONNET = "claude-sonnet-4-6",
  HAIKU = "claude-haiku-4-5-20251001",
}

function sanitizeFilename(title: string): string {
  const sanitized = title.replace(/[/\\:*?"<>|]/g, "-").trim();
  return sanitized || "converted";
}

async function sendToTab(tabId: number, message: object): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (err) {
    console.warn("[Chrome Robot] sendToTab failed:", err);
  }
}

// Initialize storage with defaults on install, and register context menu
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ enabled: false }, () => {
    console.log("[Chrome Robot] Extension installed, storage initialized.");
  });

  chrome.contextMenus.remove("convert-to-markdown", () => {
    void chrome.runtime.lastError; // suppress "does not exist" error
    chrome.contextMenus.create({
      id: "convert-to-markdown",
      title: "Convert to Markdown",
      contexts: ["all"],
    });
  });

  chrome.contextMenus.remove("open-in-firefox", () => {
    void chrome.runtime.lastError;
    chrome.contextMenus.create({
      id: "open-in-firefox",
      title: "Open in Firefox",
      contexts: ["page"],
    });
  });
});

// Open element picker when context menu item is clicked
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "convert-to-markdown") {
    if (!tab?.id) return;
    void sendToTab(tab.id!, { type: "ENTER_PICKER_MODE" });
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

// Handle messages from content scripts and popup
chrome.runtime.onMessage.addListener(
  (
    request: MessageRequest,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: MessageResponse) => void,
  ) => {
    if (request.type === "GET_STATUS") {
      chrome.storage.local.get(["enabled"], (result) => {
        if (chrome.runtime.lastError) {
          sendResponse({
            success: false,
            error: chrome.runtime.lastError.message,
          });
          return;
        }
        sendResponse({
          success: true,
          data: { enabled: result["enabled"] ?? false },
        });
      });
      return true;
    }

    if (request.type === "SET_STATUS" && request.payload !== undefined) {
      const payload = request.payload as Partial<Status>;
      const { enabled } = payload;
      chrome.storage.local.set({ enabled }, () => {
        if (chrome.runtime.lastError) {
          sendResponse({
            success: false,
            error: chrome.runtime.lastError.message,
          });
          return;
        }
        sendResponse({ success: true, data: { enabled: enabled ?? false } });
      });
      return true;
    }

    if (request.type === "ELEMENT_SELECTED") {
      const tabId = sender.tab?.id;
      if (!tabId) {
        sendResponse({ success: false, error: "No tab ID" });
        return false;
      }

      const { innerHTML, pageTitle } = request.payload as {
        innerHTML: string;
        pageTitle: string;
      };

      chrome.storage.local.get(["anthropicApiKey"], async (result) => {
        const apiKey = result["anthropicApiKey"] as string | undefined;
        if (!apiKey) {
          await sendToTab(tabId, {
            type: "SHOW_ERROR",
            payload: {
              message:
                "No Anthropic API key set. Please add it in the extension popup.",
            },
          });
          return;
        }

        try {
          const response = await fetch(
            "https://api.anthropic.com/v1/messages",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-api-key": apiKey,
                "anthropic-version": "2023-06-01",
                "anthropic-dangerous-direct-browser-access": "true",
              },
              body: JSON.stringify({
                model: MODELS.HAIKU,
                max_tokens: 8192,
                system:
                  "You are an expert at converting HTML to clean, well-formatted Markdown. Convert the provided HTML to Markdown. Output only the Markdown, no preamble or explanation.",
                messages: [{ role: "user", content: innerHTML }],
              }),
            },
          );

          if (!response.ok) {
            const errText = await response.text();
            throw new Error(`API error ${response.status}: ${errText}`);
          }

          const data = (await response.json()) as {
            content: Array<{ type: string; text: string }>;
          };
          const markdown =
            data.content.find((b) => b.type === "text")?.text ?? "";
          const filename = sanitizeFilename(pageTitle) + ".md";

          await sendToTab(tabId, {
            type: "TRIGGER_DOWNLOAD",
            payload: { markdown, filename },
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await sendToTab(tabId, { type: "SHOW_ERROR", payload: { message } });
        }
      });

      // Return true to keep the message channel open for the async handler
      return true;
    }

    sendResponse({ success: false, error: "Unknown message type" });
  },
);
