const MAX_BASENAME_LENGTH = 120;

/**
 * Turn a page title into a safe download filename (without extension).
 * chrome.downloads rejects names with path separators, reserved
 * characters, control characters, or leading/trailing dots.
 */
export function sanitizeFilename(title: string, fallback = "converted"): string {
  const cleaned = title
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[/\\:*?"<>|~]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, MAX_BASENAME_LENGTH)
    .trim();
  return cleaned || fallback;
}
