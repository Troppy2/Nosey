import type { LCCustomProblem, LeetCodeProblemData } from "./types";
import "../styles/components/leetcode-statement.css";

// Where LeetCode statements keep their diagrams (checked against every problem
// in the catalog, 2026-12-27). An image from anywhere else is dropped, so a
// statement can never make the page call an unknown server.
const IMAGE_HOSTS = new Set(["assets.leetcode.com", "s3-lc-upload.s3.amazonaws.com", "upload.wikimedia.org"]);

export function statementImageUrl(raw: string | null | undefined): string | null {
  try {
    const url = new URL((raw ?? "").trim());
    if (url.protocol === "http:") url.protocol = "https:";
    return url.protocol === "https:" && !url.port && IMAGE_HOSTS.has(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

export const STATEMENT_IMAGE_CLASS = "lc-statement-img";
export const STATEMENT_IMAGE_ALT = "Problem diagram";

// LeetCode sizes its images with inline styles ("width: 600px; height: 287px").
function pixels(element: HTMLElement, side: "width" | "height"): string | null {
  const value = element.style[side] || element.getAttribute(side) || "";
  const match = /^(\d{1,4})(?:\.\d+)?(?:px)?$/.exec(value.trim());
  return match && Number(match[1]) > 0 ? match[1] : null;
}

const ALLOWED_TAGS = new Set([
  "p", "pre", "code", "strong", "b", "em", "i", "u", "br", "ul", "ol", "li", "sup", "sub", "img",
  "table", "thead", "tbody", "tr", "th", "td",
]);
const DROPPED_TAGS = new Set(["script", "style", "iframe", "object", "embed", "template", "noscript"]);

// Strips a LeetCode problem statement down to a safe subset of tags before it is
// rendered with dangerouslySetInnerHTML. Shared by LeetCode mode and the Mock
// Interview OA so both surfaces sanitize identically.
export function sanitizeLeetCodeHtml(html: string): string {
  if (typeof window === "undefined") return html;
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");

  const clean = (node: Node) => {
    if (node.nodeType === Node.COMMENT_NODE) {
      node.parentNode?.removeChild(node);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as HTMLElement;
    const tag = element.tagName.toLowerCase();
    if (DROPPED_TAGS.has(tag)) {
      element.remove();
      return;
    }
    // Children first: a tag that is unwrapped below hands its children to the
    // parent, and nothing visits them again after that.
    Array.from(element.childNodes).forEach(clean);
    if (!ALLOWED_TAGS.has(tag)) {
      element.replaceWith(...Array.from(element.childNodes));
      return;
    }
    const image =
      tag === "img"
        ? {
            src: statementImageUrl(element.getAttribute("src")),
            alt: element.getAttribute("alt")?.trim() || STATEMENT_IMAGE_ALT,
            width: pixels(element, "width"),
            height: pixels(element, "height"),
          }
        : null;
    Array.from(element.attributes).forEach((attribute) => element.removeAttribute(attribute.name));
    if (!image) return;
    if (!image.src) {
      element.remove();
      return;
    }
    element.setAttribute("class", STATEMENT_IMAGE_CLASS);
    element.setAttribute("alt", image.alt);
    element.setAttribute("referrerpolicy", "no-referrer");
    // Both sides or neither: the pair lets the browser hold the space open.
    if (image.width && image.height) {
      element.setAttribute("width", image.width);
      element.setAttribute("height", image.height);
    }
    element.setAttribute("src", image.src);
  };

  Array.from(doc.body.childNodes).forEach(clean);
  return doc.body.innerHTML;
}

// Superscripts and subscripts carry meaning in constraints: 10<sup>4</sup> is 10^4,
// never 104, and a<sub>i</sub> is a_i.
function script(mark: "^" | "_", inner: string): string {
  const text = inner.trim();
  if (!text) return "";
  return /^[\w*.]+$/.test(text) || /^-?\w+$/.test(text) ? `${mark}${text}` : `${mark}(${text})`;
}

// Everything inside code and example blocks: words as they are, no emphasis marks.
function literalText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/\u00a0/g, " ");
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const tag = (node as Element).tagName.toLowerCase();
  if (DROPPED_TAGS.has(tag) || tag === "img") return "";
  if (tag === "br") return "\n";
  const inner = Array.from(node.childNodes).map(literalText).join("");
  return tag === "sup" ? script("^", inner) : tag === "sub" ? script("_", inner) : inner;
}

function markdownImage(image: Element): string {
  const src = statementImageUrl(image.getAttribute("src"));
  if (!src || /[()\s]/.test(src)) return "";
  const alt = (image.getAttribute("alt") ?? "").replace(/[[\]\n]/g, " ").trim() || STATEMENT_IMAGE_ALT;
  return `\n\n![${alt}](${src})\n\n`;
}

// Puts the marks against the words: "<strong> Note: </strong>" is " **Note:** ".
function emphasis(mark: string, inner: string): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  // A run across blocks or around other marks has no clean Markdown form.
  if (!match || !match[2] || /[\n*`]/.test(match[2])) return inner;
  return `${match[1]}${mark}${match[2]}${mark}${match[3]}`;
}

function blockMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/[\s\u00a0]+/g, " ");
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (DROPPED_TAGS.has(tag)) return "";
  const inner = () => Array.from(element.childNodes).map(blockMarkdown).join("");
  switch (tag) {
    case "img":
      return markdownImage(element);
    case "br":
      return "\n";
    case "strong":
    case "b":
      return emphasis("**", inner());
    case "em":
    case "i":
      return emphasis("*", inner());
    case "sup":
      return script("^", inner());
    case "sub":
      return script("_", inner());
    case "code": {
      const text = literalText(element).replace(/\s+/g, " ").trim();
      return !text ? "" : text.includes("`") ? text : `\`${text}\``;
    }
    case "pre": {
      const text = literalText(element).replace(/^\s*\n/, "").trimEnd();
      const images = Array.from(element.querySelectorAll("img")).map(markdownImage).join("");
      return `${images}\n\n${text.trim() ? `\`\`\`\n${text}\n\`\`\`` : ""}\n\n`;
    }
    case "ul":
    case "ol": {
      const items = Array.from(element.children)
        .filter((child) => child.tagName.toLowerCase() === "li")
        .map((child, index) => {
          const text = Array.from(child.childNodes).map(blockMarkdown).join("").replace(/\n{2,}/g, "\n").trim();
          return `${tag === "ol" ? `${index + 1}.` : "-"} ${text.replace(/\n/g, "\n  ")}`;
        });
      return `\n\n${items.join("\n")}\n\n`;
    }
    case "table": {
      const rows = Array.from(element.querySelectorAll("tr")).map(
        (row) => `| ${Array.from(row.children).map((cell) => blockMarkdown(cell).replace(/\s+/g, " ").replace(/\|/g, "/").trim()).join(" | ")} |`,
      );
      if (rows.length === 0) return "";
      const columns = element.querySelector("tr")?.children.length ?? 1;
      return `\n\n${[rows[0], `|${" --- |".repeat(columns)}`, ...rows.slice(1)].join("\n")}\n\n`;
    }
    case "p":
    case "div":
      return `\n\n${inner().trim()}\n\n`;
    default:
      return inner();
  }
}

// The statement as Markdown, for a problem added by link: this is the copy that is
// saved, edited, read by Kojo and used in mock interviews.
export function statementToMarkdown(html: string): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  const text = Array.from(doc.body.childNodes).map(blockMarkdown).join("");
  // Example blocks keep their own spacing, so only the text between them is tidied.
  return text
    .split(/(```\n[\s\S]*?\n```)/)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n")))
    .join("")
    .trim();
}

/** The LeetCode slug behind a problem the user added by link, or null. */
export function linkedStatementSlug(problem?: Pick<LCCustomProblem, "url" | "source"> | null): string | null {
  if (!problem || (problem.source ?? "user") !== "user") return null;
  return /^https:\/\/leetcode\.com\/problems\/([a-z0-9-]+)\/?$/.exec(problem.url)?.[1] ?? null;
}

const wordsOnly = (text: string) => text.replace(/!\[[^\]\n]*\]\([^()\s]+\)/g, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// True while the saved copy still says what LeetCode says, in the plain text saved
// before 2026-12-27 or in Markdown. Once the user has edited it, their version wins.
export function isStatementUnedited(description: string, officialHtml: string): boolean {
  const saved = wordsOnly(description);
  if (!saved || !officialHtml) return false;
  const plain = new DOMParser().parseFromString(officialHtml, "text/html").body.textContent ?? "";
  return saved === wordsOnly(plain) || saved === wordsOnly(statementToMarkdown(officialHtml));
}

// A problem can be executed in-app only when it ships a Python Solution stub and
// at least one worked example to test against.
export function isLeetCodeRunnable(problemData?: LeetCodeProblemData | null): boolean {
  const snippet = problemData?.python_snippet ?? "";
  return snippet.includes("class Solution") && !!problemData?.examples.length;
}
