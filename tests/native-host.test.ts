// Runs the real native host script with stubbed `osascript` and `open`,
// so the framing, parsing and validation are checked on any OS.
// The osascript stub evaluates the script's JXA snippet with Node.

import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const SCRIPT = join(import.meta.dirname, "..", "native-host", "firefox-opener.sh");

let stubDir: string;
let openLog: string;

beforeAll(() => {
  stubDir = mkdtempSync(join(tmpdir(), "chrome-robot-host-"));
  openLog = join(stubDir, "open.log");

  const osascript = join(stubDir, "osascript");
  writeFileSync(
    osascript,
    `#!/usr/bin/env node
const args = process.argv.slice(2);
const code = args[args.indexOf("-e") + 1];
const argv = args.slice(args.indexOf("-e") + 2);
const run = new Function(code + "; return run;")();
process.stdout.write(String(run(argv)) + "\\n");
`,
  );
  chmodSync(osascript, 0o755);

  const open = join(stubDir, "open");
  writeFileSync(
    open,
    `#!/bin/bash
printf '%s\\n' "$*" >> "${openLog}"
[[ "\${FAKE_OPEN_FAIL:-0}" == 1 ]] && exit 1
exit 0
`,
  );
  chmodSync(open, 0o755);
});

afterAll(() => rmSync(stubDir, { recursive: true, force: true }));

function frame(body: string): Buffer {
  const bytes = Buffer.from(body, "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(bytes.length);
  return Buffer.concat([header, bytes]);
}

function runHost(input: Buffer, env: Record<string, string> = {}) {
  rmSync(openLog, { force: true });
  const result = spawnSync("bash", [SCRIPT], {
    input,
    env: { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, ...env },
  });
  const out = result.stdout;
  const length = out.readUInt32LE(0);
  expect(out.length).toBe(4 + length);
  return {
    response: JSON.parse(out.subarray(4).toString("utf8")) as { success: boolean; error?: string },
    opened: existsSync(openLog) ? readFileSync(openLog, "utf8").trim() : null,
  };
}

describe.skipIf(process.platform === "win32")("native host", () => {
  it("opens an https URL in Firefox", () => {
    const { response, opened } = runHost(frame(JSON.stringify({ url: "https://example.com/a?b=1&c=2" })));
    expect(response).toEqual({ success: true });
    expect(opened).toBe("-a Firefox https://example.com/a?b=1&c=2");
  });

  it("handles escaped quotes and unicode that broke the old sed parser", () => {
    const url = 'https://example.com/search?q="caf\u00e9"';
    const { response, opened } = runHost(frame(JSON.stringify({ url })));
    expect(response.success).toBe(true);
    expect(opened).toBe(`-a Firefox ${url}`);
  });

  it.each([
    ["non-http scheme", { url: "file:///etc/passwd" }],
    ["option-like value", { url: "-a Calculator" }],
    ["missing url", { href: "https://example.com" }],
    ["url with whitespace", { url: "https://example.com/a b" }],
  ])("rejects %s", (_name, body) => {
    const { response, opened } = runHost(frame(JSON.stringify(body)));
    expect(response.success).toBe(false);
    expect(opened).toBeNull();
  });

  it("rejects invalid JSON", () => {
    const { response, opened } = runHost(frame("{not json"));
    expect(response.success).toBe(false);
    expect(opened).toBeNull();
  });

  it("rejects a zero or oversized length header", () => {
    expect(runHost(frame("")).response.success).toBe(false);
    const huge = Buffer.alloc(4);
    huge.writeUInt32LE(10_000_000);
    expect(runHost(huge).response).toEqual({ success: false, error: "Invalid message length" });
  });

  it("reports when open fails", () => {
    const { response } = runHost(frame(JSON.stringify({ url: "https://example.com" })), { FAKE_OPEN_FAIL: "1" });
    expect(response).toEqual({ success: false, error: "Could not open Firefox. Is it installed?" });
  });
});
