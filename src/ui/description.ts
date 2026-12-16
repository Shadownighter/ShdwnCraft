import DOMPurify from "dompurify";
import { marked } from "marked";
export function remoteImageUrl(input: unknown): string {
  if (typeof input !== "string" || input.length > 4096) return "";
  try {
    const url = new URL(input);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

export function description(raw: string, markdown: boolean) {
  const html = markdown ? marked.parse(raw, { async: false }) : raw;
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "svg", "math", "form"],
    FORBID_ATTR: ["srcset", "style", "id", "name"],
    SANITIZE_NAMED_PROPS: true,
    ALLOW_ARIA_ATTR: false,
    ALLOWED_TAGS:
      "h1 h2 h3 h4 p br hr strong em b i u s a blockquote ul ol li img pre code table thead tbody tr th td details summary".split(
        " ",
      ),
    ALLOWED_ATTR: ["href", "src", "alt", "title"],
    ALLOWED_URI_REGEXP: /^https:\/\//i,
  });
  if (!fragment) return document.createDocumentFragment();
  fragment.querySelectorAll("img").forEach((img) => {
    const src = remoteImageUrl(img.getAttribute("src"));
    if (!src) { img.remove(); return; }
    img.src = src;
    img.referrerPolicy = "no-referrer";
    img.loading = "lazy";
  });
  fragment.querySelectorAll("a").forEach((link) => {
    if (
      /^https:\/\/(www\.curseforge\.com|curseforge\.com|modrinth\.com|github\.com)\//i.test(
        link.href,
      )
    )
      link.dataset.cmd = "openSite:" + link.href;
    link.removeAttribute("href");
  });
  return fragment;
}
