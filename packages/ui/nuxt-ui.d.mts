import type { NuxtUIOptions } from "@nuxt/ui/vite";

export declare const nuxtUiOptions: NuxtUIOptions;

export declare function nuxtUiCspPlugin(): {
  name: string;
  enforce: "pre";
  transform(code: string, id: string): string | undefined;
};
