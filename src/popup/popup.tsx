import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";

function EyeIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      width="16"
      height="16"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      width="16"
      height="16"
    >
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

function App() {
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    chrome.storage.local.get("anthropicApiKey", (result) => {
      if (result.anthropicApiKey) {
        setApiKey(String(result.anthropicApiKey));
      }
    });
  }, []);

  function showAlert(type: "success" | "error", message: string) {
    setAlert({ type, message });
    setTimeout(() => setAlert(null), 3000);
  }

  function handleSave() {
    setSaving(true);
    chrome.storage.local.set({ anthropicApiKey: apiKey }, () => {
      setSaving(false);
      if (chrome.runtime.lastError) {
        showAlert(
          "error",
          "Failed to save: " + chrome.runtime.lastError.message,
        );
      } else {
        showAlert("success", "API key saved!");
      }
    });
  }

  return (
    <div className="w-80">
      <header className="flex items-center gap-2 px-4 py-3 bg-primary text-primary-content">
        <h1 className="text-base font-semibold flex flex-row gap-2">
          <img src="/icon256.png" alt="Chrome Robot" className="size-6" />
          Chrome Robot
        </h1>
      </header>

      <main className="p-4 flex flex-col gap-4">
        {alert && (
          <div
            role="alert"
            className={`alert ${alert.type === "success" ? "alert-success" : "alert-error"} text-sm py-2`}
          >
            <span>{alert.message}</span>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium" htmlFor="api-key">
            Anthropic API Key
          </label>
          <div className="flex gap-2">
            <input
              id="api-key"
              type={showKey ? "text" : "password"}
              className="input input-bordered input-sm flex-1"
              placeholder="sk-ant-..."
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-square"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? "Hide API key" : "Show API key"}
            >
              {showKey ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={handleSave}
          disabled={saving}
        >
          {saving && <span className="loading loading-spinner loading-xs" />}
          Save
        </button>
      </main>
    </div>
  );
}

const root = document.getElementById("root")!;
createRoot(root).render(<App />);
