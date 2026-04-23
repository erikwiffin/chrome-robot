#!/bin/bash
# Native messaging host for Chrome Robot: opens URLs in Firefox on macOS.
# Protocol: 4-byte LE uint32 length prefix + JSON body on stdin/stdout.

exec 2>>/tmp/firefox-opener.log

log() { printf '%s %s\n' "$(date '+%T')" "$*" >&2; }

log "Script started ($$)"

# Read the 4-byte LE length header.
# od -tu4 interprets 4 bytes as unsigned 32-bit int (correct on LE systems = all modern Macs).
msg_len=$(dd bs=4 count=1 2>/dev/null | od -An -tu4 | tr -d ' \n')
log "msg_len=$msg_len"

if [[ -z "$msg_len" || "$msg_len" -eq 0 ]]; then
  log "Empty or zero length; exiting"
  exit 1
fi

# Read the JSON body.
msg=$(dd bs=1 count="$msg_len" 2>/dev/null)
log "msg=$msg"

# Extract the URL.
url=$(printf '%s' "$msg" | sed -n 's/.*"url"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
log "url=$url"

# Open the URL in Firefox.
open -a Firefox "$url" >/dev/null 2>&1
log "open exit=$?"

# Write the native messaging response.
# awk handles null bytes correctly, unlike bash printf '%b' on macOS bash 3.2.
resp='{"success":true}'
rlen=${#resp}
log "Sending response: $resp (len=$rlen)"
awk -v len="$rlen" -v body="$resp" 'BEGIN {
  printf "%c%c%c%c%s", len%256, int(len/256)%256, int(len/65536)%256, int(len/16777216)%256, body
}'

log "Done"
