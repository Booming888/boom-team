import type { Config } from "tailwindcss";

/**
 * Semantic Apple HIG tokens are defined as CSS variables in src/app/globals.css
 * (adaptive light/dark). Tailwind utilities below only reference those variables.
 */
const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        canvas: "var(--bg-canvas)",
        elevated: "var(--bg-elevated)",
        fill: {
          DEFAULT: "var(--bg-secondary)",
          2: "var(--bg-tertiary)",
          hover: "var(--bg-hover)",
          pressed: "var(--bg-pressed)",
        },
        inverse: {
          DEFAULT: "var(--bg-inverse)",
          hover: "var(--bg-inverse-hover)",
          surface: "var(--bg-inverse-surface)",
        },
        chrome: "var(--bg-chrome)",
        scrim: "var(--bg-scrim)",
        label: {
          DEFAULT: "var(--label-primary)",
          2: "var(--label-secondary)",
          3: "var(--label-tertiary)",
          "on-accent": "var(--label-on-accent)",
        },
        separator: {
          DEFAULT: "var(--separator-hairline)",
          strong: "var(--separator-strong)",
        },
        accent: {
          DEFAULT: "var(--accent-primary)",
          fill: "var(--accent-fill)",
          "fill-hover": "var(--accent-fill-hover)",
          label: "var(--accent-label)",
          tint: "var(--accent-tint)",
          "tint-strong": "var(--accent-tint-strong)",
          border: "var(--accent-border)",
        },
        success: {
          DEFAULT: "var(--status-success)",
          tint: "var(--status-success-tint)",
          dot: "var(--status-success-dot)",
        },
        warning: {
          DEFAULT: "var(--status-warning)",
          tint: "var(--status-warning-tint)",
          dot: "var(--status-warning-dot)",
        },
        error: {
          DEFAULT: "var(--status-error)",
          tint: "var(--status-error-tint)",
          dot: "var(--status-error-dot)",
        },
        info: {
          DEFAULT: "var(--status-info)",
          tint: "var(--status-info-tint)",
          dot: "var(--status-info-dot)",
        },
        // Legacy brand palette (kept for backward compatibility; prefer semantic tokens above)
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
        control: "var(--radius-md)",
        segment: "var(--radius-lg)",
        card: "var(--radius-card)",
        sheet: "var(--radius-sheet)",
      },
      boxShadow: {
        "elev-1": "var(--shadow-1)",
        "elev-2": "var(--shadow-2)",
        "elev-3": "var(--shadow-3)",
        segment: "var(--shadow-segment)",
      },
      transitionTimingFunction: {
        apple: "cubic-bezier(0.22, 1, 0.36, 1)",
        "apple-in-out": "cubic-bezier(0.65, 0, 0.35, 1)",
      },
      transitionDuration: {
        fast: "150ms",
        base: "200ms",
        slow: "280ms",
      },
      fontFamily: {
        brand: [
          "-apple-system",
          "BlinkMacSystemFont",
          '"SF Pro Display"',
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
          "-apple-system",
          "BlinkMacSystemFont",
          '"SF Pro Display"',
          '"SF Pro Text"',
          "var(--font-geist-sans)",
          "Geist",
          "Inter",
          "system-ui",
          "PingFang SC",
          "PingFang TC",
          "Hiragino Sans",
          "Microsoft YaHei",
          "Noto Sans Thai",
          "sans-serif",
        ],
        mono: [
          "ui-monospace",
          '"SF Mono"',
          "var(--font-geist-mono)",
          "Geist Mono",
          "SFMono-Regular",
          "Menlo",
          "Consolas",
          "monospace",
        ],
      },
      letterSpacing: {
        "apple-tight": "-0.022em",
        "apple-display": "-0.03em",
        caption: "0.04em",
      },
    },
  },
  plugins: [],
};

export default config;
