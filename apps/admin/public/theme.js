// Adds the dark class before the first paint when the device asks for dark.
// Nuxt UI's color-mode plugin follows the device after the app starts.
(() => {
  if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
    document.documentElement.classList.add("dark");
  }
})();
