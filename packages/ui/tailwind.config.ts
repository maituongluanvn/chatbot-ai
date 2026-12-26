import tailwindcss from "tailwindcss";

export default {
  content: ["./src/**/*.{vue,ts,tsx}"],
  theme: {
    colors: {
      primary: "var(--color-primary)",
      "primary-hover": "var(--color-primary-hover)",
      secondary: "var(--color-secondary)",
      "secondary-hover": "var(--color-secondary-hover)",
      surface: "var(--color-surface)",
      "surface-hover": "var(--color-surface-hover)",
      ink: "var(--color-ink)",
      "ink-muted": "var(--color-ink-muted)",
      border: "var(--color-border)",
      transparent: "transparent",
      white: "#ffffff",
      black: "#000000",
    },
  },
  plugins: [],
};
