// Surface errors that happen outside any page UI (e.g. on pages the
// extension cannot script) via the toolbar badge and its tooltip.

const CLEAR_AFTER_MS = 10_000;

const defaultTitle = () => chrome.runtime.getManifest().name;

export async function flashError(tabId: number | undefined, message: string): Promise<void> {
  console.warn("[Chrome Robot]", message);
  const target = tabId === undefined ? {} : { tabId };
  await chrome.action.setBadgeBackgroundColor({ ...target, color: "#d93025" });
  await chrome.action.setBadgeText({ ...target, text: "!" });
  await chrome.action.setTitle({ ...target, title: `${defaultTitle()}: ${message}` });
  setTimeout(() => void clearError(tabId), CLEAR_AFTER_MS);
}

export async function clearError(tabId: number | undefined): Promise<void> {
  const target = tabId === undefined ? {} : { tabId };
  await chrome.action.setBadgeText({ ...target, text: "" });
  await chrome.action.setTitle({ ...target, title: defaultTitle() });
}
