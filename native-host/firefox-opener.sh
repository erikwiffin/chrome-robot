#!/bin/bash
# Chrome Robot native messaging host: opens http(s) URLs in Firefox (macOS).
#
# Protocol (https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging):
# each message is a 4-byte little-endian length followed by that many bytes
# of UTF-8 JSON, on stdin (request) and stdout (response).
# Request:  {"url": "https://..."}
# Response: {"success": true} or {"success": false, "error": "..."}

set -u

# Set to 1 to log to ~/Library/Logs/chrome-robot-firefox-opener.log
# (the installer's --debug flag does this). Off by default: it records URLs.
DEBUG=0
MAX_MESSAGE_BYTES=65536

log() {
  [[ $DEBUG == 1 ]] || return 0
  printf '%s [%s] %s\n' "$(date '+%F %T')" "$$" "$*" >>"$HOME/Library/Logs/chrome-robot-firefox-opener.log"
}

# Write one response and exit. $1 must be plain-ASCII JSON under 256 bytes.
respond() {
  log "response: $1"
  LC_ALL=C awk -v body="$1" 'BEGIN {
    len = length(body)
    printf "%c%c%c%c%s", len % 256, int(len / 256) % 256, int(len / 65536) % 256, int(len / 16777216) % 256, body
  }'
  exit 0
}

# $1: a fixed message containing no quotes or backslashes.
fail() { respond "{\"success\":false,\"error\":\"$1\"}"; }

# dd bs=1 reads exactly the bytes asked for, never past the message.
msg_len=$(dd bs=1 count=4 2>/dev/null | LC_ALL=C od -An -tu4 | tr -d ' \n')
log "length: ${msg_len:-<none>}"
if ! [[ $msg_len =~ ^[0-9]+$ ]] || ((msg_len == 0 || msg_len > MAX_MESSAGE_BYTES)); then
  fail "Invalid message length"
fi
msg=$(dd bs=1 count="$msg_len" 2>/dev/null)
log "message: $msg"

# Parse with a real JSON parser (JavaScript for Automation, built into macOS)
# and accept only absolute http(s) URLs without whitespace.
url=$(osascript -l JavaScript -e '
  function run(argv) {
    try {
      const url = JSON.parse(argv[0]).url;
      return typeof url === "string" && /^https?:\/\/[^\s]+$/i.test(url) ? url : "";
    } catch (e) {
      return "";
    }
  }' "$msg" 2>/dev/null)
log "url: ${url:-<rejected>}"
[[ -n $url ]] || fail "Message did not contain an http(s) URL"

if ! open -a Firefox "$url" >/dev/null 2>&1; then
  fail "Could not open Firefox. Is it installed?"
fi
respond '{"success":true}'
