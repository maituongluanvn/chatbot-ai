import { i18n } from "@chatbot-ai/i18n";
import type { Nodes, Table } from "mdast";
import { type FunctionalComponent, h, type VNodeChild } from "vue";
import { safeUrl } from "../lib/markdown";
import CodeBlock from "./CodeBlock.vue";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

const all = (nodes: Nodes[]): VNodeChild[] => nodes.map(render);

const link = (url: string | null, children: VNodeChild[]) =>
  url
    ? h(
        "a",
        {
          href: url,
          target: "_blank",
          rel: "noopener noreferrer nofollow",
          class: `text-link underline ${FOCUS}`,
        },
        children,
      )
    : h("span", children);

const table = ({ align, children: [head, ...rows] }: Table) => {
  const cells = (row: Table["children"][number], tag: "th" | "td") =>
    row.children.map((cell, index) =>
      h(
        tag,
        {
          scope: tag === "th" ? "col" : undefined,
          class: [
            "border-b border-hairline px-3 py-2",
            tag === "th" && "font-medium",
            align?.[index] === "right"
              ? "text-right"
              : align?.[index] === "center"
                ? "text-center"
                : "text-left",
          ],
        },
        all(cell.children),
      ),
    );
  return h(
    "div",
    {
      class: `overflow-x-auto ${FOCUS}`,
      tabindex: 0,
      role: "region",
      "aria-label": i18n.global.t("markdown.table"),
    },
    h("table", { class: "min-w-full text-sm" }, [
      h("thead", h("tr", cells(head, "th"))),
      h(
        "tbody",
        rows.map((row) => h("tr", cells(row, "td"))),
      ),
    ]),
  );
};

/** Builds elements from the parsed text. HTML in it is shown as text, never run. */
function render(node: Nodes): VNodeChild {
  switch (node.type) {
    case "text":
    case "html":
      return node.value;
    case "paragraph":
      return h("p", all(node.children));
    case "heading":
      // The page has the h1. Levels 1 and 2 of an answer look the same.
      return h(
        `h${Math.min(node.depth + 1, 6)}`,
        { class: node.depth < 3 ? "text-xl font-medium" : "font-medium" },
        all(node.children),
      );
    case "strong":
      return h("strong", { class: "font-medium" }, all(node.children));
    case "emphasis":
      return h("em", all(node.children));
    case "delete":
      return h("del", all(node.children));
    case "inlineCode":
      return h("code", { class: "rounded-lg bg-surface px-1 text-[0.9em]" }, node.value);
    case "break":
      return h("br");
    case "thematicBreak":
      return h("hr", { class: "border-hairline" });
    case "blockquote":
      return h(
        "blockquote",
        { class: "space-y-3 border-l-2 border-control pl-4 text-ink-muted" },
        all(node.children),
      );
    case "list":
      return h(
        node.ordered ? "ol" : "ul",
        {
          start: node.ordered && node.start !== 1 ? node.start : undefined,
          class: ["space-y-1 pl-6", node.ordered ? "list-decimal" : "list-disc"],
        },
        all(node.children),
      );
    case "listItem": {
      const check = node.checked === true ? "☑ " : node.checked === false ? "☐ " : null;
      const children = node.children.flatMap((child) =>
        // A short item needs no paragraph around its text.
        child.type === "paragraph" && !node.spread ? all(child.children) : [render(child)],
      );
      return h("li", { class: "space-y-1" }, [check, ...children]);
    }
    case "code":
      return h(CodeBlock, { code: node.value, language: node.lang?.toLowerCase() ?? "" });
    case "table":
      return table(node);
    case "link":
      return link(safeUrl(node.url), all(node.children));
    case "image": {
      // Loading it would tell its server that the answer was read, so only link to it.
      const url = safeUrl(node.url, ["http:", "https:"]);
      return link(url, [
        i18n.global.t("markdown.image", {
          alt: node.alt || i18n.global.t("markdown.noDescription"),
        }),
      ]);
    }
    case "linkReference":
      return h("span", all(node.children));
    case "imageReference":
      return node.alt ?? "";
    case "footnoteReference":
      return h("sup", node.label ?? node.identifier);
    case "footnoteDefinition":
      return h("div", { class: "text-sm text-ink-muted" }, [
        `${node.label ?? node.identifier}. `,
        ...all(node.children),
      ]);
    default:
      return null;
  }
}

const MarkdownBlock: FunctionalComponent<{ node: Nodes }> = ({ node }) => render(node);
MarkdownBlock.props = ["node"];
export default MarkdownBlock;
