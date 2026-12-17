// Typed access to the extension's settings in chrome.storage.local.

export interface ModelOption {
  id: string;
  label: string;
  /** Whether the API's server-side refusal fallback is available. */
  serverFallback: boolean;
}

export const MODELS: readonly ModelOption[] = [
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — fastest, cheapest", serverFallback: false },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", serverFallback: true },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 — most capable", serverFallback: true },
];

export interface Settings {
  apiKey: string;
  model: string;
}

export const DEFAULT_SETTINGS: Settings = {
  apiKey: "",
  model: "claude-haiku-5-5",
};

// Storage keys. `anthropicApiKey` predates this module; keep it so existing
// installs don't lose their key.
const KEYS = { apiKey: "anthropicApiKey", model: "model" } as const satisfies Record<keyof Settings, string>;

export function findModel(id: string): ModelOption {
  return MODELS.find((m) => m.id === id) ?? MODELS.find((m) => m.id === DEFAULT_SETTINGS.model)!;
}

export async function getSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(Object.values(KEYS));
  const str = (key: string, fallback: string) => {
    const value = stored[key];
    return typeof value === "string" && value ? value : fallback;
  };
  return {
    apiKey: str(KEYS.apiKey, DEFAULT_SETTINGS.apiKey),
    model: findModel(str(KEYS.model, DEFAULT_SETTINGS.model)).id,
  };
}

export async function saveSettings(update: Partial<Settings>): Promise<void> {
  const entries = Object.entries(update).map(([k, v]) => [KEYS[k as keyof Settings], v]);
  await chrome.storage.local.set(Object.fromEntries(entries));
}
