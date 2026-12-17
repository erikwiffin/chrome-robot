import { describe, expect, it } from "vitest";
import { isOpenableUrl } from "../src/background/features/firefox";

describe("isOpenableUrl", () => {
  it.each(["https://example.com", "http://localhost:3000/a?b#c"])("accepts %s", (url) => {
    expect(isOpenableUrl(url)).toBe(true);
  });

  it.each([undefined, "", "chrome://extensions", "file:///tmp/x", "javascript:alert(1)", "not a url"])("rejects %s", (url) => {
    expect(isOpenableUrl(url)).toBe(false);
  });
});
