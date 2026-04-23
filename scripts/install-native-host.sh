#!/usr/bin/env bash
# Install the Firefox opener native messaging host.
# Usage: ./scripts/install-native-host.sh <EXTENSION_ID>

set -euo pipefail

EXTENSION_ID="${1:-}"
if [[ -z "$EXTENSION_ID" ]]; then
  echo "Usage: $0 <EXTENSION_ID>" >&2
  echo "Find the extension ID on chrome://extensions after loading the unpacked dist/ folder." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SHELL_SCRIPT="$REPO_ROOT/native-host/firefox-opener.sh"
TEMPLATE="$REPO_ROOT/native-host/com.chrome_robot.firefox_opener.json"
if [[ "$(uname)" == "Darwin" ]]; then
  INSTALL_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
else
  INSTALL_DIR="$HOME/.config/google-chrome/NativeMessagingHosts"
fi
OUTPUT="$INSTALL_DIR/com.chrome_robot.firefox_opener.json"
INSTALLED_SCRIPT="$INSTALL_DIR/firefox-opener.sh"

mkdir -p "$INSTALL_DIR"

# Copy the script to the same directory as the manifest so Chrome can access it
# (~/Documents is TCC-protected on macOS; ~/Library/Application Support is not)
cp "$SHELL_SCRIPT" "$INSTALLED_SCRIPT"
chmod +x "$INSTALLED_SCRIPT"

sed \
  -e "s|/PATH/TO/firefox-opener.sh|$INSTALLED_SCRIPT|g" \
  -e "s|EXTENSION_ID|$EXTENSION_ID|g" \
  "$TEMPLATE" > "$OUTPUT"

echo "Installed native host manifest to: $OUTPUT"
echo "Installed script to: $INSTALLED_SCRIPT"
echo "Reload the extension from chrome://extensions to pick up the changes."
