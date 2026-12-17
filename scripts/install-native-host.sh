#!/usr/bin/env bash
# Install (or remove) the Chrome Robot "Open in Firefox" native messaging host.
#
# Usage:
#   scripts/install-native-host.sh <EXTENSION_ID> [--debug]
#   scripts/install-native-host.sh --uninstall
#
# Find the extension ID on chrome://extensions after loading dist/.
# --debug enables logging to ~/Library/Logs/chrome-robot-firefox-opener.log.

set -euo pipefail

HOST_NAME="com.chrome_robot.firefox_opener"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "The Firefox opener only supports macOS." >&2
  exit 1
fi

INSTALL_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
MANIFEST="$INSTALL_DIR/$HOST_NAME.json"
INSTALLED_SCRIPT="$INSTALL_DIR/firefox-opener.sh"

usage() {
  sed -n '4,6p' "$0" | sed 's/^# //' >&2
  exit 1
}

if [[ "${1:-}" == "--uninstall" ]]; then
  rm -f "$MANIFEST" "$INSTALLED_SCRIPT"
  echo "Removed $MANIFEST and $INSTALLED_SCRIPT"
  exit 0
fi

EXTENSION_ID="${1:-}"
DEBUG=0
[[ "${2:-}" == "--debug" ]] && DEBUG=1
[[ -n "$EXTENSION_ID" ]] || usage
if ! [[ "$EXTENSION_ID" =~ ^[a-p]{32}$ ]]; then
  echo "\"$EXTENSION_ID\" doesn't look like an extension ID (32 letters a-p)." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TEMPLATE="$REPO_ROOT/native-host/$HOST_NAME.json"

mkdir -p "$INSTALL_DIR"

# Copy the script next to the manifest: Chrome can't run it from ~/Documents
# (TCC-protected on macOS), but ~/Library/Application Support is fine.
sed "s/^DEBUG=0$/DEBUG=$DEBUG/" "$REPO_ROOT/native-host/firefox-opener.sh" >"$INSTALLED_SCRIPT"
chmod +x "$INSTALLED_SCRIPT"

sed \
  -e "s|/PATH/TO/firefox-opener.sh|$INSTALLED_SCRIPT|g" \
  -e "s|EXTENSION_ID|$EXTENSION_ID|g" \
  "$TEMPLATE" >"$MANIFEST"

echo "Installed native host manifest: $MANIFEST"
echo "Installed script: $INSTALLED_SCRIPT"
[[ $DEBUG == 1 ]] && echo "Debug logging: ~/Library/Logs/chrome-robot-firefox-opener.log"
echo "Reload the extension from chrome://extensions to pick up the changes."
