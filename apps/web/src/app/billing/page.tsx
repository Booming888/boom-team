"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Timer,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { GuidedArrow } from "@/components/GuidedArrow";
import { db } from "@/lib/db";
import { pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { getTrialStatus, GUMROAD_CHECKOUT_URL } from "@/lib/subscription";
import { useI18n } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspaceContext";

type BillingCycle = "monthly" | "annual";
type TierId = "analytics" | "insights" | "enterprise";

export default function BillingPage() {
  const { tx } = useI18n();
  const { session, members, simulatorActive, refreshVault } = useWorkspace();
  const [licenseKey, setLicenseKey] = useState("");
  const [activating, setActivating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const trackedEmployees = members.filter((m) => m.role !== "owner" || Boolean(m.deviceId)).length;
  const [seatCount, setSeatCount] = useState<number>(Math.max(5, trackedEmployees || 5));
  const [cycle, setCycle] = useState<BillingCycle>("monthly");
  const [selectedTier, setSelectedTier] = useState<TierId>("analytics");

  useEffect(() => {
    if (trackedEmployees > 0) {
      setSeatCount((prev) => Math.max(prev, trackedEmployees));
    }
  }, [trackedEmployees]);

  const status = getTrialStatus(session, simulatorActive);
  const pairedCount = members.filter((m) => Boolean(m.deviceId)).length;

  const analyticsUnit = cycle === "annual" ? 8 : 10;
  const insightsUnit = cycle === "annual" ? 19 : 24;
  const activeUnit =
    selectedTier === "insights" ? insightsUnit : selectedTier === "analytics" ? analyticsUnit : 32;
  const estimatedMonthly = seatCount * activeUnit;

  function buildGumroadCheckoutUrl(qty: number): string {
    const sep = GUMROAD_CHECKOUT_URL.includes("?") ? "&" : "?";
    return `${GUMROAD_CHECKOUT_URL}${sep}wanted=true&quantity=${Math.max(1, qty)}`;
  }

  async function handleActivate(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !licenseKey.trim()) return;
    setActivating(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch(
        `${session.signalingUrl.replace(/\/$/, "")}/api/org/activate-license`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.token}`,
          },
          body: JSON.stringify({ keyId: licenseKey.trim().toUpperCase() }),
        }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        license?: {
          keyId: string;
          plan: "free" | "pro" | "enterprise";
          status: "active" | "suspended";
          maxSeats: number;
          expiresAt: number | null;
          activatedAt?: number;
        };
      };
      if (!res.ok || !json.ok || !json.license) {
        setErr(
          json.error ||
            tx(
              "Invalid or inactive license key.",
              "授权密钥无效或尚未启用。",
              "授權金鑰無效或尚未啟用。"
            )
        );
        return;
      }
      await db.sessions.update("active", { license: json.license });
      await pushCurrentVaultConfigToRemote();
      await refreshVault();
      setLicenseKey("");
      setMsg(
        tx(
          `Subscription activated! Plan: ${json.license.plan.toUpperCase()} (${json.license.maxSeats} employee seats).`,
          `订阅已激活！当前方案：${json.license.plan.toUpperCase()}（${json.license.maxSeats} 个员工席位）。`,
          `訂閱已啟用！目前方案：${json.license.plan.toUpperCase()}（${json.license.maxSeats} 個員工席位）。`
        )
      );
    } catch {
      setErr(
        tx(
          "Network error while verifying license.",
          "验证授权时发生网络错误。",
          "驗證授權時發生網路錯誤。"
        )
      );
    } finally {
      setActivating(false);
    }
  }

  async function handleRefreshLicense() {
    if (!session) return;
    setRefreshing(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch(
        `${session.signalingUrl.replace(/\/$/, "")}/api/org/refresh-license`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${session.token}` },
        }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        license?: {
          keyId: string;
          plan: "free" | "pro" | "enterprise";
          status: "active" | "suspended";
          maxSeats: number;
          expiresAt: number | null;
          activatedAt?: number;
        };
      };
      if (res.ok && json.ok && json.license) {
        await db.sessions.update("active", { license: json.license });
        await refreshVault();
        setMsg(
          tx(
            `Synced live seat count from Gumroad: ${json.license.maxSeats} seats (${json.license.status}).`,
            `已从 Gumroad 同步最新席位：${json.license.maxSeats} 个员工席位（${json.license.status}）。`,
            `已從 Gumroad 同步最新席位：${json.license.maxSeats} 個員工席位（${json.license.status}）。`
          )
        );
      }
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <AppShell>
      <AnalyticsGate requireSetup={false}>
        <div className="space-y-6" data-testid="billing-page">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-[#09090B]">
                {tx(
                  "Subscription & Plan Manager",
                  "订阅方案与按员工人数计费管理",
                  "訂閱方案與按員工人數計費管理"
                )}
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                {tx(
                  "Per-employee monthly pricing (admins & managers are free). First 3 days free; billed Day 4 via Gumroad.",
                  "按被追踪员工人数按月计费（管理员与老板席位免费）。前 3 天免费试用，第 4 天起通过 Gumroad 自动扣费。",
                  "按被追蹤員工人數按月計費（管理員與老闆席位免費）。前 3 天免費試用，第 4 天起透過 Gumroad 自動扣費。"
                )}
              </p>
            </div>
            <Link
              href="/team"
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl border border-[#E4E4E7] bg-white text-xs font-bold text-[#09090B] hover:bg-zinc-50"
            >
              {tx("Back to Team Roster", "返回员工管理", "返回員工管理")}
            </Link>
          </div>

          {/* Current Plan Status Banner */}
          <div
            className={`rounded-2xl border p-5 sm:p-6 ${
              status.trialExpired
                ? "bg-rose-50 border-rose-200"
                : status.isPaid
                  ? "bg-emerald-50 border-emerald-200"
                  : "bg-[#FFF3EB] border-[#FFD5B8]"
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#09090B]">
                  {status.isPaid ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Timer className="w-4 h-4 text-[#FF6600]" />
                  )}
                  {status.isPaid
                    ? tx("ACTIVE PAID SUBSCRIPTION", "已激活付费订阅", "已啟用付費訂閱")
                    : status.trialExpired
                      ? tx(
                          "3-DAY FREE TRIAL ENDED (DAY 4+)",
                          "3 天免费试用已结束（第 4 天起需订阅）",
                          "3 天免費試用已結束（第 4 天起需訂閱）"
                        )
                      : tx("3-DAY FREE TRIAL ACTIVE", "3 天免费试用进行中", "3 天免費試用進行中")}
                </div>
                <div className="text-lg sm:text-xl font-black text-[#09090B]">
                  {status.isPaid
                    ? `${status.planLabel.toUpperCase()} Plan · ${status.maxSeats} ${tx(
                        "Employee Seats",
                        "个员工席位",
                        "個員工席位"
                      )}`
                    : status.trialExpired
                      ? tx(
                          "Upgrade via Gumroad to unlock tracking",
                          "请通过 Gumroad 订阅以恢复监控",
                          "請透過 Gumroad 訂閱以恢復監控"
                        )
                      : tx(
                          `${status.daysLeft}d ${status.hoursLeft}h remaining before Day 4 billing`,
                          `距离第 4 天计费还剩 ${status.daysLeft} 天 ${status.hoursLeft} 小时`,
                          `距離第 4 天計費還剩 ${status.daysLeft} 天 ${status.hoursLeft} 小時`
                        )}
                </div>
                <div className="text-xs text-zinc-600 flex items-center gap-3 flex-wrap">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    {tx("Tracked Seats Used:", "已用员工席位：", "已用員工席位：")}{" "}
                    <strong>{pairedCount}</strong> / {status.maxSeats}
                  </span>
                  {session?.license?.keyId && (
                    <>
                      <span className="font-mono bg-white px-2 py-0.5 rounded border border-zinc-200">
                        {session.license.keyId}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleRefreshLicense()}
                        disabled={refreshing}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#09090B] hover:text-[#FF6600] underline"
                      >
                        <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
                        {tx("Sync Seats from Gumroad", "同步最新席位数", "同步最新席位數")}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {!status.isPaid && (
                <div className="flex flex-col items-start lg:items-end gap-2">
                  <GuidedArrow
                    direction="down"
                    label={tx(
                      `Checkout ${seatCount} Seats on Gumroad`,
                      `点击订阅 ${seatCount} 个员工席位`,
                      `點擊訂閱 ${seatCount} 個員工席位`
                    )}
                  />
                  <a
                    href={buildGumroadCheckoutUrl(seatCount)}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="gumroad-subscribe-btn"
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#09090B] text-white text-sm font-bold hover:bg-zinc-800 w-full sm:w-auto"
                  >
                    <CreditCard className="w-4 h-4 text-[#FF6600]" />
                    {tx(
                      `Subscribe ${seatCount} Seats ($${estimatedMonthly}/mo)`,
                      `订阅 ${seatCount} 人套餐（$${estimatedMonthly}/月）`,
                      `訂閱 ${seatCount} 人方案（$${estimatedMonthly}/月）`
                    )}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Per-Employee Interactive Cost Calculator */}
          <div
            className="bg-white border border-[#E4E4E7] rounded-2xl p-5 sm:p-6 space-y-5"
            data-testid="seat-calculator"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-[#09090B]">
                  {tx(
                    "Per-Employee Monthly Calculator",
                    "按员工人数实时计算月费",
                    "按員工人數即時計算月費"
                  )}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {tx(
                    "Select how many employee computers you want to monitor. Admins & CEOs are always free.",
                    "选择需要追踪电脑活动的员工数量。老板与管理员账号永远免费。",
                    "選擇需要追蹤電腦活動的員工數量。老闆與管理員帳號永遠免費。"
                  )}
                </p>
              </div>

              <div className="inline-flex items-center rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] p-1 text-xs font-bold self-start">
                <button
                  type="button"
                  onClick={() => setCycle("monthly")}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg ${
                    cycle === "monthly" ? "bg-[#09090B] text-white" : "text-zinc-600"
                  }`}
                >
                  {tx("Monthly", "按月付费", "按月付費")}
                </button>
                <button
                  type="button"
                  onClick={() => setCycle("annual")}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg ${
                    cycle === "annual" ? "bg-[#FF6600] text-white" : "text-zinc-600"
                  }`}
                >
                  {tx("Annual (-20%)", "按年付（省 20%）", "按年付（省 20%）")}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center bg-[#FAFAFA] border border-[#E4E4E7] rounded-xl p-4">
              <div className="md:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-zinc-700">
                    {tx("Number of Tracked Employees", "需要监控的员工人数", "需要監控的員工人數")}
                  </span>
                  <span className="font-mono text-[#FF6600] text-sm">
                    {seatCount} {tx("seats", "人", "人")}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={Math.min(100, seatCount)}
                  onChange={(e) => setSeatCount(Number(e.target.value))}
                  className="w-full accent-[#FF6600] cursor-pointer"
                />
                <div className="flex items-center gap-2 pt-1">
                  <label className="text-xs text-zinc-500">
                    {tx("Exact seats:", "精确人数：", "精確人數：")}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    data-testid="seat-count-input"
                    value={seatCount}
                    onChange={(e) => setSeatCount(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 min-h-[40px] px-3 py-1 border border-[#E4E4E7] rounded-lg bg-white font-mono text-base sm:text-sm font-bold"
                  />
                </div>
              </div>

              <div className="md:col-span-5 flex flex-col sm:flex-row md:flex-col items-start sm:items-center md:items-end justify-between gap-2 border-t md:border-t-0 md:border-l border-[#E4E4E7] pt-3 md:pt-0 md:pl-5">
                <div className="md:text-right">
                  <div className="text-[11px] font-bold uppercase text-zinc-500">
                    {tx("Estimated Recurring Total", "预计月度费用", "預計月度費用")}
                  </div>
                  <div className="text-2xl sm:text-3xl font-black font-mono text-[#09090B]">
                    ${estimatedMonthly}
                    <span className="text-xs font-sans font-semibold text-zinc-500">/mo</span>
                  </div>
                  <div className="text-[11px] text-emerald-700 font-semibold">
                    {tx(
                      "$0 due today · 3-Day Free Trial",
                      "今日 $0 · 含 3 天免费试用",
                      "今日 $0 · 含 3 天免費試用"
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* 3 Insightful-style Plan Tiers */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div
                onClick={() => setSelectedTier("analytics")}
                className={`cursor-pointer rounded-2xl p-5 space-y-3 border-2 transition-all ${
                  selectedTier === "analytics"
                    ? "border-[#FF6600] bg-[#FFF3EB]/40"
                    : "border-[#E4E4E7] bg-white"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-zinc-500">
                    {tx("Starter", "基础版", "基礎版")}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 text-[10px] font-bold">
                    {tx("3-Day Trial", "3天试用", "3天試用")}
                  </span>
                </div>
                <div className="text-xl font-black text-[#09090B]">Analytics</div>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-black font-mono text-[#09090B]">
                    ${analyticsUnit}
                  </span>
                  <span className="text-xs text-zinc-500">
                    / {tx("employee / mo", "员工 / 月", "員工 / 月")}
                  </span>
                </div>
                <ul className="space-y-2 text-xs text-zinc-600 pt-2">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    {tx("Real-time employee status & timelines", "实时员工状态与 24 小时轨迹", "即時員工狀態與 24 小時軌跡")}
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    {tx("Exact Excel files, URLs & clear screenshots", "精准 Excel 文件名、网址与清晰截图", "精準 Excel 檔名、網址與清晰截圖")}
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    {tx("Auto-timesheets, mouse idle & CSV export", "自动考勤、键鼠活跃度与 CSV 导出", "自動考勤、鍵鼠活躍度與 CSV 匯出")}
                  </li>
                </ul>
                <a
                  href={buildGumroadCheckoutUrl(seatCount)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center justify-center gap-1.5 min-h-[44px] w-full rounded-xl bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800"
                >
                  {tx(`Start ${seatCount}-Seat Trial`, `开启 ${seatCount} 人试用`, `開啟 ${seatCount} 人試用`)}{" "}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div
                onClick={() => setSelectedTier("insights")}
                className={`cursor-pointer rounded-2xl p-5 space-y-3 border-2 transition-all bg-[#09090B] text-white ${
                  selectedTier === "insights" ? "border-[#FF6600] ring-2 ring-[#FF6600]/30" : "border-zinc-800"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FF6600] text-white text-[10px] font-extrabold uppercase">
                    <Sparkles className="w-3 h-3" /> {tx("Recommended", "推荐方案", "推薦方案")}
                  </span>
                  <span className="text-[11px] text-zinc-400 font-mono">
                    {seatCount} × ${insightsUnit} = ${seatCount * insightsUnit}/mo
                  </span>
                </div>
                <div className="text-xl font-black">Insights AI</div>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-black font-mono text-[#FF6600]">
                    ${insightsUnit}
                  </span>
                  <span className="text-xs text-zinc-400">
                    / {tx("employee / mo", "员工 / 月", "員工 / 月")}
                  </span>
                </div>
                <ul className="space-y-2 text-xs text-zinc-300 pt-2">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#FF6600] shrink-0" />
                    {tx("Everything in Analytics + AI Audit", "包含基础版全部功能 + AI 审计", "包含基礎版全部功能 + AI 審計")}
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#FF6600] shrink-0" />
                    {tx("Procrastination & distraction alerts", "摸鱼与分心自动预警提示", "摸魚與分心自動預警提示")}
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#FF6600] shrink-0" />
                    {tx("35-day rolling deep evidence history", "35 天跨月深度历史证据追踪", "35 天跨月深度歷史證據追蹤")}
                  </li>
                </ul>
                <a
                  href={buildGumroadCheckoutUrl(seatCount)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center justify-center gap-1.5 min-h-[44px] w-full rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#e55b00]"
                >
                  {tx(`Subscribe ${seatCount} Seats on Gumroad`, `前往 Gumroad 订阅 ${seatCount} 人`, `前往 Gumroad 訂閱 ${seatCount} 人`)}{" "}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div
                onClick={() => setSelectedTier("enterprise")}
                className={`cursor-pointer rounded-2xl p-5 space-y-3 border-2 transition-all ${
                  selectedTier === "enterprise"
                    ? "border-[#FF6600] bg-[#FFF3EB]/40"
                    : "border-[#E4E4E7] bg-white"
                }`}
              >
                <div className="text-xs font-bold uppercase text-zinc-500">
                  {tx("50+ Employees", "50+ 员工团队", "50+ 員工團隊")}
                </div>
                <div className="text-xl font-black text-[#09090B]">Enterprise</div>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-black font-mono text-[#09090B]">$32</span>
                  <span className="text-xs text-zinc-500">
                    / {tx("employee / mo", "员工 / 月", "員工 / 月")}
                  </span>
                </div>
                <ul className="space-y-2 text-xs text-zinc-600 pt-2">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    {tx("Multi-department manager RBAC", "多部门主管分级隔离权限", "多部門主管分級隔離權限")}
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    {tx("Unlimited custom AI categorization rules", "无限自定义 AI 效率分类规则", "無限自訂 AI 效率分類規則")}
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    {tx("Priority BOOM TECH onboarding support", "BOOM TECH 专属部署支持", "BOOM TECH 專屬部署支援")}
                  </li>
                </ul>
                <a
                  href={buildGumroadCheckoutUrl(Math.max(50, seatCount))}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center justify-center gap-1.5 min-h-[44px] w-full rounded-xl border border-[#E4E4E7] bg-white text-[#09090B] text-xs font-bold hover:border-[#09090B]"
                >
                  {tx("Select 50+ Seat Pack", "选择 50+ 企业版", "選擇 50+ 企業版")}{" "}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>

          {/* Activate Gumroad License Key Form */}
          <div className="bg-white border border-[#E4E4E7] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#FF6600]" />
              <h2 className="text-base font-bold text-[#09090B]">
                {tx(
                  "Activate Gumroad License Key",
                  "输入 Gumroad 授权密钥激活席位",
                  "輸入 Gumroad 授權金鑰啟用席位"
                )}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-zinc-500">
              {tx(
                "Paste the License Key from your Gumroad receipt. BOOM TEAM automatically reads your purchased employee seat quantity.",
                "粘贴 Gumroad 邮件收据中的 License Key，系统将自动读取您购买的员工席位数量并立即生效。",
                "貼上 Gumroad 郵件收據中的 License Key，系統將自動讀取您購買的員工席位數量並立即生效。"
              )}
            </p>

            {msg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm font-semibold text-emerald-700">
                {msg}
              </div>
            )}
            {err && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm font-semibold text-rose-700">
                {err}
              </div>
            )}

            <form onSubmit={(e) => void handleActivate(e)} className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                required
                data-testid="gumroad-license-input"
                value={licenseKey}
                onChange={(e) => setLicenseKey(e.target.value)}
                placeholder="XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX"
                className="flex-1 min-h-[44px] px-4 py-2.5 border border-[#E4E4E7] rounded-xl font-mono text-base sm:text-sm uppercase bg-[#FAFAFA]"
              />
              <button
                type="submit"
                disabled={activating}
                data-testid="gumroad-activate-btn"
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#FF6600] text-white text-sm font-bold hover:bg-[#e55b00] disabled:opacity-60"
              >
                {activating
                  ? tx("Verifying...", "验证中...", "驗證中...")
                  : tx("Activate Plan", "立即激活方案", "立即啟用方案")}
              </button>
            </form>
          </div>
        </div>
      </AnalyticsGate>
    </AppShell>
  );
}
