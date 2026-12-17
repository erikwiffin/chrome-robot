"""Chrome Robot AI-text detector: a native messaging host.

Chrome starts this process when the extension connects (chrome.runtime.
connectNative) and keeps it running while the port is open, so the model is
loaded once and reused. The process exits when Chrome closes stdin.

Framing (https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging):
each message is a 4-byte little-endian length, then that many bytes of UTF-8
JSON. Chrome caps messages from the host at 1 MB.

Requests:  {"id": 1, "type": "detect", "text": "..."}
           {"id": 2, "type": "status"}
Responses: {"id": 1, "ok": true, "result": {...}}
           {"id": 1, "ok": false, "error": "..."}

Nothing is logged except errors (to stderr); text is never written anywhere.
"""
from __future__ import annotations

import argparse
import json
import struct
import sys
import traceback
from pathlib import Path
from typing import Any, BinaryIO, Dict, Optional

from detector import Detector

MAX_REQUEST_BYTES = 16 * 1024 * 1024
MAX_RESPONSE_BYTES = 1024 * 1024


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
        if kind == "status":
            return {"id": request_id, "ok": True, "result": detector.status()}
        return {"id": request_id, "ok": False, "error": f"Unknown request type: {kind!r}"}
    except ValueError as err:
        return {"id": request_id, "ok": False, "error": str(err)}
    except Exception as err:  # report, keep serving
        traceback.print_exc(file=sys.stderr)
        return {"id": request_id, "ok": False, "error": f"{type(err).__name__}: {err}"}


def serve(detector: Any, stdin: BinaryIO, stdout: BinaryIO) -> None:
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
        stdout.write(encode_message(handle(detector, message)))
        stdout.flush()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", type=Path, help="use this model folder instead of the Hugging Face cache")
    parser.add_argument("--check", action="store_true", help="score text from stdin, print the result as JSON and exit")
    args, _chrome_args = parser.parse_known_args()  # Chrome appends the caller's origin
    if args.check:
        print(json.dumps(Detector(args.model_dir).analyze(sys.stdin.read()), indent=2))
        return
    stdin, stdout = sys.stdin.buffer, sys.stdout.buffer
    # Anything a library prints must not corrupt the framed stream.
    sys.stdout = sys.stderr
    serve(Detector(args.model_dir), stdin, stdout)


if __name__ == "__main__":
    main()
