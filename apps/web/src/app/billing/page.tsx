"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  KeyRound,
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

export default function BillingPage() {
  const { tx } = useI18n();
  const { session, members, simulatorActive, refreshVault } = useWorkspace();
  const [licenseKey, setLicenseKey] = useState("");
  const [activating, setActivating] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const status = getTrialStatus(session, simulatorActive);
  const pairedCount = members.filter((m) => Boolean(m.deviceId)).length;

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
        setErr(json.error || tx("Invalid or inactive license key.", "授权密钥无效或尚未启用。", "授權金鑰無效或尚未啟用。"));
        return;
      }
      await db.sessions.update("active", { license: json.license });
      await pushCurrentVaultConfigToRemote();
      await refreshVault();
      setLicenseKey("");
      setMsg(
        tx(
          `Subscription activated! Plan: ${json.license.plan.toUpperCase()} (${json.license.maxSeats} seats).`,
          `订阅已激活！当前方案：${json.license.plan.toUpperCase()}（最多 ${json.license.maxSeats} 台员工电脑）。`,
          `訂閱已啟用！目前方案：${json.license.plan.toUpperCase()}（最多 ${json.license.maxSeats} 台員工電腦）。`
        )
      );
    } catch {
      setErr(tx("Network error while verifying license.", "验证授权时发生网络错误。", "驗證授權時發生網路錯誤。"));
    } finally {
      setActivating(false);
    }
  }

  return (
    <AppShell>
      <AnalyticsGate requireSetup={false}>
        <div className="space-y-6" data-testid="billing-page">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-[#09090B]">
                {tx("Subscription & Plan Manager", "订阅方案与 3 天免费试用管理", "訂閱方案與 3 天免費試用管理")}
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                {tx(
                  "First 3 days are 100% free. From Day 4 onward, subscribe via Gumroad and enter your License Key.",
                  "新公司前 3 天完全免费试用。第 4 天起通过 Gumroad 订阅并输入授权密钥即可继续使用。",
                  "新公司前 3 天完全免費試用。第 4 天起透過 Gumroad 訂閱並輸入授權金鑰即可繼續使用。"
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
                      ? tx("3-DAY FREE TRIAL ENDED (DAY 4+)", "3 天免费试用已结束（第 4 天起需订阅）", "3 天免費試用已結束（第 4 天起需訂閱）")
                      : tx("3-DAY FREE TRIAL ACTIVE", "3 天免费试用进行中", "3 天免費試用進行中")}
                </div>
                <div className="text-lg sm:text-xl font-black text-[#09090B]">
                  {status.isPaid
                    ? `${status.planLabel.toUpperCase()} Plan · ${status.maxSeats} ${tx("Seats", "个席位", "個席位")}`
                    : status.trialExpired
                      ? tx("Upgrade via Gumroad to unlock tracking", "请通过 Gumroad 订阅以恢复监控", "請透過 Gumroad 訂閱以恢復監控")
                      : tx(
                          `${status.daysLeft}d ${status.hoursLeft}h remaining before Day 4 billing`,
                          `距离第 4 天计费还剩 ${status.daysLeft} 天 ${status.hoursLeft} 小时`,
                          `距離第 4 天計費還剩 ${status.daysLeft} 天 ${status.hoursLeft} 小時`
                        )}
                </div>
                <div className="text-xs text-zinc-600 flex items-center gap-3 flex-wrap">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" />
                    {tx("Connected PCs:", "已绑定电脑：", "已綁定電腦：")} <strong>{pairedCount}</strong> / {status.maxSeats}
                  </span>
                  {session?.license?.keyId && (
                    <span className="font-mono bg-white px-2 py-0.5 rounded border border-zinc-200">
                      {session.license.keyId}
                    </span>
                  )}
                </div>
              </div>

              {!status.isPaid && (
                <div className="flex flex-col items-start lg:items-end gap-2">
                  <GuidedArrow
                    direction="down"
                    label={tx("Start Subscription on Gumroad", "点击前往 Gumroad 订阅", "點擊前往 Gumroad 訂閱")}
                  />
                  <a
                    href={GUMROAD_CHECKOUT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="gumroad-subscribe-btn"
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#09090B] text-white text-sm font-bold hover:bg-zinc-800 w-full sm:w-auto"
                  >
                    <CreditCard className="w-4 h-4 text-[#FF6600]" />
                    {tx("Subscribe with Gumroad (Free 3 Days)", "前往 Gumroad 订阅（含 3 天试用）", "前往 Gumroad 訂閱（含 3 天試用）")}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
          </div>

          {/* Activate Gumroad License Key Form */}
          <div className="bg-white border border-[#E4E4E7] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#FF6600]" />
              <h2 className="text-base font-bold text-[#09090B]">
                {tx("Activate Gumroad License Key", "输入 Gumroad 授权密钥激活订阅", "輸入 Gumroad 授權金鑰啟用訂閱")}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-zinc-500">
              {tx(
                "After subscribing on Gumroad, copy the License Key from your Gumroad receipt email and paste it below.",
                "在 Gumroad 完成订阅后，请将收据邮件中的 License Key 授权密钥粘贴到下方立即解锁。",
                "在 Gumroad 完成訂閱後，請將收據信件中的 License Key 授權金鑰貼到下方立即解鎖。"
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

          {/* 3-Tier Plan Comparison */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E4E4E7] rounded-2xl p-5 space-y-3">
              <div className="text-xs font-bold uppercase text-zinc-500">
                {tx("Days 1 – 3", "第 1 – 3 天", "第 1 – 3 天")}
              </div>
              <div className="text-xl font-black text-[#09090B]">
                {tx("3-Day Free Trial", "3 天免费试用", "3 天免費試用")}
              </div>
              <div className="text-2xl font-black font-mono text-[#FF6600]">$0</div>
              <ul className="space-y-2 text-xs text-zinc-600 pt-2">
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> {tx("Up to 25 employee PCs", "最多 25 台员工电脑", "最多 25 台員工電腦")}</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> {tx("Full URL, Excel titles & mouse tracking", "完整网址、文档名与键鼠活跃度", "完整網址、檔名與鍵鼠活躍度")}</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> {tx("30-day pre-install history import", "安装前 30 天历史记录导入", "安裝前 30 天歷史紀錄匯入")}</li>
              </ul>
            </div>

            <div className="bg-[#09090B] text-white border-2 border-[#FF6600] rounded-2xl p-5 space-y-3 relative">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FF6600] text-white text-[10px] font-extrabold uppercase">
                <Sparkles className="w-3 h-3" /> {tx("Most Popular", "最受欢迎", "最受歡迎")}
              </span>
              <div className="text-xl font-black">BOOM TEAM Pro</div>
              <div className="text-xs text-zinc-400">
                {tx("Starts Day 4 via Gumroad", "第 4 天起通过 Gumroad 自动计费", "第 4 天起透過 Gumroad 自動計費")}
              </div>
              <ul className="space-y-2 text-xs text-zinc-300 pt-2">
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-[#FF6600] shrink-0" /> {tx("25 – 100 employee seats", "支持 25 – 100 名员工席位", "支援 25 – 100 名員工席位")}</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-[#FF6600] shrink-0" /> {tx("35-day rolling timeline & CSV evidence", "35 天云端缓存与完整 CSV 证据导出", "35 天雲端快取與完整 CSV 證據匯出")}</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-[#FF6600] shrink-0" /> {tx("AI procrastination & rule classification", "AI 摸鱼预警与智能分类规则", "AI 摸魚預警與智慧分類規則")}</li>
              </ul>
              <a
                href={GUMROAD_CHECKOUT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center justify-center gap-2 min-h-[44px] w-full rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#e55b00]"
              >
                {tx("Subscribe on Gumroad", "前往 Gumroad 订阅", "前往 Gumroad 訂閱")} <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="bg-white border border-[#E4E4E7] rounded-2xl p-5 space-y-3">
              <div className="text-xs font-bold uppercase text-zinc-500">
                {tx("Scale", "大型企业", "大型企業")}
              </div>
              <div className="text-xl font-black text-[#09090B]">BOOM TEAM Enterprise</div>
              <div className="text-xs text-zinc-500">
                {tx("Multi-department & 500 seats", "多部门权限管理与 500 席位", "多部門權限管理與 500 席位")}
              </div>
              <ul className="space-y-2 text-xs text-zinc-600 pt-2">
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> {tx("Up to 500 employee PCs", "最多 500 台员工电脑", "最多 500 台員工電腦")}</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> {tx("Department manager RBAC scoping", "部门主管分级数据隔离权限", "部門主管分級資料隔離權限")}</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> {tx("Priority BOOM TECH support", "BOOM TECH 专属技术支持", "BOOM TECH 專屬技術支援")}</li>
              </ul>
            </div>
          </div>
        </div>
      </AnalyticsGate>
    </AppShell>
  );
}
