"use client";

import React from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";

interface Props {
  label: string;
  direction?: "down" | "right" | "left" | "up";
  className?: string;
}

export function GuidedArrow({ label, direction = "down", className = "" }: Props) {
  const Icon =
    direction === "right"
      ? ArrowRight
      : direction === "left"
        ? ArrowLeft
        : direction === "up"
          ? ArrowUp
          : ArrowDown;

  return (
    <div
      data-testid="guided-arrow"
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#FF6600] text-white text-xs font-extrabold shadow-lg shadow-orange-500/30 animate-bounce ${className}`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      <span>{label}</span>
    </div>
  );
}
