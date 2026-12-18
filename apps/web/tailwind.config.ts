import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        bt: {
          black: "#111111",
          white: "#FFFFFF",
          orange: "#FF4D00",
          "orange-hover": "#E04400",
          dark: "#181818",
          elevated: "#202020",
          warm: "#F7F7F5",
          border: "#EAEAEA",
          "border-dark": "#303030",
          secondary: "#737373",
          muted: "#A3A3A3",
          success: "#16A36A",
          warning: "#F2A900",
          error: "#E5484D",
        },
      },
      borderRadius: {
        "bt-sm": "6px",
        "bt-md": "10px",
        "bt-lg": "14px",
        "bt-xl": "18px",
      },
      fontFamily: {
        brand: [
          "var(--font-geist-sans)",
          "Geist",
          "Inter",
          "PingFang SC",
          "Microsoft YaHei",
          "Hiragino Sans",
          "Noto Sans Thai",
          "system-ui",
          "sans-serif",
        ],
        sans: [
          "var(--font-geist-sans)",
          "Geist",
          "Inter",
          "PingFang SC",
          "Microsoft YaHei",
          "Hiragino Sans",
          "Noto Sans Thai",
          "system-ui",
          "sans-serif",
        ],
        mono: [
          "var(--font-geist-mono)",
          "Geist Mono",
          "ui-monospace",
          "SFMono-Regular",
          "Consolas",
          "monospace",
        ],
      },
    },
  },
  plugins: [],
};

export default config;
