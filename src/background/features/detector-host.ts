// Connection to the local AI-text detector (detector/host.py) over native
// messaging. The port stays open between checks so the 4 GB model is loaded
// once; after a quiet spell it is closed, which ends the host process and
// frees the memory. An open native port also keeps the service worker alive.

import type { DetectorOutput, DetectorStatus } from "../../shared/detection";

export const DETECTOR_HOST = "com.chrome_robot.ai_detector";

/** The first check loads the model, which can take a while from a cold disk. */
export const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
export const IDLE_DISCONNECT_MS = 15 * 60 * 1000;

type Request = { type: "detect"; text: string } | { type: "status" };
type ResponseFor<R extends Request> = R extends { type: "detect" } ? DetectorOutput : DetectorStatus;

interface HostReply {
  id: number | null;
  ok: boolean;
  result?: unknown;
  error?: string;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class DetectorError extends Error {}

export function friendlyDisconnectMessage(raw: string | undefined, extensionId: string): string {
  if (raw && /not found/i.test(raw)) {
    return `The AI detector isn't installed. Run: npm run install-detector -- ${extensionId}`;
  }
  if (raw && /forbidden/i.test(raw)) {
    return `The AI detector is installed for a different extension ID. Run: npm run install-detector -- ${extensionId}`;
  }
  return `The AI detector stopped unexpectedly${raw ? ` (${raw})` : ""}. Try again, or re-run the installer.`;
}

export class DetectorHost {
  private port: chrome.runtime.Port | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly connect: () => chrome.runtime.Port = () => chrome.runtime.connectNative(DETECTOR_HOST),
    private readonly extensionId: () => string = () => chrome.runtime.id,
  ) {}

  request<R extends Request>(message: R): Promise<ResponseFor<R>> {
    const port = this.ensurePort();
    this.clearIdle();
    const id = this.nextId++;
    return new Promise<ResponseFor<R>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new DetectorError("The AI detector took too long to answer."));
        this.disconnect(); // the host is stuck or still on an old request; start fresh next time
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      port.postMessage({ ...message, id });
    });
  }

  /** Close the port (ending the host process) and fail anything in flight. */
  disconnect(reason = "The AI detector was disconnected."): void {
    this.clearIdle();
    const port = this.port;
    this.port = null;
    port?.disconnect();
    this.failAll(reason);
  }

  private ensurePort(): chrome.runtime.Port {
    if (this.port) return this.port;
    const port = this.connect();
    port.onMessage.addListener((reply: HostReply) => this.onReply(reply));
    port.onDisconnect.addListener(() => {
      if (this.port !== port) return;
      this.port = null;
      this.clearIdle();
      this.failAll(friendlyDisconnectMessage(chrome.runtime.lastError?.message, this.extensionId()));
    });
    this.port = port;
    return port;
  }

  private onReply(reply: HostReply): void {
    const pending = reply.id === null ? undefined : this.pending.get(reply.id);
    if (!pending) {
      // A reply we can't match (e.g. a protocol error): fail everything in flight.
      if (reply.error) this.failAll(reply.error);
      return;
    }
    this.pending.delete(reply.id!);
    clearTimeout(pending.timer);
    if (reply.ok) pending.resolve(reply.result);
    else pending.reject(new DetectorError(reply.error ?? "The AI detector returned an error."));
    if (this.pending.size === 0) this.scheduleIdle();
  }

  private failAll(message: string): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(new DetectorError(message));
      this.pending.delete(id);
    }
  }

  private scheduleIdle(): void {
    this.clearIdle();
    this.idleTimer = setTimeout(() => this.disconnect(), IDLE_DISCONNECT_MS);
  }

  private clearIdle(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}
