"use client";

import React from "react";

/**
 * Official CAD-exact SVG paths of the BOOM TEAM Modular BT Symbol (`viewBox="0 0 256 256"`).
 */
export const BT_SYMBOL_PATHS = {
  orange:
    "M 42 44 L 92 44 C 100.8 44 108 51.2 108 60 L 108 82 C 108 100.8 92.8 116 74 116 L 42 116 C 29.8 116 20 106.2 20 94 L 20 66 C 20 53.8 29.8 44 42 44 Z",
  bridge:
    "M 138 44 L 200 44 C 219.9 44 236 60.1 236 80 C 236 99.9 219.9 116 200 116 L 154 116 C 126.5 116 108 134.5 108 162 L 108 194 C 108 203.9 99.9 212 90 212 L 40 212 C 28.9 212 20 203.1 20 192 L 20 166 C 20 147.2 35.2 132 54 132 L 78 132 C 105.5 132 124 113.5 124 86 L 124 58 C 124 50.3 130.3 44 138 44 Z",
  lobe:
    "M 160 132 L 196 132 C 218.1 132 236 149.9 236 172 C 236 194.1 218.1 212 196 212 L 138 212 C 131.4 212 126 206.6 126 200 L 126 166 C 126 147.2 141.2 132 160 132 Z",
} as const;

export interface BoomTeamMarkProps {
  size?: number;
  /**
   * `symbol-light`: #FF4D00 + #111111 (bare symbol on light surfaces)
   * `symbol-dark`:  #FF4D00 + #FFFFFF (bare symbol on dark surfaces)
   * `symbol-auto`:  #FF4D00 + current theme ink (#111111 light / #FFFFFF dark)
   * `app-dark`:     Official App Icon (Dark) squircle (#111111 bg + #FF4D00 + #FFFFFF)
   * `app-light`:    Official App Icon (Light) squircle (#FFFFFF bg + #EAEAEA border + #FF4D00 + #111111)
   * `mono-black`:   Monochrome #111111
   * `mono-white`:   Monochrome #FFFFFF
   */
  variant?:
    | "symbol-light"
    | "symbol-dark"
    | "symbol-auto"
    | "app-dark"
    | "app-light"
    | "mono-black"
    | "mono-white";
  className?: string;
}

export function BoomTeamMark({
  size = 32,
  variant = "symbol-auto",
  className = "",
}: BoomTeamMarkProps) {
  if (variant === "app-dark" || variant === "app-light") {
    const isDarkIcon = variant === "app-dark";
    const bg = isDarkIcon ? "#111111" : "#FFFFFF";
    const btFill = isDarkIcon ? "#FFFFFF" : "#111111";
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 256 256"
        fill="none"
        role="img"
        aria-label="BOOM TEAM"
        className={`shrink-0 select-none ${className}`}
      >
        <rect x="8" y="8" width="240" height="240" rx="56" fill={bg} />
        {!isDarkIcon && (
          <rect
            x="10"
            y="10"
            width="236"
            height="236"
            rx="54"
            stroke="#EAEAEA"
            strokeWidth="4"
          />
        )}
        <g transform="translate(30.72 30.72) scale(0.76)">
          <path d={BT_SYMBOL_PATHS.orange} fill="#FF4D00" />
          <path d={BT_SYMBOL_PATHS.bridge} fill={btFill} />
          <path d={BT_SYMBOL_PATHS.lobe} fill={btFill} />
        </g>
      </svg>
    );
  }

  const orangeFill =
    variant === "mono-black"
      ? "#111111"
      : variant === "mono-white"
        ? "#FFFFFF"
        : "#FF4D00";

  const btClass =
    variant === "symbol-dark" || variant === "mono-white"
      ? "fill-white"
      : variant === "symbol-light" || variant === "mono-black"
        ? "fill-[#111111]"
        : "fill-[#111111] dark:fill-white";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      role="img"
      aria-label="BOOM TEAM"
      className={`shrink-0 select-none ${className}`}
    >
      <path d={BT_SYMBOL_PATHS.orange} fill={orangeFill} />
      <path d={BT_SYMBOL_PATHS.bridge} className={btClass} />
      <path d={BT_SYMBOL_PATHS.lobe} className={btClass} />
    </svg>
  );
}

interface BrandLogoProps {
  iconSize?: number;
  layout?: "horizontal" | "stacked";
  showWordmark?: boolean;
  showSubtitle?: boolean;
  subtitle?: string;
  tone?: "dark-bg" | "light-bg" | "adaptive";
  appIconBadge?: boolean;
  compact?: boolean;
  className?: string;
}

/**
 * Canonical BOOM TEAM Brand Lockup implementing the Modular Intelligence v1.0 Guidelines:
 * - Symbol: Modular BT negative-space monogram (#FF4D00 BOOM Orange + #111111 Jet Black / #FFFFFF Pure White)
 * - Wordmark: Geist Sans 700/800 tight geometric tracking
 * - Primary brand line: "Make Every Hour Count."
 */
export function BrandLogo({
  iconSize = 32,
  layout = "horizontal",
  showWordmark = true,
  showSubtitle = false,
  subtitle = "Make Every Hour Count.",
  tone = "adaptive",
  appIconBadge = false,
  compact = false,
  className = "",
}: BrandLogoProps) {
  const primaryTextCls =
    tone === "dark-bg"
      ? "text-white"
      : tone === "light-bg"
        ? "text-[#111111]"
        : "text-[#111111] dark:text-white";

  const subTextCls =
    tone === "dark-bg"
      ? "text-[#A3A3A3]"
      : tone === "light-bg"
        ? "text-[#737373]"
        : "text-[#737373] dark:text-[#A3A3A3]";

  const markVariant: BoomTeamMarkProps["variant"] = appIconBadge
    ? "app-dark"
    : tone === "dark-bg"
      ? "symbol-dark"
      : tone === "light-bg"
        ? "symbol-light"
        : "symbol-auto";

  if (layout === "stacked") {
    return (
      <span
        className={`inline-flex flex-col items-center text-center select-none ${className}`}
      >
        <BoomTeamMark size={iconSize} variant={markVariant} />
        {showWordmark && (
          <span className="mt-2 flex flex-col leading-[0.98] font-sans font-extrabold tracking-[-0.03em]">
            <span className={`text-[15px] ${primaryTextCls}`}>BOOM</span>
            <span className="text-[15px] text-[#FF4D00]">TEAM</span>
          </span>
        )}
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-2.5 min-w-0 select-none ${className}`}>
      <BoomTeamMark size={iconSize} variant={markVariant} />
      {showWordmark && (
        <span className="min-w-0 flex flex-col justify-center leading-none">
          <span
            className={`font-sans font-extrabold ${
              compact ? "text-[14px]" : "text-[15px] sm:text-[16px]"
            } tracking-[-0.03em] truncate ${primaryTextCls}`}
          >
            BOOM TEAM
          </span>
          {showSubtitle && (
            <span
              className={`font-sans text-[10.5px] font-medium tracking-[0.02em] mt-1 truncate ${subTextCls}`}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
