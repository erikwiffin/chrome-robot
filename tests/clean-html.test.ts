// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { cleanHtml } from "../src/content/clean-html";

function element(html: string): Element {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = html;
  return wrapper.firstElementChild!;
}

describe("cleanHtml", () => {
  it("keeps the picked element itself (outerHTML)", () => {
    expect(cleanHtml(element("<table><tr><td>1</td></tr></table>"))).toMatch(/^<table>/);
  });

  it("strips scripts, styles, svgs and comments", () => {
    const html = cleanHtml(
      element(`<article><!-- c --><style>p{}</style><p>Hi</p><script>x()</script><svg><path d="M0"/></svg><p>Bye<!-- d --></p></article>`),
    );
    expect(html).toBe("<article><p>Hi</p><p>Bye</p></article>");
  });

  it("does not modify the page", () => {
    const el = element("<div><script>x()</script><!-- c --><p>Hi</p></div>");
    const before = el.outerHTML;
    cleanHtml(el);
    expect(el.outerHTML).toBe(before);
  });

  it("returns nothing when the picked element is itself stripped", () => {
    expect(cleanHtml(element("<svg><circle/></svg>"))).toBe("");
  });
});
