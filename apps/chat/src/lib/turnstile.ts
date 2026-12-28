const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface Turnstile {
  render(
    element: HTMLElement,
    options: {
      sitekey: string;
      language: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

const load = () =>
  new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = () => {
      const { turnstile } = window as unknown as { turnstile?: Turnstile };
      if (turnstile) resolve(turnstile);
      else reject(new Error("Turnstile did not start"));
    };
    script.onerror = () => reject(new Error("Turnstile did not load"));
    document.head.append(script);
  });

/** Shows Cloudflare's check. "onToken" gets null when a token has expired or the check failed. */
export async function showTurnstile(
  element: HTMLElement,
  sitekey: string,
  language: string,
  onToken: (token: string | null) => void,
): Promise<{ reset: () => void; remove: () => void }> {
  const turnstile = await load();
  const id = turnstile.render(element, {
    sitekey,
    language,
    callback: onToken,
    "expired-callback": () => onToken(null),
    "error-callback": () => onToken(null),
  });
  return { reset: () => turnstile.reset(id), remove: () => turnstile.remove(id) };
}
