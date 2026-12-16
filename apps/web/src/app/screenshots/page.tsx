"use client";

import React, { useEffect, useState } from "react";
import { Camera, ShieldCheck } from "lucide-react";
import { ScreenshotMeta } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { SectionTabs } from "@/components/SectionTabs";
import { ScreenshotLightbox } from "@/components/ScreenshotLightbox";
import { db, isInDateRange } from "@/lib/db";
import { listOpfsCaptureCount } from "@/lib/opfs";
import { useI18n } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspaceContext";

export default function ScreenshotsPage() {
  const { tx } = useI18n();
  const { scopedMembers, livePeers, dateFrom, dateTo, selectedEmployeeId, vaultVersion } = useWorkspace();
  const [shots, setShots] = useState<ScreenshotMeta[]>([]);
  const [opfsCount, setOpfsCount] = useState(0);
  const [activeShot, setActiveShot] = useState<ScreenshotMeta | null>(null);

  useEffect(() => {
    void (async () => {
      const [allShots, cnt] = await Promise.all([
        db.screenshots.toArray(),
        listOpfsCaptureCount(),
      ]);
      setShots(allShots.sort((a, b) => b.capturedAt - a.capturedAt));
      setOpfsCount(cnt);
    })();
  }, [vaultVersion]);

  const visibleIds = new Set(
    (selectedEmployeeId === "ALL"
      ? scopedMembers
      : scopedMembers.filter((m) => m.id === selectedEmployeeId)
    ).map((m) => m.id)
  );
  const memberNames = new Map(scopedMembers.map((m) => [m.id, m.displayName]));
  const peerByEmp = new Map(livePeers.map((p) => [p.employeeId, p.peerId]));

  const filtered = shots.filter(
    (s) => visibleIds.has(s.employeeId) && isInDateRange(s.capturedAt, dateFrom, dateTo)
  );
  const byHour = new Map<string, ScreenshotMeta[]>();
  for (const s of filtered) {
    const dt = new Date(s.capturedAt * 1000);
    const hrKey = `${String(dt.getHours()).padStart(2, "0")}:00`;
    const arr = byHour.get(hrKey) ?? [];
    arr.push(s);
    byHour.set(hrKey, arr);
  }

  return (
    <AppShell>
      <AnalyticsGate>
      <div className="space-y-5">
        <SectionTabs group="activity" />
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {tx("Visual Proof Gallery", "屏幕截图凭据库", "螢幕截圖憑證庫")}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
              {tx(
                "Automatic privacy-blurred desktop screenshots synced directly from employee computers.",
                "自动同步来自员工电脑的隐私模糊工作截图。",
                "自動同步來自員工電腦的隱私模糊工作截圖。"
              )}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E2E8F0] text-xs font-medium text-slate-600">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            {tx("Cached Captures:", "本地缓存截图：", "本地快取截圖：")} <strong className="tabular-nums">{opfsCount}</strong>
          </span>
        </div>

        {Array.from(byHour.entries()).map(([hour, group]) => (
          <div key={hour} className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 font-mono">
              {hour} Bucket ({group.length})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {group.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveShot(s)}
                  data-testid="screenshot-card"
                  className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden text-left hover:border-[#FF6600] transition-colors group"
                >
                  <div className="aspect-video bg-slate-900 overflow-hidden relative">
                    {s.thumbBase64 ? (
                      <img
                        src={`data:image/webp;base64,${s.thumbBase64}`}
                        alt={s.activeApp || "Capture"}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                      />
                    ) : (
                      <div className="w-full h-full grid place-items-center text-slate-500">
                        <Camera className="w-6 h-6" />
                      </div>
                    )}
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-slate-950/75 text-[10px] font-mono text-white tabular-nums">
                      {new Date(s.capturedAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <div className="p-3">
                    <div className="font-semibold text-xs text-slate-900 truncate">
                      {memberNames.get(s.employeeId) || s.employeeId}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                      {s.activeApp || "Desktop"} {s.activeDomain ? `· ${s.activeDomain}` : ""}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-10 text-center text-xs text-slate-500">
            {tx(
              "No screenshots synced yet for this period. Pair an employee computer or view the Sample Demo.",
              "该时间段暂无同步截图。请先绑定员工电脑或查看演示示例。",
              "該時間段暫無同步截圖。請先綁定員工電腦或檢視範例展示。"
            )}
          </div>
        )}

        <ScreenshotLightbox
          screenshot={activeShot}
          peerId={activeShot ? peerByEmp.get(activeShot.employeeId) : undefined}
          onClose={() => setActiveShot(null)}
        />
      </div>
      </AnalyticsGate>
    </AppShell>
  );
}
