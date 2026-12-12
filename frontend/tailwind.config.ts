import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class", '[data-theme="dark"]'],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        accent: "var(--color-accent)",
        "bg-window": "var(--color-bg-window)",
        "bg-sidebar": "var(--color-bg-sidebar)",
        "bg-rail": "var(--color-bg-rail)",
        "bg-hover": "var(--color-bg-hover)",
        "bg-selected": "var(--color-bg-selected)",
        "bg-input": "var(--color-bg-input)",
        "text-primary": "var(--color-text-primary)",
        "text-secondary": "var(--color-text-secondary)",
        divider: "var(--color-divider)",
        "bubble-out": "var(--color-bubble-out)",
        "bubble-in": "var(--color-bubble-in)",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;
