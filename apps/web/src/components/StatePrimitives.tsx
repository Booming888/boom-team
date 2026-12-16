"use client";

import React from "react";
import Link from "next/link";

export function KpiSkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 animate-pulse"
      aria-busy="true"
      aria-label="Loading metrics"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white border border-[#E5E7EB] rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="h-3 w-24 bg-zinc-200 rounded" />
            <div className="h-4 w-4 bg-zinc-200 rounded" />
          </div>
          <div className="h-7 w-20 bg-zinc-200 rounded" />
          <div className="h-3 w-28 bg-zinc-100 rounded" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div
      className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden animate-pulse"
      aria-busy="true"
      aria-label="Loading table"
    >
      <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between">
        <div className="h-4 w-40 bg-zinc-200 rounded" />
        <div className="h-7 w-44 bg-zinc-100 rounded-lg" />
      </div>
      <div className="divide-y divide-[#E5E7EB]">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="px-5 py-4 flex items-center justify-between gap-4">
            {Array.from({ length: cols }).map((__, c) => (
              <div
                key={c}
                className={`h-3.5 rounded ${c === 0 ? "w-32 bg-zinc-200" : "w-20 bg-zinc-100"}`}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse"
      aria-busy="true"
      aria-label="Loading items"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
          <div className="aspect-video bg-zinc-200" />
          <div className="p-3.5 space-y-2">
            <div className="h-3.5 w-28 bg-zinc-200 rounded" />
            <div className="h-3 w-36 bg-zinc-100 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

interface EmptyStateProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
}

export function EmptyStateCard({
  icon: Icon,
  title,
  description,
  actionLabel,
  actionHref,
  onAction,
}: EmptyStateProps) {
  return (
    <div className="bg-white border border-[#E5E7EB] rounded-xl p-8 sm:p-10 text-center space-y-3">
      <div className="w-11 h-11 rounded-xl bg-[#FFF3EB] text-[#FF6600] grid place-items-center mx-auto">
        <Icon className="w-5 h-5" />
      </div>
      <div className="space-y-1 max-w-md mx-auto">
        <h3 className="text-sm font-bold text-[#09090B]">{title}</h3>
        <p className="text-xs text-zinc-500 leading-relaxed">{description}</p>
      </div>
      {actionLabel && actionHref && (
        <div className="pt-1">
          <Link
            href={actionHref}
            className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            {actionLabel}
          </Link>
        </div>
      )}
      {actionLabel && onAction && !actionHref && (
        <div className="pt-1">
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}
