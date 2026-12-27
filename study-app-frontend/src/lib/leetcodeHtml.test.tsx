// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownContent } from "../components/MarkdownContent";
import { isStatementUnedited, linkedStatementSlug, sanitizeLeetCodeHtml, statementImageUrl, statementToMarkdown } from "./leetcodeHtml";

const SRC = "https://assets.leetcode.com/uploads/2021/02/19/rev1ex1.jpg";

function imagesIn(html: string) {
  return Array.from(new DOMParser().parseFromString(sanitizeLeetCodeHtml(html), "text/html").querySelectorAll("img"));
}

describe("statement images", () => {
  it("keeps a LeetCode diagram with its size and nothing else", () => {
    const [img] = imagesIn(`<p>Hi</p><img alt="" src="${SRC}" onload="x()" style="width: 542px; height: 222px;" />`);
    expect(img.getAttribute("src")).toBe(SRC);
    expect(img.getAttribute("width")).toBe("542");
    expect(img.getAttribute("height")).toBe("222");
    expect(img.getAttribute("alt")).toBe("Problem diagram");
    expect(img.hasAttribute("onload")).toBe(false);
    expect(img.hasAttribute("style")).toBe(false);
  });

  it("leaves the size out when only one side is known", () => {
    const [img] = imagesIn(`<img src="${SRC}" style="width: 100%; height: 222px" />`);
    expect(img.hasAttribute("width")).toBe(false);
    expect(img.hasAttribute("height")).toBe(false);
  });

  it("drops images from any other host", () => {
    expect(imagesIn('<img src="https://evil.test/a.png"><img src="data:image/png;base64,AA"><img>')).toHaveLength(0);
    expect(statementImageUrl("https://assets.leetcode.com.evil.test/a.png")).toBeNull();
    expect(statementImageUrl("https://evil.test@assets.leetcode.com:81/a.png")).toBeNull();
    expect(statementImageUrl("javascript:alert(1)")).toBeNull();
    expect(statementImageUrl(SRC.replace("https", "http"))).toBe(SRC);
  });

  it("cleans what sits inside a tag it unwraps", () => {
    const out = sanitizeLeetCodeHtml(
      `<div><span><img src="${SRC}" onerror="x()"></span><p onclick="x()">Text <a href="javascript:x()">link</a></p><svg><script>x()</script></svg></div>`,
    );
    expect(out).not.toMatch(/onerror|onclick|javascript|script|<div|<span|<a|<svg/);
    expect(out).toContain(SRC);
    expect(out).toContain("<p>Text link</p>");
  });

  it("carries diagrams into a problem saved as text, and draws them", () => {
    const text = statementToMarkdown(`<p>Reverse it.</p><img src="${SRC}"><img src="https://evil.test/a.png"><p>Done.</p>`);
    expect(text).toBe(`Reverse it.\n\n![Problem diagram](${SRC})\n\nDone.`);
    const { container } = render(<MarkdownContent content={text} />);
    expect(container.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(SRC);
  });

  it("does not draw a Markdown image from another host", () => {
    const { container } = render(<MarkdownContent content="![x](https://evil.test/a.png)" />);
    expect(container.querySelector("img")).toBeNull();
  });
});

const STATEMENT = `<p>Given <code>nums[i] = [a<sub>i</sub>, b<sub>i</sub>]</code>, return <em>the <strong>sum</strong></em> in <strong>any order</strong>.</p>

<p>&nbsp;</p>
<p><strong class="example">Example 1:</strong></p>
<img alt="" src="${SRC}" style="width: 542px; height: 222px;" />
<pre>
<strong>Input:</strong> nums = [1,2]
<strong>Output:</strong> 3
</pre>

<p><strong>Constraints:</strong></p>
<ul>
	<li><code>1 &lt;= n &lt;= 10<sup>4</sup></code></li>
	<li>Sum fits in 2<sup>31</sup> - 1.</li>
</ul>`;

describe("a problem added by link", () => {
  it("is saved with the statement's own formatting", () => {
    expect(statementToMarkdown(STATEMENT)).toBe(
      [
        "Given `nums[i] = [a_i, b_i]`, return the **sum** in **any order**.",
        "**Example 1:**",
        `![Problem diagram](${SRC})`,
        "```\nInput: nums = [1,2]\nOutput: 3\n```",
        "**Constraints:**",
        "- `1 <= n <= 10^4`\n- Sum fits in 2^31 - 1.",
      ].join("\n\n"),
    );
  });

  it("keeps table rows", () => {
    expect(statementToMarkdown("<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>")).toBe(
      "| A | B |\n| --- | --- |\n| 1 | 2 |",
    );
    expect(sanitizeLeetCodeHtml("<table><tbody><tr><td>1</td></tr></tbody></table>")).toContain("<td>1</td>");
  });

  it("knows an untouched copy, old or new, from a rewritten one", () => {
    const old = new DOMParser().parseFromString(STATEMENT, "text/html").body.textContent ?? "";
    expect(isStatementUnedited(old, STATEMENT)).toBe(true);
    expect(isStatementUnedited(statementToMarkdown(STATEMENT), STATEMENT)).toBe(true);
    expect(isStatementUnedited(`${old} My note.`, STATEMENT)).toBe(false);
    expect(isStatementUnedited("", STATEMENT)).toBe(false);
  });

  it("finds the LeetCode slug only on the user's own linked problems", () => {
    expect(linkedStatementSlug({ url: "https://leetcode.com/problems/two-sum/", source: "user" })).toBe("two-sum");
    expect(linkedStatementSlug({ url: "https://leetcode.com/problems/two-sum/", source: "daily_kojo" })).toBeNull();
    expect(linkedStatementSlug({ url: "https://leetcode.com/problemset/" })).toBeNull();
    expect(linkedStatementSlug({ url: "https://evil.test/leetcode.com/problems/two-sum/" })).toBeNull();
    expect(linkedStatementSlug(null)).toBeNull();
  });
});
