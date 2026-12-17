import { StrictMode, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import type { DetectorStatus } from "../shared/detection";
import { sendToBackground } from "../shared/messages";
import { DEFAULT_SETTINGS, getSettings, MODELS, saveSettings, type Settings } from "../shared/settings";
import { EyeIcon, EyeOffIcon } from "./icons";

type Status = { kind: "success" | "error"; message: string } | null;

function Options() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => {
    getSettings().then(
      (s) => {
        setSettings(s);
        setLoaded(true);
      },
      (err: unknown) => setStatus({ kind: "error", message: `Couldn't load settings: ${String(err)}` }),
    );
  }, []);

  useEffect(() => {
    if (status?.kind !== "success") return;
    const timer = setTimeout(() => setStatus(null), 3000);
    return () => clearTimeout(timer);
  }, [status]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await saveSettings({ ...settings, apiKey: settings.apiKey.trim() });
      setStatus({ kind: "success", message: "Settings saved." });
    } catch (err) {
      setStatus({ kind: "error", message: `Failed to save: ${String(err)}` });
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="mb-6 flex items-center gap-3 text-2xl font-semibold">
        <img src="/icon256.png" alt="" className="size-10" />
        Chrome Robot
      </h1>

      <form className="card bg-base-100 shadow-sm" onSubmit={handleSubmit}>
        <div className="card-body gap-6">
          <fieldset className="fieldset">
            <legend className="fieldset-legend">Anthropic API key</legend>
            <div className="join w-full">
              <input
                id="api-key"
                type={showKey ? "text" : "password"}
                className="input join-item w-full"
                placeholder="sk-ant-..."
                autoComplete="off"
                spellCheck={false}
                value={settings.apiKey}
                disabled={!loaded}
                onChange={(e) => setSettings({ ...settings, apiKey: e.target.value })}
              />
              <button
                type="button"
                className="btn join-item"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? "Hide API key" : "Show API key"}
              >
                {showKey ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
            <p className="label whitespace-normal">
              Stored only in this browser. Create a key in the{" "}
              <a className="link" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">
                Claude Console
              </a>
              .
            </p>
          </fieldset>

          <fieldset className="fieldset">
            <legend className="fieldset-legend">Model for Markdown conversion</legend>
            <select
              className="select w-full"
              value={settings.model}
              disabled={!loaded}
              onChange={(e) => setSettings({ ...settings, model: e.target.value })}
            >
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </fieldset>

          <div className="flex items-center gap-4">
            <button type="submit" className="btn btn-primary" disabled={saving || !loaded}>
              {saving && <span className="loading loading-spinner loading-xs" />}
              Save
            </button>
            {status && (
              <span role={status.kind === "error" ? "alert" : "status"} className={status.kind === "error" ? "text-error" : "text-success"}>
                {status.message}
              </span>
            )}
          </div>
        </div>
      </form>

      <DetectorCard />
    </main>
  );
}

type Check = { state: "idle" | "checking" } | { state: "ok"; status: DetectorStatus } | { state: "error"; message: string };

function DetectorCard() {
  const [check, setCheck] = useState<Check>({ state: "idle" });

  async function runCheck() {
    setCheck({ state: "checking" });
    const result = await sendToBackground({ type: "detector-status" }).catch((err: unknown) => ({ ok: false as const, error: String(err) }));
    setCheck(result.ok ? { state: "ok", status: result.status } : { state: "error", message: result.error });
  }

  return (
    <section className="card bg-base-100 mt-6 shadow-sm">
      <div className="card-body gap-4">
        <h2 className="card-title text-base">AI text detector</h2>
        <p className="text-sm">
          Select text on any page, right-click it and choose <b>Detect AI text</b>. The check runs on this computer with
          GPTTrace's Ettin-1B v8s model, so the text never leaves it. Install the detector once with:
        </p>
        <pre className="bg-base-200 overflow-x-auto rounded p-3 text-xs">
          npm run install-detector -- {chrome.runtime.id}
        </pre>
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" className="btn" onClick={() => void runCheck()} disabled={check.state === "checking"}>
            {check.state === "checking" && <span className="loading loading-spinner loading-xs" />}
            Check detector
          </button>
          {check.state === "ok" && (
            <span role="status" className={check.status.model_present ? "text-success" : "text-error"} id="detector-status">
              {check.status.model_present
                ? `Installed: ${check.status.model.repo}${check.status.loaded ? `, loaded on ${check.status.model.device}` : ", loads on first use"}.`
                : "The detector runs, but its model is missing. Run the installer again."}
            </span>
          )}
          {check.state === "error" && (
            <span role="alert" className="text-error" id="detector-status">
              {check.message}
            </span>
          )}
        </div>
      </div>
    </section>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Options />
  </StrictMode>,
);
