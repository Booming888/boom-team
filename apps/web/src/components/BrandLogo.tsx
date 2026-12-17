"use client";

import React, { useId } from "react";

interface BoomTeamMarkProps {
  size?: number;
  className?: string;
}

/**
 * High-Tech Squared-Align BOOM (top) / TEAM (bottom) Architectural Vector Mark.
 * Identical geometry to the Windows/macOS/Linux desktop application icon.
 */
export function BoomTeamMark({ size = 36, className = "" }: BoomTeamMarkProps) {
  const uid = useId().replace(/:/g, "");
  const bgId = `bt-bg-${uid}`;
  const glowId = `bt-glow-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 select-none ${className}`}
    >
      <defs>
        <linearGradient id={bgId} x1="128" y1="8" x2="128" y2="248" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#171A23" />
          <stop offset="100%" stopColor="#08090C" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="84%" r="48%">
          <stop offset="0%" stopColor="#FF6600" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#FF6600" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect x="6" y="6" width="244" height="244" rx="54" fill={`url(#${bgId})`} />
      <rect x="6" y="6" width="244" height="244" rx="54" fill={`url(#${glowId})`} />
      <rect
        x="9"
        y="9"
        width="238"
        height="238"
        rx="51"
        stroke="#FFFFFF"
        strokeOpacity="0.18"
        strokeWidth="4"
      />

      {/* ROW 1: B O O M (Squared flush-aligned x=32..224) */}
      <path
        fill="#FFFFFF"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M32 46H59.5C66.4 46 71.5 51.1 71.5 58V67C71.5 72.2 68.4 76.2 63.8 78.2C69.4 80.1 73 84.8 73 91V103.5C73 110.4 67.6 116 60.5 116H32V46ZM43 55.5V74H57.5C60.2 74 61.5 72.5 61.5 69.8V59.8C61.5 57.1 60.2 55.5 57.5 55.5H43ZM43 83.5V106.5H59C61.8 106.5 63 104.9 63 102V88C63 85.1 61.8 83.5 59 83.5H43Z"
      />
      <path
        fill="#FFFFFF"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M94.5 46H110.5C117.4 46 123 51.6 123 58.5V103.5C123 110.4 117.4 116 110.5 116H94.5C87.6 116 82 110.4 82 103.5V58.5C82 51.6 87.6 46 94.5 46ZM93 58.5V103.5C93 104.9 94.1 106 95.5 106H109.5C110.9 106 112 104.9 112 103.5V58.5C112 57.1 110.9 56 109.5 56H95.5C94.1 56 93 57.1 93 58.5Z"
      />
      <path
        fill="#FFFFFF"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M145.5 46H161.5C168.4 46 174 51.6 174 58.5V103.5C174 110.4 168.4 116 161.5 116H145.5C138.6 116 133 110.4 133 103.5V58.5C133 51.6 138.6 46 145.5 46ZM144 58.5V103.5C144 104.9 145.1 106 146.5 106H160.5C161.9 106 163 104.9 163 103.5V58.5C163 57.1 161.9 56 160.5 56H146.5C145.1 56 144 57.1 144 58.5Z"
      />
      <path
        fill="#FFFFFF"
        d="M183 46H193.2L203.5 78.5L213.8 46H224V116H214.2V71.5L207.4 98H199.6L192.8 71.5V116H183V46Z"
      />

      {/* ROW 2: T E A M (Squared flush-aligned x=32..224) */}
      <path fill="#FF6600" d="M32 132H73V142.5H58V202H47V142.5H32V132Z" />
      <path fill="#FF6600" d="M82 132H123V142H93V161.5H118V171.5H93V192H123V202H82V132Z" />
      <path
        fill="#FF6600"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M147.8 132H159.2L174 202H163L160.2 186.5H146.8L144 202H133L147.8 132ZM148.6 176.5H158.4L153.5 148.5L148.6 176.5Z"
      />
      <path
        fill="#FF6600"
        d="M183 132H193.2L203.5 164.5L213.8 132H224V202H214.2V157.5L207.4 184H199.6L192.8 157.5V202H183V132Z"
      />

      {/* Telemetry Pulse Indicator Bar */}
      <rect x="32" y="218" width="134" height="6" rx="3" fill="#FF6600" />
      <rect x="176" y="218" width="48" height="6" rx="3" fill="#FFFFFF" fillOpacity="0.5" />
    </svg>
  );
}

interface BrandLogoProps {
  iconSize?: number;
  showWordmark?: boolean;
  showSubtitle?: boolean;
  subtitle?: string;
  tone?: "dark-bg" | "adaptive";
  compact?: boolean;
  className?: string;
}

/**
 * Canonical BOOM TEAM Brand Lockup used across Sidebar Top-Left, Mobile Top-Left,
 * Landing Header/Footer, Auth Cards, and System Modals.
 */
export function BrandLogo({
  iconSize = 36,
  showWordmark = true,
  showSubtitle = false,
  subtitle = "by BOOM TECH",
  tone = "dark-bg",
  compact = false,
  className = "",
}: BrandLogoProps) {
  const primaryTextCls =
    tone === "dark-bg" ? "text-white" : "text-[#09090B] dark:text-zinc-100";
  const subTextCls =
    tone === "dark-bg" ? "text-zinc-400" : "text-zinc-500 dark:text-zinc-400";

  return (
    <span className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
      <BoomTeamMark
        size={iconSize}
        className="rounded-[9px] shadow-sm ring-1 ring-white/10"
      />
      {showWordmark && (
        <span className="min-w-0 flex flex-col leading-none">
          <span
            className={`font-brand font-bold ${
              compact ? "text-[14px]" : "text-[15px] sm:text-[16px]"
            } tracking-[0.04em] uppercase truncate ${primaryTextCls}`}
          >
            BOOM <span className="text-[#FF6600]">TEAM</span>
          </span>
          {showSubtitle && (
            <span
              className={`font-brand text-[10px] font-medium tracking-[0.08em] uppercase mt-1 truncate ${subTextCls}`}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
