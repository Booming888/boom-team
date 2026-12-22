"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, ShieldAlert, X } from "lucide-react";
import { ScreenshotMeta } from "@pulselite/protocol";
import { formatHm, formatLocalDateIso } from "@/lib/db";
import { getDemoFullScreenshot } from "@/lib/demoSandbox";
import { readFullScreenshotFromOpfs } from "@/lib/opfs";
import { useI18n } from "@/lib/i18n";
import { webrtcSync } from "@/lib/webrtcSync";

interface Props {
  screenshot: ScreenshotMeta | null;
  screenshots?: ScreenshotMeta[];
  peerId?: string;
  timeZone?: string | null;
  employeeName?: string;
  onSelectScreenshot?: (next: ScreenshotMeta) => void;
  onClose: () => void;
}

export function ScreenshotLightbox({
  screenshot,
  screenshots,
  peerId,
  timeZone,
  employeeName,
  onSelectScreenshot,
  onClose,
}: Props) {
  const { tx } = useI18n();
  const [fullSrc, setFullSrc] = useState<string | null>(null);
  const [isHd, setIsHd] = useState(false);
  const [loading, setLoading] = useState(false);

  const currentIdx = useMemo(() => {
    if (!screenshot || !screenshots || screenshots.length === 0) return -1;
    return screenshots.findIndex((s) => s.id === screenshot.id);
  }, [screenshot, screenshots]);

  const hasPrev = Boolean(screenshots && onSelectScreenshot && currentIdx > 0);
  const hasNext = Boolean(
    screenshots && onSelectScreenshot && currentIdx >= 0 && currentIdx < screenshots.length - 1
  );

  useEffect(() => {
    if (!screenshot) {
      setFullSrc(null);
      setIsHd(false);
      return;
    }
    let cancelled = false;
    // Show cloud-saved WebP thumbnail immediately (0 ms delay on mobile/laptop!), then upgrade to Full-HD 1280p if cached or PC is online
    const thumbDataUrl = screenshot.thumbBase64
      ? `data:image/webp;base64,${screenshot.thumbBase64}`
      : null;
    setFullSrc(thumbDataUrl);
    setIsHd(false);
    setLoading(!thumbDataUrl);

    void (async () => {
      const demoImg = getDemoFullScreenshot(screenshot.id);
      if (demoImg && !cancelled) {
        setFullSrc(demoImg);
        setIsHd(true);
        setLoading(false);
        return;
      }
      const cached = await readFullScreenshotFromOpfs(screenshot.id);
      if (cached && !cancelled) {
        setFullSrc(cached);
        setIsHd(true);
        setLoading(false);
        return;
      }
      const targetPeer = peerId || `edge_${screenshot.employeeId}`;
      const remote = await webrtcSync.requestFullScreenshot(targetPeer, screenshot.id);
      if (remote && !cancelled) {
        setFullSrc(remote);
        setIsHd(true);
        setLoading(false);
        return;
      }
      if (!cancelled) {
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [screenshot, peerId]);

  useEffect(() => {
    if (!screenshot) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && hasPrev && screenshots && onSelectScreenshot) {
        e.preventDefault();
        const prev = screenshots[currentIdx - 1];
        if (prev) onSelectScreenshot(prev);
      } else if (e.key === "ArrowRight" && hasNext && screenshots && onSelectScreenshot) {
        e.preventDefault();
        const next = screenshots[currentIdx + 1];
        if (next) onSelectScreenshot(next);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screenshot, onClose, hasPrev, hasNext, screenshots, currentIdx, onSelectScreenshot]);

  if (!screenshot) return null;

  const formattedTime = `${formatLocalDateIso(screenshot.capturedAt, timeZone)} ${formatHm(
    screenshot.capturedAt,
    timeZone
  )}:${String(Math.floor(screenshot.capturedAt % 60)).padStart(2, "0")}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={screenshot.activeApp || "Screenshot preview"}
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 anim-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-elevated text-label rounded-t-sheet sm:rounded-sheet border border-separator max-w-4xl w-full max-h-modal-safe overflow-y-auto overscroll-contain pb-safe sm:pb-0 shadow-elev-3 anim-sheet-up sm:anim-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3 border-b border-[#E2E8F0] dark:border-[#2A2A2A] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-semibold text-sm text-slate-900 dark:text-white truncate flex items-center gap-2">
              {employeeName ? <span className="text-[#FF4D00] font-bold">{employeeName}</span> : null}
              {employeeName ? <span className="text-zinc-400">·</span> : null}
              <span className="truncate">
                {screenshot.activeApp || "Desktop"}{" "}
                {screenshot.activeDomain ? `· ${screenshot.activeDomain}` : ""}
              </span>
            </div>
            <div className="text-xs text-slate-600 dark:text-zinc-400 tabular-nums truncate flex items-center gap-2 flex-wrap mt-0.5">
              <span>
                {tx("Captured", "截图时间", "截圖時間")} {formattedTime}
              </span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                {isHd
                  ? tx("HD 1280p Saved", "高清 1280p 原图", "高畫質 1280p 原圖")
                  : tx("Cloud Saved WebP", "云端已存凭证", "雲端已存憑證")}
              </span>
              {screenshot.isBlurred
                ? tx(" · Privacy Blur Enabled", " · 已启用隐私模糊", " · 已啟用隱私模糊")
                : ""}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {screenshots && screenshots.length > 1 && onSelectScreenshot && currentIdx >= 0 && (
              <div className="inline-flex items-center rounded-xl bg-zinc-100 dark:bg-[#242424] border border-zinc-200 dark:border-[#333333] p-0.5">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={() => {
                    const prev = screenshots[currentIdx - 1];
                    if (prev) onSelectScreenshot(prev);
                  }}
                  aria-label={tx("Previous screenshot", "上一张截图", "上一張截圖")}
                  className="w-9 h-9 rounded-lg grid place-items-center text-zinc-700 dark:text-zinc-200 disabled:opacity-35 hover:bg-white dark:hover:bg-[#303030]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-1.5 font-mono text-[10px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {currentIdx + 1}/{screenshots.length}
                </span>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={() => {
                    const next = screenshots[currentIdx + 1];
                    if (next) onSelectScreenshot(next);
                  }}
                  aria-label={tx("Next screenshot", "下一张截图", "下一張截圖")}
                  className="w-9 h-9 rounded-lg grid place-items-center text-zinc-700 dark:text-zinc-200 disabled:opacity-35 hover:bg-white dark:hover:bg-[#303030]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
            {fullSrc && (
              <a
                href={fullSrc}
                download={`boomteam_${screenshot.employeeId}_${screenshot.capturedAt}.webp`}
                aria-label={tx("Download screenshot", "下载截图", "下載截圖")}
                className="w-10 h-10 rounded-xl grid place-items-center border border-zinc-200 dark:border-[#333333] hover:border-[#FF4D00] text-zinc-700 dark:text-zinc-200 shrink-0"
              >
                <Download className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close screenshot preview"
              className="w-10 h-10 rounded-xl grid place-items-center hover:bg-zinc-100 dark:hover:bg-[#282828] text-slate-600 dark:text-zinc-300 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-3 sm:p-4 bg-slate-950 flex items-center justify-center min-h-[280px] sm:min-h-[360px] relative">
          {loading && !fullSrc ? (
            <div className="text-xs text-slate-300">
              {tx("Loading saved screenshot...", "正在加载已保存截图...", "正在載入已儲存截圖...")}
            </div>
          ) : fullSrc ? (
            <img
              src={fullSrc}
              alt={screenshot.activeApp || "Screenshot"}
              className="max-h-[72vh] w-auto rounded-lg object-contain"
            />
          ) : (
            <div className="text-xs text-amber-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />{" "}
              {tx(
                "Image preview unavailable while device is offline.",
                "员工电脑离线时暂无法拉取原图。",
                "員工電腦離線時暫無法拉取原圖。"
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
