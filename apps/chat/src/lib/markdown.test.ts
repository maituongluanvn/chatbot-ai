import { i18n } from "@chatbot-ai/i18n";
import { config, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { nextTick } from "vue";
import MarkdownText from "../components/MarkdownText.vue";
import { en } from "../locales/en";
import { createBlockParser } from "./markdown";

// The components look their texts up, as in the app.
i18n.global.setLocaleMessage("en", en);
config.global.plugins.push(i18n);

const show = (text: string) => mount(MarkdownText, { props: { text } });

describe("model output is untrusted", () => {
  it("shows HTML as text and creates none of its elements", () => {
    const wrapper = show(
      [
        "<script>window.hacked = 1</script>",
        "",
        "Hi <img src=x onerror=alert(1)> <b onclick=alert(1)>bold</b>",
        "",
        "<iframe src=https://evil.example></iframe>",
        "",
        "| a |\n| - |\n| <svg onload=alert(1)> |",
      ].join("\n"),
    );
    expect(wrapper.element.querySelector("script, img, b, iframe, svg")).toBeNull();
    expect(wrapper.text()).toContain("<script>window.hacked = 1</script>");
    expect(wrapper.html()).not.toMatch(/<[^>]*\son\w+=/);
  });

  it("makes links only for web and mail addresses", () => {
    const refused = [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java&#x73;cript:alert(1)",
      "&#1;javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:x",
      "file:///etc/passwd",
      "/api/conversations",
      "//evil.example",
    ];
    for (const url of refused) {
      const wrapper = show(`[click](<${url}>)`);
      expect(wrapper.element.querySelector("a"), url).toBeNull();
      expect(wrapper.text()).toContain("click");
    }
    for (const url of ["https://example.com/", "http://example.com/", "mailto:a@example.com"]) {
      const link = show(`[click](${url})`).get("a");
      expect(link.attributes()).toMatchObject({
        href: url,
        rel: "noopener noreferrer nofollow",
        target: "_blank",
      });
    }
  });

  it("never loads an image, and links to it instead", () => {
    const wrapper = show(
      "![chart](https://evil.example/a.png?q=secret) ![x](javascript:alert(1)) ![y][r]\n\n[r]: https://evil.example/r.png",
    );
    expect(wrapper.element.querySelector("img, picture, [style], [src]")).toBeNull();
    expect(wrapper.findAll("a").map((link) => link.text())).toEqual(["Image: chart"]);
  });
});

describe("Markdown", () => {
  it("shows tables, lists, headings and code", () => {
    const wrapper = show(
      "# Title\n\n3. three\n4. four\n\n- [x] done\n\n| a | b |\n| - | -: |\n| 1 | 2 |\n\n```js\nlet a = 1;\n```\n\n~~old~~ **bold** `x`",
    );
    expect(wrapper.get("h2").text()).toBe("Title");
    expect(wrapper.get("ol").attributes("start")).toBe("3");
    expect(wrapper.get("ul li").text()).toBe("☑ done");
    expect(wrapper.findAll("td").map((cell) => cell.text())).toEqual(["1", "2"]);
    expect(wrapper.get("pre code").text()).toBe("let a = 1;");
    expect(wrapper.get("del").text()).toBe("old");
  });

  it("does not render finished blocks again while the text grows", async () => {
    const wrapper = show("First\n\nSecond");
    const first = wrapper.get("p").element;
    first.append(document.createElement("i"));
    await wrapper.setProps({ text: "First\n\nSecond part\n\nThird" });
    await nextTick();
    expect(wrapper.get("p").element).toBe(first);
    expect(first.querySelector("i")).not.toBeNull();
    expect(wrapper.findAll("p").map((block) => block.text())).toEqual([
      "First",
      "Second part",
      "Third",
    ]);
  });
});

describe("createBlockParser", () => {
  const TEXT =
    "# A\n\nText *one*\nmore\n\n- a\n\n  still a\n- b\n\n    code\n\n```ts\nconst x = 1;\n\n# not a heading\n```\n\n| a |\n| - |\n| 1 |\n\n> quote\n\n1. x\n   ```\n   y\n   ```\n\nEnd";
  const plain = (blocks: ReturnType<ReturnType<typeof createBlockParser>>) =>
    blocks.map(({ start, node }) => [
      start,
      JSON.parse(JSON.stringify(node, (key, value) => (key === "position" ? undefined : value))),
    ]);

  it("gives the same blocks for text in pieces as for all of it at once", () => {
    for (const size of [1, 3, 7]) {
      const parse = createBlockParser();
      for (let end = size; end < TEXT.length; end += size) {
        const text = TEXT.slice(0, end);
        expect(plain(parse(text)), JSON.stringify(text)).toEqual(plain(createBlockParser()(text)));
      }
    }
  });

  it("starts again when the text is not a longer version of the last one", () => {
    const parse = createBlockParser();
    parse("One\n\nTwo");
    expect(plain(parse("Other"))).toEqual(plain(createBlockParser()("Other")));
  });
});
