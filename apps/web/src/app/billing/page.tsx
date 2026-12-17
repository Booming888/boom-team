"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2,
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
import { useToast } from "@/components/ToastProvider";
import { buildGumroadCheckoutUrl, calculateSubscriptionPricing, db, safePct } from "@/lib/db";
import { pushCurrentVaultConfigToRemote, resolveApiBaseUrl } from "@/lib/orgApi";
import { getTrialStatus, GUMROAD_CHECKOUT_URL } from "@/lib/subscription";
import { useI18n } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspaceContext";

type BillingCycle = "monthly" | "annual";

export default function BillingPage() {
  const { tx } = useI18n();
  const { pushToast } = useToast();
  const { session, members, simulatorActive, refreshVault } = useWorkspace();
  const [licenseKey, setLicenseKey] = useState("");
  const [activating, setActivating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const trackedEmployees = members.filter((m) => m.role !== "owner" || Boolean(m.deviceId)).length;
  const [seatCount, setSeatCount] = useState<number>(
    Math.max(5, session?.expectedSeats ?? 0, trackedEmployees || 5)
  );
  const [cycle, setCycle] = useState<BillingCycle>("monthly");

  useEffect(() => {
    const baseline = Math.max(session?.expectedSeats ?? 0, trackedEmployees);
    if (baseline > 0) {
      setSeatCount((prev) => Math.max(prev, baseline));
    }
  }, [trackedEmployees, session?.expectedSeats]);

  const status = getTrialStatus(session, simulatorActive);
  const pairedCount = members.filter((m) => Boolean(m.deviceId)).length;
  const seatUtilPct = safePct(pairedCount, status.maxSeats);

  const pricing = calculateSubscriptionPricing(seatCount, cycle);
  const unitPrice = pricing.unitPriceMonthly;
  const estimatedMonthly = pricing.monthlyTotal;

  function makeCheckoutHref(qty: number): string {
    return buildGumroadCheckoutUrl({
      productUrl: GUMROAD_CHECKOUT_URL,
      quantity: qty,
      email: session?.currentUser?.email,
      workspaceId: session?.orgId,
    });
  }

  async function handleActivate(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !licenseKey.trim()) return;
    if (simulatorActive) {
      const warn = tx("Exit Demo Mode to activate a license key on your live workspace.", "请先退出演示模式，再为真实公司账号激活订阅密钥。", "請先退出展示模式，再為真實公司帳號啟用訂閱金鑰。");
      setErr(warn);
      pushToast(warn, "warning");
      return;
    }
    setActivating(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch(
        `${resolveApiBaseUrl(session.signalingUrl)}/api/org/activate-license`,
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
        const errMsg =
          json.error ||
          tx("Invalid or inactive license key.", "授权密钥无效或尚未启用。", "授權金鑰無效或尚未啟用。");
        setErr(errMsg);
        pushToast(errMsg, "error");
        return;
      }
      await db.sessions.update("active", { license: json.license });
      await pushCurrentVaultConfigToRemote();
      await refreshVault();
      setLicenseKey("");
      const okMsg = tx(
        `Subscription activated! (${json.license.maxSeats} employee seats).`,
        `订阅已激活！（共 ${json.license.maxSeats} 个员工席位）。`,
        `訂閱已啟用！（共 ${json.license.maxSeats} 個員工席位）。`
      );
      setMsg(okMsg);
      pushToast(okMsg, "success");
    } catch {
      const errMsg = tx(
        "Network error while verifying license.",
        "验证授权时发生网络错误。",
        "驗證授權時發生網路錯誤。"
      );
      setErr(errMsg);
      pushToast(errMsg, "error");
    } finally {
      setActivating(false);
    }
  }

  async function handleRefreshLicense() {
    if (!session || simulatorActive) return;
    setRefreshing(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch(
        `${resolveApiBaseUrl(session.signalingUrl)}/api/org/refresh-license`,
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
        const okMsg = tx(
          `Synced live seat count from Gumroad: ${json.license.maxSeats} seats (${json.license.status}).`,
          `已从 Gumroad 同步最新席位：${json.license.maxSeats} 个员工席位（${json.license.status}）。`,
          `已從 Gumroad 同步最新席位：${json.license.maxSeats} 個員工席位（${json.license.status}）。`
        );
        setMsg(okMsg);
        pushToast(okMsg, "success");
      }
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <AppShell>
      <AnalyticsGate requireSetup={false}>
        <div className="space-y-6 max-w-4xl mx-auto" data-testid="billing-page">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-[#09090B]">
                {tx(
                  "Subscription & Plan Manager",
                  "订阅方案与 7 天免费试用管理",
                  "訂閱方案與 7 天免費試用管理"
                )}
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                {tx(
                  "Simple per-employee pricing ($10/employee/mo, or $8/mo annual). First 7 days free; billed Day 8 via Gumroad.",
                  "简单透明的单一定价（月付 $10 / 年付 $8 每员工每月，老板与管理员永久免费）。前 7 天免费试用，第 8 天起通过 Gumroad 自动计费。",
                  "簡單透明的單一定價（月付 $10 / 年付 $8 每員工每月，老闆與管理員永久免費）。前 7 天免費試用，第 8 天起透過 Gumroad 自動計費。"
                )}
              </p>
            </div>
            <Link
              href="/team"
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-bold text-[#09090B] hover:border-[#FF6600]"
            >
              {tx("Back to Team Roster", "返回员工管理", "返回員工管理")}
            </Link>
          </div>

          {/* Current Plan Status Banner + Seat Utilization Meter */}
          <div
            className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${
              status.trialExpired
                ? "bg-[#FEE2E2]/60 border-rose-200"
                : status.isPaid
                  ? "bg-[#DCFCE7]/60 border-emerald-200"
                  : "bg-[#FFF3EB] border-[#FFD5B8]"
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5 flex-1">
                <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#09090B]">
                  {status.isPaid ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Timer className="w-4 h-4 text-[#FF6600]" />
                  )}
                  {status.isPaid
                    ? tx("ACTIVE SUBSCRIPTION", "已激活付费订阅", "已啟用付費訂閱")
                    : status.trialExpired
                      ? tx(
                          "7-DAY FREE TRIAL ENDED (DAY 8+)",
                          "7 天免费试用已结束（第 8 天起需订阅）",
                          "7 天免費試用已結束（第 8 天起需訂閱）"
                        )
                      : tx("7-DAY FREE TRIAL ACTIVE", "7 天免费试用进行中", "7 天免費試用進行中")}
                </div>
                <div className="text-lg sm:text-xl font-black text-[#09090B] tabular-nums">
                  {status.isPaid
                    ? `BOOM TEAM · ${status.maxSeats} ${tx("Employee Seats", "个员工席位", "個員工席位")}`
                    : status.trialExpired
                      ? tx(
                          "Subscribe via Gumroad to unlock tracking",
                          "请通过 Gumroad 订阅以恢复监控",
                          "請透過 Gumroad 訂閱以恢復監控"
                        )
                      : tx(
                          `${status.daysLeft}d ${status.hoursLeft}h remaining before Day 8 billing`,
                          `距离第 8 天计费还剩 ${status.daysLeft} 天 ${status.hoursLeft} 小时`,
                          `距離第 8 天計費還剩 ${status.daysLeft} 天 ${status.hoursLeft} 小時`
                        )}
                </div>

                {/* Seat Utilization Bar */}
                <div className="max-w-md space-y-1 pt-1">
                  <div className="flex items-center justify-between text-xs text-zinc-700 font-semibold tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      {tx("Tracked Seats Used:", "已配对员工席位：", "已配對員工席位：")}{" "}
                      <strong>{pairedCount}</strong> / {status.maxSeats}
                    </span>
                    <span className="font-mono">{seatUtilPct}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-white/80 border border-black/5 overflow-hidden">
                    <div
                      style={{ width: `${seatUtilPct}%` }}
                      className={`h-full rounded-full transition-all ${
                        seatUtilPct >= 95
                          ? "bg-[#EF4444]"
                          : seatUtilPct >= 75
                            ? "bg-[#F59E0B]"
                            : "bg-[#22C55E]"
                      }`}
                    />
                  </div>
                </div>

                {session?.license?.keyId && (
                  <div className="flex items-center gap-3 pt-1 text-xs flex-wrap">
                    <span className="font-mono bg-white px-2 py-0.5 rounded border border-[#E5E7EB]">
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
                  </div>
                )}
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
                    href={makeCheckoutHref(seatCount)}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="gumroad-subscribe-btn"
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#09090B] text-white text-sm font-bold hover:bg-zinc-800 w-full sm:w-auto tabular-nums"
                  >
                    <CreditCard className="w-4 h-4 text-[#FF6600]" />
                    {tx(
                      `Subscribe ${seatCount} Seats ($${estimatedMonthly}/mo)`,
                      `订阅 ${seatCount} 人（$${estimatedMonthly}/月）`,
                      `訂閱 ${seatCount} 人（$${estimatedMonthly}/月）`
                    )}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* All-Inclusive Per-Employee Calculator */}
          <div
            className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-5"
            data-testid="seat-calculator"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-black text-[#09090B]">
                  {tx(
                    "BOOM TEAM — All-Inclusive Per-Employee Plan",
                    "BOOM TEAM 全功能按员工人数订阅方案",
                    "BOOM TEAM 全功能按員工人數訂閱方案"
                  )}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {tx(
                    "One simple plan with every feature unlocked. Pay only for tracked employees — unlimited managers free.",
                    "单一清晰方案，包含全部效率分析、截图与 AI 审计功能，仅按被追踪员工数计费，老板与管理员免费。",
                    "單一清晰方案，包含全部效率分析、截圖與 AI 審計功能，僅按被追蹤員工數計費，老闆與管理員免費。"
                  )}
                </p>
              </div>

              <div className="inline-flex items-center gap-1 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] p-1 text-xs font-bold self-start">
                <button
                  type="button"
                  data-testid="cycle-monthly-btn"
                  onClick={() => setCycle("monthly")}
                  className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg tabular-nums ${
                    cycle === "monthly" ? "bg-[#09090B] text-white" : "text-zinc-700"
                  }`}
                >
                  {tx("Monthly ($10/seat)", "按月付 ($10/人)", "按月付 ($10/人)")}
                </button>
                <button
                  type="button"
                  data-testid="cycle-annual-btn"
                  onClick={() => setCycle("annual")}
                  className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg tabular-nums ${
                    cycle === "annual" ? "bg-[#FF6600] text-white" : "text-zinc-700"
                  }`}
                >
                  {tx("Annual ($8/seat · -20%)", "按年付 ($8/人 · 省20%)", "按年付 ($8/人 · 省20%)")}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center bg-[#F8F9FC] border border-[#E5E7EB] rounded-2xl p-5">
              <div className="md:col-span-7 space-y-3">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-zinc-700">
                    {tx("Number of Tracked Employees", "需要监控的员工人数", "需要監控的員工人數")}
                  </span>
                  <span className="font-mono text-[#FF6600] text-sm tabular-nums">
                    {pricing.seatCount} {tx("employees", "名员工", "名員工")}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  aria-label="Number of Tracked Employees Slider"
                  value={Math.min(100, seatCount)}
                  onChange={(e) => setSeatCount(Number(e.target.value))}
                  className="w-full accent-[#FF6600] cursor-pointer"
                />
                <div className="flex items-center gap-2 pt-1">
                  <label className="text-xs text-zinc-600">
                    {tx("Exact employees:", "精确人数：", "精確人數：")}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={1000}
                    aria-label="Exact Employees Count"
                    data-testid="seat-count-input"
                    value={seatCount}
                    onChange={(e) => setSeatCount(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 min-h-[44px] px-3 py-1 border border-[#E5E7EB] rounded-xl sm:rounded-lg bg-white font-mono tabular-nums text-base sm:text-sm font-bold"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 text-xs text-zinc-600">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                    {tx("Live team dashboard & 24h timelines", "实时看板与 24 小时工作轨迹", "即時看板與 24 小時工作軌跡")}
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                    {tx("Excel/file titles, URLs & clear captures", "文档文件名、网址与智能抓拍截图", "文件檔名、網址與智能抓拍截圖")}
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                    {tx("Procrastination trigger + AI classifier", "分心自动抓拍 + AI 智能分类库", "分心自動抓拍 + AI 智能分類庫")}
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
                    {tx("Free unlimited manager/CEO seats", "老板与管理员席位永久免费", "老闆與管理員席位永遠免費")}
                  </div>
                </div>
              </div>

              <div className="md:col-span-5 bg-[#09090B] text-white rounded-2xl p-5 space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  {cycle === "annual"
                    ? tx("Annual Effective Monthly Rate", "年付折合每月总价", "年付折合每月總價")
                    : tx("Monthly Subscription Total", "每月订阅总价", "每月訂閱總價")}
                </div>
                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-3xl sm:text-4xl font-black font-mono text-[#FF6600]">
                    ${estimatedMonthly}
                  </span>
                  <span className="text-xs text-zinc-400">
                    / {tx("month", "月", "月")} ({pricing.seatCount} × ${unitPrice})
                  </span>
                </div>
                {cycle === "annual" ? (
                  <div className="text-xs text-emerald-400 font-semibold tabular-nums flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    {tx(
                      `Billed $${pricing.annualBilledTotal}/yr · You save $${pricing.annualSavingsVsMonthly}/yr (20%)`,
                      `年付实付 $${pricing.annualBilledTotal}/年 · 每年立省 $${pricing.annualSavingsVsMonthly} (20%)`,
                      `年付實付 $${pricing.annualBilledTotal}/年 · 每年立省 $${pricing.annualSavingsVsMonthly} (20%)`
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-emerald-400 font-semibold">
                    {tx(
                      "$0 due today · 7-Day Free Trial via Gumroad",
                      "今日 $0 · 含 7 天 Gumroad 免费试用",
                      "今日 $0 · 含 7 天 Gumroad 免費試用"
                    )}
                  </div>
                )}
                <a
                  href={makeCheckoutHref(pricing.seatCount)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="billing-calculator-checkout-btn"
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#e55b00]"
                >
                  {tx(
                    `Start 7-Day Free Trial (${pricing.seatCount} Seats)`,
                    `开启 7 天免费试用（${pricing.seatCount} 人）`,
                    `開啟 7 天免費試用（${pricing.seatCount} 人）`
                  )}{" "}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {/* Enterprise / Multi-Office Rollout Add-on Callout */}
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#09090B] text-[#FF6600] grid place-items-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-[#09090B]">
                    {tx("50+ Employee Rollout / Enterprise MSI Deployment", "50+ 人中大型团队 / 企业 MSI 静默批量部署", "50+ 人中大型團隊 / 企業 MSI 靜默批次部署")}
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    {tx(
                      "Includes dedicated Windows GPO .msi packages, custom retention policies, and direct volume license keys (金鑰ID).",
                      "提供 Windows GPO 批量安装包 (.msi)、定制化数据保留周期与专属大客户授权金鑰ID。",
                      "提供 Windows GPO 批次安裝包 (.msi)、客製化資料保留週期與專屬大客戶授權金鑰ID。"
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSeatCount(50);
                  setCycle("annual");
                  pushToast(tx("Pre-filled 50-seat Annual volume estimate ($400/mo).", "已切换至 50 人企业年付优惠方案（$400/月）。", "已切換至 50 人企業年付優惠方案（$400/月）。"), "info");
                }}
                className="shrink-0 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-[#F8F9FC] text-xs font-bold text-[#09090B] hover:border-[#FF6600]"
              >
                {tx("Calculate 50-Seat Volume", "测算 50 人年付价格", "試算 50 人年付價格")}
              </button>
            </div>
          </div>

          {/* Activate Gumroad License Key Form */}
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#FF6600]" />
              <h2 className="text-base font-bold text-[#09090B]">
                {tx(
                  "Activate Gumroad License Key (金鑰ID)",
                  "输入 Gumroad 授权密钥 (金鑰ID) 激活席位",
                  "輸入 Gumroad 授權金鑰 (金鑰ID) 啟用席位"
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
              <div className="p-3 rounded-xl bg-[#DCFCE7] border border-emerald-200 text-xs sm:text-sm font-semibold text-emerald-800">
                {msg}
              </div>
            )}
            {err && (
              <div className="p-3 rounded-xl bg-[#FEE2E2] border border-rose-200 text-xs sm:text-sm font-semibold text-rose-800">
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
                className="flex-1 min-h-[44px] px-4 py-2.5 border border-[#E5E7EB] rounded-xl font-mono text-base sm:text-sm uppercase bg-[#F8F9FC]"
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
