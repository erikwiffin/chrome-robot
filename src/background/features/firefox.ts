import { errorMessage } from "../../shared/messages";
import { clearError, flashError } from "../badge";

export const NATIVE_HOST = "com.chrome_robot.firefox_opener";

interface HostResponse {
  success?: boolean;
  error?: string;
}

export function isOpenableUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export async function openInFirefox(url: string | undefined, tabId: number | undefined): Promise<void> {
  if (!isOpenableUrl(url)) {
    await flashError(tabId, "Only http and https pages can be opened in Firefox.");
    return;
  }
  try {
    const response = (await chrome.runtime.sendNativeMessage(NATIVE_HOST, { url })) as HostResponse | undefined;
    if (!response?.success) {
      await flashError(tabId, `Firefox opener failed: ${response?.error ?? "no response"}`);
      return;
    }
    await clearError(tabId);
  } catch (err) {
    const message = errorMessage(err);
    // Chrome reports a missing host only through this message text.
    await flashError(
      tabId,
      /not found/i.test(message)
        ? "The Firefox opener isn't installed. Run: npm run install-native-host -- <extension ID>"
        : `Couldn't reach the Firefox opener: ${message}`,
    );
  }
}
