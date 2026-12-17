import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, findModel, getSettings, saveSettings } from "../src/shared/settings";
import { installChromeStub } from "./chrome-stub";

afterEach(() => vi.unstubAllGlobals());

describe("settings", () => {
  it("returns defaults when nothing is stored", async () => {
    installChromeStub();
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("reads the API key from the pre-existing storage key", async () => {
    installChromeStub({ anthropicApiKey: "sk-old" });
    expect((await getSettings()).apiKey).toBe("sk-old");
  });

  it("falls back to the default model for unknown or retired IDs", async () => {
    installChromeStub({ model: "claude-haiku-4-5-20251001" });
    expect((await getSettings()).model).toBe(DEFAULT_SETTINGS.model);
    expect(findModel("nope").id).toBe(DEFAULT_SETTINGS.model);
  });

  it("round-trips saved settings", async () => {
    const { storage } = installChromeStub();
    await saveSettings({ apiKey: "sk-new", model: "claude-opus-5-5" });
    expect(storage).toEqual({ anthropicApiKey: "sk-new", model: "claude-opus-5-5" });
    expect(await getSettings()).toEqual({ apiKey: "sk-new", model: "claude-opus-5-5" });
  });
});
