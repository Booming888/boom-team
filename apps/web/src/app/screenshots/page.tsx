"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Camera, Search, ShieldCheck } from "lucide-react";
import { ScreenshotMeta } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { SectionTabs } from "@/components/SectionTabs";
import { ScreenshotLightbox } from "@/components/ScreenshotLightbox";
import { CardGridSkeleton, EmptyStateCard } from "@/components/StatePrimitives";
import { formatHm, isInDateRange, matchAppRule } from "@/lib/db";
import { listOpfsCaptureCount } from "@/lib/opfs";
import { useI18n } from "@/lib/i18n";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { webrtcSync } from "@/lib/webrtcSync";
import { useLivePeers, useWorkspace } from "@/lib/workspaceContext";

export default function ScreenshotsPage() {
  const { tx } = useI18n();
  const { scopedMembers, dateFrom, dateTo, selectedEmployeeId, vaultVersion, workSchedule } = useWorkspace();
  const livePeers = useLivePeers();
  const { loading, screenshots, appRules } = useTelemetryData();

  const [opfsCount, setOpfsCount] = useState(0);
  const [activeShot, setActiveShot] = useState<ScreenshotMeta | null>(null);
  const [query, setQuery] = useState("");
  const [onlyAlerts, setOnlyAlerts] = useState(false);

  useEffect(() => {
    void listOpfsCaptureCount().then(setOpfsCount);
  }, [vaultVersion]);

  useEffect(() => {
    // Pull any un-relayed local captures directly from online employee workstations over WebRTC P2P
    webrtcSync.triggerP2pDeltaBurst(false);
  }, []);

  const visibleIds = useMemo(
    () =>
      new Set(
        (selectedEmployeeId === "ALL"
          ? scopedMembers
          : scopedMembers.filter((m) => m.id === selectedEmployeeId)
        ).map((m) => m.id)
      ),
    [scopedMembers, selectedEmployeeId]
  );

  const memberNames = useMemo(
    () => new Map(scopedMembers.map((m) => [m.id, m.displayName])),
    [scopedMembers]
  );
  const peerByEmp = useMemo(
    () => new Map(livePeers.map((p) => [p.employeeId, p.peerId])),
    [livePeers]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...screenshots]
      .sort((a, b) => b.capturedAt - a.capturedAt)
      .filter((s) => {
        if (!visibleIds.has(s.employeeId)) return false;
        if (!isInDateRange(s.capturedAt, dateFrom, dateTo, workSchedule.timezone)) return false;
        const rule = matchAppRule(s.activeApp, s.activeDomain, appRules);
        const isUnproductive = rule ? rule.productivityScore < 0 : false;
        if (onlyAlerts && !isUnproductive) return false;
        if (!q) return true;
        const hay = [memberNames.get(s.employeeId), s.activeApp, s.activeDomain]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
  }, [screenshots, visibleIds, dateFrom, dateTo, workSchedule.timezone, appRules, onlyAlerts, query, memberNames]);

  const byHour = useMemo(() => {
    const map = new Map<string, ScreenshotMeta[]>();
    for (const s of filtered) {
      const hm = formatHm(s.capturedAt, workSchedule.timezone);
      const hrKey = `${hm.slice(0, 2)}:00`;
      const arr = map.get(hrKey) ?? [];
      arr.push(s);
      map.set(hrKey, arr);
    }
    return map;
  }, [filtered, workSchedule.timezone]);

  return (
    <AppShell>
      <AnalyticsGate>
        <div className="space-y-5">
          <SectionTabs group="activity" />
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h1 className="text-xl font-bold text-[#09090B]">
                {tx("Visual Proof Gallery", "屏幕截图凭据库", "螢幕截圖憑證庫")}
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                {tx(
                  "Automatic 15-minute & procrastination-triggered desktop captures synced to your local vault (optional blur in Settings).",
                  "自动同步员工每 15 分钟与分心触发的清晰桌面截图（可在设置中按需开启隐私模糊）。",
                  "自動同步員工每 15 分鐘與分心觸發的清晰桌面截圖（可在設定中按需開啟隱私模糊）。"
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
              <div className="relative w-full sm:w-56 min-w-0">
                <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={tx("Filter app, domain, staff...", "筛选员工、软件或网站...", "篩選員工、軟體或網站...")}
                  className="w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-3 py-1.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs bg-white"
                />
              </div>
              <button
                type="button"
                aria-pressed={onlyAlerts}
                onClick={() => setOnlyAlerts((v) => !v)}
                className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl sm:rounded-lg border text-xs font-bold transition-colors ${
                  onlyAlerts
                    ? "bg-[#FEE2E2] text-rose-800 border-rose-300"
                    : "bg-white text-zinc-700 border-[#E5E7EB] hover:border-[#FF6600]"
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {tx("Distraction Proofs Only", "仅看分心截图", "僅看分心截圖")}
              </button>
              <span className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl sm:rounded-lg bg-white border border-[#E5E7EB] text-xs font-medium text-zinc-700">
                <ShieldCheck className="w-4 h-4 text-[#22C55E]" />
                {tx("Cached:", "本地缓存：", "本地快取：")} <strong className="tabular-nums">{opfsCount}</strong>
              </span>
            </div>
          </div>

          {loading ? (
            <CardGridSkeleton count={8} />
          ) : filtered.length === 0 ? (
            <EmptyStateCard
              icon={Camera}
              title={tx("No screenshots found for this filter", "该条件下暂无同步截图", "該條件下暫無同步截圖")}
              description={tx(
                "Captures sync automatically every 15 minutes or immediately when an unproductive site is opened.",
                "员工电脑端会每 15 分钟自动截屏，或在打开分心网站时立即抓拍并同步至此。",
                "員工電腦端會每 15 分鐘自動截圖，或在開啟分心網站時立即抓拍並同步至此。"
              )}
              actionLabel={query || onlyAlerts ? tx("Reset Filters", "重置筛选", "重設篩選") : tx("Pair Employee PCs", "去配对员工电脑", "去配對員工電腦")}
              onAction={
                query || onlyAlerts
                  ? () => {
                      setQuery("");
                      setOnlyAlerts(false);
                    }
                  : undefined
              }
              actionHref={!query && !onlyAlerts ? "/onboarding" : undefined}
            />
          ) : (
            Array.from(byHour.entries()).map(([hour, group]) => (
              <div key={hour} className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-zinc-500 font-mono tabular-nums">
                  {hour} {tx("Hour", "时段", "時段")} ({group.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {group.map((s) => {
                    const rule = matchAppRule(s.activeApp, s.activeDomain, appRules);
                    const isDistraction = rule ? rule.productivityScore < 0 : false;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setActiveShot(s)}
                        data-testid="screenshot-card"
                        className={`bg-white border rounded-xl overflow-hidden text-left transition-colors group ${
                          isDistraction
                            ? "border-rose-300 hover:border-rose-500"
                            : "border-[#E5E7EB] hover:border-[#FF6600]"
                        }`}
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
                          {isDistraction && (
                            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-[#EF4444] text-[10px] font-bold text-white uppercase">
                              {tx("Distraction", "分心抓拍", "分心抓拍")}
                            </span>
                          )}
                          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-slate-950/75 text-[10px] font-mono text-white tabular-nums">
                            {formatHm(s.capturedAt, workSchedule.timezone)}
                          </span>
                        </div>
                        <div className="p-3">
                          <div className="font-semibold text-xs text-[#09090B] truncate">
                            {memberNames.get(s.employeeId) || s.employeeId}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                            {s.activeApp || "Desktop"} {s.activeDomain ? `· ${s.activeDomain}` : ""}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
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
