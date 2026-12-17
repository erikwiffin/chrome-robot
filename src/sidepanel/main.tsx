import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  RECORD_PREFIX,
  SELECTED_KEY,
  VIEW_KEY,
  type DetectionRecord,
  type SidebarView,
} from "../shared/detection";
import { CheckView } from "./check";
import { SettingsView } from "./settings";

interface State {
  view: SidebarView;
  records: DetectionRecord[]; // newest first
  selected: string | null;
}

async function readState(): Promise<State> {
  const all = await chrome.storage.session.get(null);
  const records = Object.entries(all)
    .filter(([key]) => key.startsWith(RECORD_PREFIX))
    .map(([, value]) => value as DetectionRecord)
    .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt));
  return {
    view: all[VIEW_KEY] === "settings" ? "settings" : "check",
    records,
    selected: typeof all[SELECTED_KEY] === "string" ? all[SELECTED_KEY] : null,
  };
}

function App() {
  const [state, setState] = useState<State | null>(null);

  // The background writes checks, the selection and the view to session
  // storage; follow it so an open sidebar shows each new check.
  useEffect(() => {
    const refresh = () => void readState().then(setState);
    refresh();
    const onChanged = (_changes: unknown, area: string) => area === "session" && refresh();
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  const setView = (view: SidebarView) => void chrome.storage.session.set({ [VIEW_KEY]: view });
  const select = (id: string) => void chrome.storage.session.set({ [SELECTED_KEY]: id });

  if (!state) return null;
  const record = state.records.find((r) => r.id === state.selected) ?? state.records[0];

  return (
    <main className="space-y-3 p-3">
      <header className="flex items-center gap-2">
        <img src="/icon48.png" alt="" className="size-7" />
        <span className="font-semibold">Chrome Robot</span>
        <div role="tablist" className="tabs tabs-box tabs-sm ml-auto">
          <button type="button" role="tab" className={`tab ${state.view === "check" ? "tab-active" : ""}`} onClick={() => setView("check")}>
            AI check
          </button>
          <button type="button" role="tab" className={`tab ${state.view === "settings" ? "tab-active" : ""}`} onClick={() => setView("settings")}>
            Settings
          </button>
        </div>
      </header>

      {state.view === "settings" ? (
        <SettingsView />
      ) : record ? (
        <CheckView key={record.id} record={record} records={state.records} onSelect={select} />
      ) : (
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body p-4 text-sm">
            <h2 className="card-title text-base">No checks yet</h2>
            <p>
              Select text on any page, right-click it and choose <b>Detect AI text</b>. The result shows up here.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
