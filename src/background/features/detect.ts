import {
  DETAILS_PAGE,
  interpret,
  RECORD_PREFIX,
  recordKey,
  THRESHOLDS,
  type DetectionRecord,
  type DetectorStatus,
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

export async function openDetails(id: string, openerTabId: number | undefined): Promise<Result> {
  const url = chrome.runtime.getURL(`${DETAILS_PAGE}#${encodeURIComponent(id)}`);
  await chrome.tabs.create({ url, openerTabId });
  return { ok: true };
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
