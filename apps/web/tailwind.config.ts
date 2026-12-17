import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        brand: ["var(--font-brand)", "Space Grotesk", "Inter", "system-ui", "sans-serif"],
        sans: [
          "var(--font-sans)",
          "Inter",
          "PingFang SC",
          "Microsoft YaHei",
          "Hiragino Sans",
          "Noto Sans Thai",
          "system-ui",
          "sans-serif",
        ],
        mono: ["var(--font-mono)", "JetBrains Mono", "Consolas", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
