/** Elements whose contents are never useful in Markdown output. */
const STRIPPED_SELECTORS = "script, style, svg";

/**
 * Serialize an element for conversion, minus scripts, styles, inline SVGs
 * and comments, which only cost tokens. Works on a clone, so the page is
 * untouched.
 */
export function cleanHtml(element: Element): string {
  const clone = element.cloneNode(true) as Element;

  if (clone.matches(STRIPPED_SELECTORS)) return "";
  for (const el of clone.querySelectorAll(STRIPPED_SELECTORS)) el.remove();

  const doc = clone.ownerDocument;
  const walker = doc.createTreeWalker(clone, NodeFilter.SHOW_COMMENT);
  const comments: Node[] = [];
  while (walker.nextNode()) comments.push(walker.currentNode);
  for (const comment of comments) comment.parentNode?.removeChild(comment);

  return clone.outerHTML;
}
