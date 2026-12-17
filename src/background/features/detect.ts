import {
  interpret,
  RECORD_PREFIX,
  recordKey,
  SELECTED_KEY,
  THRESHOLDS,
  VIEW_KEY,
  type DetectionRecord,
  type DetectorStatus,
  type Explanation,
  type SidebarView,
} from "../../shared/detection";
import { errorMessage, type DetectResult, type Result } from "../../shared/messages";
import { DetectorHost } from "./detector-host";

const host = new DetectorHost();

/** Stored checks live in session storage: memory only, cleared with the browser, 10 MB in all. */
const MAX_RECORDS = 10;

export async function detectText(text: string, pageTitle: string, pageUrl: string): Promise<DetectResult> {
  if (!text.trim()) return { ok: false, error: "Select some text first." };
  try {
    const output = await host.request({ type: "detect", text });
    const record: DetectionRecord = {
      id: crypto.randomUUID(),
      checkedAt: new Date().toISOString(),
      pageTitle,
      pageUrl,
      text,
      output,
    };
    await saveRecord(record);
    await showInSidebar(record.id); // an open sidebar follows the newest check
    return {
      ok: true,
      id: record.id,
      words: output.input.words,
      chunks: output.chunking.chunks,
      flaggedChunks: output.chunks.filter((c) => c.logit >= THRESHOLDS.likelyAi).length,
      interpretation: interpret(output),
    };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

export async function detectorStatus(): Promise<Result<{ status: DetectorStatus }>> {
  try {
    return { ok: true, status: await host.request({ type: "status" }) };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

/**
 * Open the sidebar on a check. sidePanel.open() only works inside the user
 * gesture that sent the message, so it must be called before any await.
 */
export function openDetails(id: string, tabId: number | undefined): Promise<Result> {
  const opened = tabId === undefined ? Promise.resolve() : chrome.sidePanel.open({ tabId });
  return Promise.all([opened, showInSidebar(id)]).then(
    () => ({ ok: true }),
    (err: unknown) => ({ ok: false, error: errorMessage(err) }),
  );
}

export async function showInSidebar(id: string | null, view: SidebarView = "check"): Promise<void> {
  await chrome.storage.session.set({ [VIEW_KEY]: view, ...(id ? { [SELECTED_KEY]: id } : {}) });
}

export async function explainDetection(id: string): Promise<Result<{ explanation: Explanation }>> {
  const key = recordKey(id);
  const record = (await chrome.storage.session.get(key))[key] as DetectionRecord | undefined;
  if (!record) return { ok: false, error: "This check is no longer stored. Run it again." };
  try {
    const explanation = await host.request({ type: "explain", text: record.text });
    // Keep it with the check; if storage is full the sidebar still gets it from this reply.
    await chrome.storage.session.set({ [key]: { ...record, explanation } }).catch(() => {});
    return { ok: true, explanation };
  } catch (err) {
    return { ok: false, error: errorMessage(err) };
  }
}

export async function saveRecord(record: DetectionRecord): Promise<void> {
  const all = await chrome.storage.session.get(null);
  const old = Object.entries(all)
    .filter(([key]) => key.startsWith(RECORD_PREFIX))
    .sort(([, a], [, b]) => String((a as DetectionRecord).checkedAt).localeCompare(String((b as DetectionRecord).checkedAt)))
    .map(([key]) => key);
  const excess = old.length + 1 - MAX_RECORDS;
  if (excess > 0) await chrome.storage.session.remove(old.slice(0, excess));
  const item = { [recordKey(record.id)]: record };
  try {
    await chrome.storage.session.set(item);
  } catch {
    // Over the quota (very long selections): keep only this one.
    await chrome.storage.session.remove(old);
    await chrome.storage.session.set(item);
  }
}
