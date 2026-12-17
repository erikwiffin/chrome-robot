import { afterEach, describe, expect, it, vi } from "vitest";
import { handleMessages } from "../src/shared/messages";
import { installChromeStub } from "./chrome-stub";

afterEach(() => vi.unstubAllGlobals());

describe("handleMessages", () => {
  it("routes a known message to its handler and replies with the result", async () => {
    const { dispatch } = installChromeStub();
    handleMessages({ "convert-element": async ({ pageTitle }) => ({ ok: true, filename: `${pageTitle}.md`, truncated: false }) });
    const { handled, response } = dispatch({ type: "convert-element", html: "<p/>", pageTitle: "T" });
    expect(handled).toBe(true);
    expect(await response).toEqual({ ok: true, filename: "T.md", truncated: false });
  });

  it("ignores unknown messages so other listeners can answer", () => {
    const { dispatch } = installChromeStub();
    handleMessages({ "convert-element": vi.fn() });
    expect(dispatch({ type: "something-else" }).handled).toBe(false);
    expect(dispatch("not an object").handled).toBe(false);
    expect(dispatch({ type: "toString" }).handled).toBe(false);
  });

  it("turns a thrown error into an error result", async () => {
    const { dispatch } = installChromeStub();
    handleMessages({
      "convert-element": async () => {
        throw new Error("kaboom");
      },
    });
    expect(await dispatch({ type: "convert-element", html: "", pageTitle: "" }).response).toEqual({ ok: false, error: "kaboom" });
  });
});
