import type { Locator, Page } from "@playwright/test";

/** Waits for CSS transitions (Nuxt UI controls animate colour changes) to finish. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => null)),
      ),
      new Promise((resolve) => setTimeout(resolve, 500)),
    ]),
  );
}

type Mode = "text" | "outline" | "ring" | "placeholder";

interface Measurement {
  /** WCAG contrast ratio rounded to two decimals. */
  ratio: number;
  color: string;
  width: string;
  style: string;
}

/**
 * Measures a colour against its composited background in the browser with the WCAG contrast
 * formula. Colours are parsed by a canvas so `oklab()`/`color-mix()` computed values work too.
 */
async function measure(locator: Locator, mode: Mode): Promise<Measurement> {
  return locator.evaluate((element, kind) => {
    type Rgba = [number, number, number, number];
    const parse = (raw: string): Rgba => {
      if (!raw || raw === "none" || raw === "transparent") return [0, 0, 0, 0];
      let css = raw.trim();
      if (css.includes("var(")) {
        const probe = document.createElement("span");
        probe.style.color = css;
        document.body.append(probe);
        css = getComputedStyle(probe).color;
        probe.remove();
      }
      const canvas = document.createElement("canvas");
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext("2d");
      if (!context) return [0, 0, 0, 0];
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const alpha = top[3];
      return [
        top[0] * alpha + bottom[0] * (1 - alpha),
        top[1] * alpha + bottom[1] * (1 - alpha),
        top[2] * alpha + bottom[2] * (1 - alpha),
        1,
      ];
    };
    const backgroundOf = (start: Element): Rgba => {
      const nodes: Element[] = [];
      for (let node: Element | null = start; node; node = node.parentElement) nodes.push(node);
      let background: Rgba = [255, 255, 255, 1];
      for (let index = nodes.length - 1; index >= 0; index -= 1) {
        const layer = parse(getComputedStyle(nodes[index]).backgroundColor);
        if (layer[3] > 0) background = over(layer, background);
      }
      return background;
    };
    const channel = (value: number) => {
      const scaled = value / 255;
      return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (color: Rgba) =>
      0.2126 * channel(color[0]) + 0.7152 * channel(color[1]) + 0.0722 * channel(color[2]);
    const ratio = (foreground: Rgba, background: Rgba) => {
      const first = luminance(foreground);
      const second = luminance(background);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    };

    const style = getComputedStyle(element);
    if (kind === "outline") {
      const background = backgroundOf(element.parentElement ?? element);
      const foreground = parse(style.outlineColor);
      return {
        ratio: Number(ratio(over(foreground, background), background).toFixed(2)),
        color: style.outlineColor,
        width: style.outlineWidth,
        style: style.outlineStyle,
      };
    }
    if (kind === "ring") {
      const background = backgroundOf(element);
      const foreground = parse(style.getPropertyValue("--tw-ring-color"));
      return {
        ratio: Number(ratio(over(foreground, background), background).toFixed(2)),
        color: style.getPropertyValue("--tw-ring-color").trim(),
        width: style.boxShadow,
        style: "ring",
      };
    }

    let opacity = 1;
    for (let node: Element | null = element; node; node = node.parentElement) {
      opacity *= Number(getComputedStyle(node).opacity || 1);
    }
    const background = backgroundOf(element);
    const raw =
      kind === "placeholder" ? getComputedStyle(element, "::placeholder").color : style.color;
    const foreground = parse(raw);
    const blended = over(
      [foreground[0], foreground[1], foreground[2], foreground[3] * opacity],
      background,
    );
    return {
      ratio: Number(ratio(blended, background).toFixed(2)),
      color: raw,
      width: "0",
      style: kind,
    };
  }, mode);
}

/** WCAG contrast of the element's text colour (with its opacity) against its background. */
export async function textContrast(locator: Locator): Promise<number> {
  return (await measure(locator, "text")).ratio;
}

/** WCAG contrast of an input's placeholder against the input background. */
export async function placeholderContrast(locator: Locator): Promise<number> {
  return (await measure(locator, "placeholder")).ratio;
}

/** WCAG contrast of the control's inset ring colour (`--tw-ring-color`) against its background. */
export async function ringContrast(locator: Locator): Promise<number> {
  return (await measure(locator, "ring")).ratio;
}

/** A focused control's outline, measured against the surface behind it. */
export async function outlineContrast(locator: Locator): Promise<Measurement> {
  return measure(locator, "outline");
}
