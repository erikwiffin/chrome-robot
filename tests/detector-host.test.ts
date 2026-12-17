import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DetectorHost, friendlyDisconnectMessage, IDLE_DISCONNECT_MS, REQUEST_TIMEOUT_MS } from "../src/background/features/detector-host";

const EXT_ID = "abcdefghijklmnopabcdefghijklmnop";

/** A fake native port: records what is posted and lets the test reply or drop. */
function fakePort() {
  const onMessage: Array<(m: unknown) => void> = [];
  const onDisconnect: Array<() => void> = [];
  const port = {
    posted: [] as Array<{ id: number; type: string; text?: string }>,
    disconnected: false,
    postMessage: vi.fn((m: { id: number; type: string }) => port.posted.push(m)),
    disconnect: vi.fn(() => (port.disconnected = true)),
    onMessage: { addListener: (fn: (m: unknown) => void) => onMessage.push(fn) },
    onDisconnect: { addListener: (fn: () => void) => onDisconnect.push(fn) },
    reply: (m: unknown) => onMessage.forEach((fn) => fn(m)),
    drop: (lastError?: string) => {
      (globalThis as unknown as { chrome: unknown }).chrome = { runtime: { lastError: lastError ? { message: lastError } : undefined } };
      onDisconnect.forEach((fn) => fn());
    },
  };
  return port;
}

let ports: ReturnType<typeof fakePort>[];
let host: DetectorHost;

beforeEach(() => {
  vi.useFakeTimers();
  ports = [];
  host = new DetectorHost(
    () => {
      const p = fakePort();
      ports.push(p);
      return p as unknown as chrome.runtime.Port;
    },
    () => EXT_ID,
  );
});

afterEach(() => vi.useRealTimers());

describe("DetectorHost", () => {
  it("matches replies to requests by id over one long-lived port", async () => {
    const a = host.request({ type: "detect", text: "one" });
    const b = host.request({ type: "status" });
    expect(ports).toHaveLength(1);
    const [ra, rb] = ports[0].posted;
    expect(ra).toEqual({ type: "detect", text: "one", id: 1 });
    ports[0].reply({ id: rb.id, ok: true, result: { loaded: true } });
    ports[0].reply({ id: ra.id, ok: true, result: { overall: { logit: 3 } } });
    expect(await a).toEqual({ overall: { logit: 3 } });
    expect(await b).toEqual({ loaded: true });
  });

  it("rejects with the host's error message", async () => {
    const p = host.request({ type: "detect", text: "" });
    ports[0].reply({ id: 1, ok: false, error: "There is no text to check." });
    await expect(p).rejects.toThrow("There is no text to check.");
  });

  it("explains a missing host with the install command", async () => {
    const p = host.request({ type: "status" });
    ports[0].drop("Specified native messaging host not found.");
    await expect(p).rejects.toThrow(`npm run install-detector -- ${EXT_ID}`);
    expect(ports).toHaveLength(1); // not retried
  });

  it("retries once on a new process when the host has exited (e.g. its own idle exit)", async () => {
    const p = host.request({ type: "status" });
    ports[0].drop("Native host has exited.");
    await Promise.resolve();
    expect(ports).toHaveLength(2);
    expect(ports[1].posted[0]).toMatchObject({ type: "status", id: 2 });
    ports[1].reply({ id: 2, ok: true, result: "ok" });
    expect(await p).toBe("ok");
  });

  it("gives up if the new process exits too", async () => {
    const p = host.request({ type: "status" });
    ports[0].drop("Native host has exited.");
    await Promise.resolve();
    ports[1].drop("Native host has exited.");
    await expect(p).rejects.toThrow(/stopped unexpectedly/);
    expect(ports).toHaveLength(2);
  });

  it("starts a new process for the next request after an idle exit", async () => {
    const first = host.request({ type: "status" });
    ports[0].reply({ id: 1, ok: true, result: "a" });
    await first;
    ports[0].drop("Native host has exited."); // nothing in flight: no error
    const second = host.request({ type: "status" });
    expect(ports).toHaveLength(2);
    ports[1].reply({ id: 2, ok: true, result: "b" });
    expect(await second).toBe("b");
  });

  it("times out and drops the port so the next request starts fresh", async () => {
    const p = host.request({ type: "detect", text: "x" });
    const settled = expect(p).rejects.toThrow(/too long/);
    vi.advanceTimersByTime(REQUEST_TIMEOUT_MS + 1);
    await settled;
    expect(ports[0].disconnected).toBe(true);
    void host.request({ type: "status" });
    expect(ports).toHaveLength(2);
  });

  it("closes the port after a quiet spell, freeing the model", async () => {
    const p = host.request({ type: "status" });
    ports[0].reply({ id: 1, ok: true, result: {} });
    await p;
    vi.advanceTimersByTime(IDLE_DISCONNECT_MS - 1);
    expect(ports[0].disconnected).toBe(false);
    vi.advanceTimersByTime(2);
    expect(ports[0].disconnected).toBe(true);
  });

  it("restarts the idle clock when a new request comes in", async () => {
    const first = host.request({ type: "status" });
    ports[0].reply({ id: 1, ok: true, result: {} });
    await first;
    vi.advanceTimersByTime(IDLE_DISCONNECT_MS - 1000);
    void host.request({ type: "detect", text: "slow" }).catch(() => {});
    vi.advanceTimersByTime(2000); // past the first idle deadline
    expect(ports[0].disconnected).toBe(false);
  });
});

describe("friendlyDisconnectMessage", () => {
  it("covers a wrong extension ID", () => {
    expect(friendlyDisconnectMessage("Access to the specified native messaging host is forbidden.", EXT_ID)).toMatch(/different extension ID/);
  });
});
