"""Chrome Robot AI-text detector: a native messaging host.

Chrome starts this process when the extension connects (chrome.runtime.
connectNative) and keeps it running while the port is open, so the model is
loaded once and reused. The process exits when Chrome closes stdin, or by
itself after IDLE_SECONDS without a request, which frees the model's memory
(about 5 GB) even if Chrome never closes the port. The extension starts it
again on the next check.

Framing (https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging):
each message is a 4-byte little-endian length, then that many bytes of UTF-8
JSON. Chrome caps messages from the host at 1 MB.

Requests:  {"id": 1, "type": "detect", "text": "..."}
           {"id": 2, "type": "explain", "text": "..."}   (per-sentence attribution)
           {"id": 3, "type": "status"}
Responses: {"id": 1, "ok": true, "result": {...}}
           {"id": 1, "ok": false, "error": "..."}

Nothing is logged except errors (to stderr); text is never written anywhere.
"""
from __future__ import annotations

import argparse
import json
import os
import struct
import sys
import threading
import time
import traceback
from pathlib import Path
from typing import Any, BinaryIO, Callable, Dict, Optional

from detector import Detector

MAX_REQUEST_BYTES = 16 * 1024 * 1024
MAX_RESPONSE_BYTES = 1024 * 1024
IDLE_SECONDS = float(os.environ.get("CHROME_ROBOT_DETECTOR_IDLE_SECONDS", 10 * 60))


class IdleWatchdog:
    """Calls on_idle once nothing has happened for `timeout` seconds. Time spent
    handling a request doesn't count, so a long check is never cut short."""

    def __init__(self, timeout: float, on_idle: Callable[[], None], clock: Callable[[], float] = time.monotonic):
        self.timeout = timeout
        self.on_idle = on_idle
        self.clock = clock
        self.busy = False
        self.last = clock()
        self.lock = threading.Lock()

    def start(self) -> None:
        threading.Thread(target=self._run, name="idle-watchdog", daemon=True).start()

    def begin(self) -> None:
        with self.lock:
            self.busy = True

    def end(self) -> None:
        with self.lock:
            self.busy = False
            self.last = self.clock()

    def idle_for(self) -> float:
        with self.lock:
            return 0.0 if self.busy else self.clock() - self.last

    def check(self) -> bool:
        """Fire if idle long enough; returns whether it fired."""
        if self.idle_for() >= self.timeout:
            self.on_idle()
            return True
        return False

    def _run(self) -> None:
        while not self.check():
            time.sleep(min(30.0, max(0.05, self.timeout / 10)))


def exit_when_idle() -> None:
    # The main thread is blocked reading stdin, so end the process from here.
    # Every response has already been flushed; nothing else needs saving.
    print(f"chrome-robot detector: idle for {IDLE_SECONDS:.0f}s, exiting to free memory", file=sys.stderr, flush=True)
    os._exit(0)


class ProtocolError(Exception):
    pass


def read_message(stream: BinaryIO) -> Optional[Any]:
    """The next message, or None when Chrome has closed the pipe."""
    header = stream.read(4)
    if not header:
        return None
    if len(header) < 4:
        raise ProtocolError("Truncated message header")
    (length,) = struct.unpack("<I", header)
    if length == 0 or length > MAX_REQUEST_BYTES:
        raise ProtocolError(f"Invalid message length {length}")
    body = stream.read(length)
    if len(body) < length:
        raise ProtocolError("Truncated message body")
    return json.loads(body.decode("utf-8"))


def encode_message(message: Dict[str, Any]) -> bytes:
    body = json.dumps(message, ensure_ascii=False, allow_nan=False).encode("utf-8")
    if len(body) > MAX_RESPONSE_BYTES:
        body = json.dumps({
            "id": message.get("id"),
            "ok": False,
            "error": "The result is too large to send back to Chrome. Try a shorter selection.",
        }).encode("utf-8")
    return struct.pack("<I", len(body)) + body


def handle(detector: Any, message: Any) -> Dict[str, Any]:
    if not isinstance(message, dict):
        return {"id": None, "ok": False, "error": "Request must be a JSON object"}
    request_id = message.get("id")
    kind = message.get("type")
    try:
        if kind == "detect":
            return {"id": request_id, "ok": True, "result": detector.analyze(message.get("text"))}
        if kind == "explain":
            return {"id": request_id, "ok": True, "result": detector.explain(message.get("text"))}
        if kind == "status":
            return {"id": request_id, "ok": True, "result": detector.status()}
        return {"id": request_id, "ok": False, "error": f"Unknown request type: {kind!r}"}
    except ValueError as err:
        return {"id": request_id, "ok": False, "error": str(err)}
    except Exception as err:  # report, keep serving
        traceback.print_exc(file=sys.stderr)
        return {"id": request_id, "ok": False, "error": f"{type(err).__name__}: {err}"}


def serve(detector: Any, stdin: BinaryIO, stdout: BinaryIO, watchdog: Optional[IdleWatchdog] = None) -> None:
    while True:
        try:
            message = read_message(stdin)
        except (ProtocolError, ValueError) as err:  # ValueError covers bad JSON and UTF-8
            stdout.write(encode_message({"id": None, "ok": False, "error": f"Bad request: {err}"}))
            stdout.flush()
            if isinstance(err, ProtocolError):
                return  # the stream is out of sync; let Chrome reconnect
            continue
        if message is None:
            return
        if watchdog:
            watchdog.begin()
        try:
            stdout.write(encode_message(handle(detector, message)))
            stdout.flush()
        finally:
            if watchdog:
                watchdog.end()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", type=Path, help="use this model folder instead of the Hugging Face cache")
    parser.add_argument("--check", action="store_true", help="score text from stdin, print the result as JSON and exit")
    args, _chrome_args = parser.parse_known_args()  # Chrome appends the caller's origin
    if args.check:
        print(json.dumps(Detector(args.model_dir).analyze(sys.stdin.read()), indent=2))
        return
    run(Detector(args.model_dir))


def run(detector: Any) -> None:
    """Serve Chrome on stdin/stdout until it disconnects or the host is idle."""
    stdin, stdout = sys.stdin.buffer, sys.stdout.buffer
    # Anything a library prints must not corrupt the framed stream.
    sys.stdout = sys.stderr
    watchdog = IdleWatchdog(IDLE_SECONDS, exit_when_idle)
    watchdog.start()
    serve(detector, stdin, stdout, watchdog)


if __name__ == "__main__":
    main()
