import { StrictMode, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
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
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Options />
  </StrictMode>,
);
