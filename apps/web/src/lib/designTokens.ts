/**
 * Canvas-safe mirror of the semantic design tokens in src/app/globals.css.
 * ECharts renders to <canvas> and cannot resolve CSS custom properties, so chart
 * components read colors from here. Keep values in sync with globals.css.
 */
export interface ChartTokens {
  labelPrimary: string;
  labelSecondary: string;
  separator: string;
  gridline: string;
  tooltipBg: string;
  tooltipBorder: string;
  accent: string;
  accentLabel: string;
  axisPointerShade: string;
  fontFamily: string;
}

const SYSTEM_FONT =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Geist", "Inter", system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';

const LIGHT: ChartTokens = {
  labelPrimary: "#1D1D1F",
  labelSecondary: "#6E6E73",
  separator: "rgba(0, 0, 0, 0.08)",
  gridline: "rgba(0, 0, 0, 0.05)",
  tooltipBg: "rgba(255, 255, 255, 0.86)",
  tooltipBorder: "rgba(0, 0, 0, 0.08)",
  accent: "#FF4D00",
  accentLabel: "#C2410C",
  axisPointerShade: "rgba(0, 0, 0, 0.035)",
  fontFamily: SYSTEM_FONT,
};

const DARK: ChartTokens = {
  labelPrimary: "#F5F5F7",
  labelSecondary: "#98989D",
  separator: "rgba(255, 255, 255, 0.10)",
  gridline: "rgba(255, 255, 255, 0.06)",
  tooltipBg: "rgba(28, 28, 30, 0.86)",
  tooltipBorder: "rgba(255, 255, 255, 0.10)",
  accent: "#FF4D00",
  accentLabel: "#FF7A40",
  axisPointerShade: "rgba(255, 255, 255, 0.05)",
  fontFamily: SYSTEM_FONT,
};

export function chartTokens(isDark: boolean): ChartTokens {
  return isDark ? DARK : LIGHT;
}

/** Frosted-glass tooltip CSS (ECharts `extraCssText`) shared by every chart. */
export function chartTooltipCss(isDark: boolean): string {
  const shadow = isDark
    ? "0 12px 32px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.08)"
    : "0 12px 32px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.04)";
  return [
    "backdrop-filter: blur(20px) saturate(180%)",
    "-webkit-backdrop-filter: blur(20px) saturate(180%)",
    "border-radius: 12px",
    `box-shadow: ${shadow}`,
    "font-variant-numeric: tabular-nums",
    "padding: 10px 12px",
  ].join(";");
}
