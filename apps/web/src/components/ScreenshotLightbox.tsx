"use client";

import React, { useEffect, useState } from "react";
import { X, ShieldAlert } from "lucide-react";
import { ScreenshotMeta } from "@pulselite/protocol";
import { readFullScreenshotFromOpfs } from "@/lib/opfs";
import { webrtcSync } from "@/lib/webrtcSync";

interface Props {
  screenshot: ScreenshotMeta | null;
  peerId?: string;
  onClose: () => void;
}

export function ScreenshotLightbox({ screenshot, peerId, onClose }: Props) {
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

  if (!screenshot) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl border border-[#E2E8F0] max-w-4xl w-full overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
          <div>
            <div className="font-semibold text-sm text-slate-900">
              {screenshot.activeApp || "Desktop"}{" "}
              {screenshot.activeDomain ? `· ${screenshot.activeDomain}` : ""}
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              Captured {new Date(screenshot.capturedAt * 1000).toLocaleString()}
              {screenshot.isBlurred ? " · Privacy Blur Enabled" : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#F1F5F9] text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 bg-slate-950 flex items-center justify-center min-h-[320px]">
          {loading ? (
            <div className="text-xs text-slate-300">Fetching 1280px WebP via OPFS / WebRTC...</div>
          ) : fullSrc ? (
            <img
              src={fullSrc}
              alt={screenshot.activeApp || "Screenshot"}
              className="max-h-[70vh] w-auto rounded-lg object-contain"
            />
          ) : (
            <div className="text-xs text-amber-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" /> Full image unavailable while agent is offline.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
