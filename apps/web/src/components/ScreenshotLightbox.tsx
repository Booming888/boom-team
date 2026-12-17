"use client";

import React, { useEffect, useState } from "react";
import { X, ShieldAlert } from "lucide-react";
import { ScreenshotMeta } from "@pulselite/protocol";
import { getDemoFullScreenshot } from "@/lib/demoSandbox";
import { readFullScreenshotFromOpfs } from "@/lib/opfs";
import { useI18n } from "@/lib/i18n";
import { webrtcSync } from "@/lib/webrtcSync";

interface Props {
  screenshot: ScreenshotMeta | null;
  peerId?: string;
  onClose: () => void;
}

export function ScreenshotLightbox({ screenshot, peerId, onClose }: Props) {
  const { tx } = useI18n();
  const [fullSrc, setFullSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!screenshot) {
      setFullSrc(null);
      return;
    }
    let cancelled = false;
    setLoading(true);

    void (async () => {
      const demoImg = getDemoFullScreenshot(screenshot.id);
      if (demoImg && !cancelled) {
        setFullSrc(demoImg);
        setLoading(false);
        return;
      }
      const cached = await readFullScreenshotFromOpfs(screenshot.id);
      if (cached && !cancelled) {
        setFullSrc(cached);
        setLoading(false);
        return;
      }
      if (peerId) {
        const remote = await webrtcSync.requestFullScreenshot(peerId, screenshot.id);
        if (remote && !cancelled) {
          setFullSrc(remote);
          setLoading(false);
          return;
        }
      }
      if (!cancelled) {
        setFullSrc(
          screenshot.thumbBase64
            ? `data:image/webp;base64,${screenshot.thumbBase64}`
            : null
        );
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
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screenshot, onClose]);

  if (!screenshot) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={screenshot.activeApp || "Screenshot preview"}
      className="fixed inset-0 z-50 bg-slate-900/80 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl border border-[#E2E8F0] max-w-4xl w-full max-h-modal-safe overflow-y-auto overscroll-contain pb-safe sm:pb-0 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-3 border-b border-[#E2E8F0] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-semibold text-sm text-slate-900 truncate">
              {screenshot.activeApp || "Desktop"}{" "}
              {screenshot.activeDomain ? `· ${screenshot.activeDomain}` : ""}
            </div>
            <div className="text-xs text-slate-600 tabular-nums truncate">
              {tx("Captured", "截图时间", "截圖時間")} {new Date(screenshot.capturedAt * 1000).toLocaleString()}
              {screenshot.isBlurred ? tx(" · Privacy Blur Enabled", " · 已启用隐私模糊", " · 已啟用隱私模糊") : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close screenshot preview"
            className="w-11 h-11 -mr-1 rounded-xl grid place-items-center hover:bg-[#F1F5F9] text-slate-600 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 bg-slate-950 flex items-center justify-center min-h-[320px]">
          {loading ? (
            <div className="text-xs text-slate-300">{tx("Loading full screenshot...", "正在加载高清截图...", "正在載入高畫質截圖...")}</div>
          ) : fullSrc ? (
            <img
              src={fullSrc}
              alt={screenshot.activeApp || "Screenshot"}
              className="max-h-[70vh] w-auto rounded-lg object-contain"
            />
          ) : (
            <div className="text-xs text-amber-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" /> {tx("Full image unavailable while device is offline.", "员工电脑离线时暂无法拉取原图。", "員工電腦離線時暫無法拉取原圖。")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
