"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, CreditCard, ExternalLink, Lock, Play, Rocket, ShieldCheck } from "lucide-react";
import { GuidedArrow } from "./GuidedArrow";
import { KpiSkeletonGrid, TableSkeleton } from "./StatePrimitives";
import { buildGumroadCheckoutUrl } from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import { pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { getTrialStatus, GUMROAD_CHECKOUT_URL } from "@/lib/subscription";
import { useWorkspace } from "@/lib/workspaceContext";

interface Props {
  children: React.ReactNode;
  requireSetup?: boolean;
}

export function AnalyticsGate({ children, requireSetup = true }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const { tx } = useI18n();
  const {
    session,
    members,
    hydrated,
    simulatorActive,
    analyticsUnlocked,
    enterDemoMode,
    completeWorkspaceSetup,
  } = useWorkspace();

  if (!hydrated && !session && !simulatorActive) {
    return (
      <div className="space-y-4">
        <KpiSkeletonGrid />
        <TableSkeleton rows={4} cols={4} />
      </div>
    );
  }

  const trial = getTrialStatus(session, simulatorActive);
  const bypassTrialLock = pathname === "/billing" || pathname === "/team";

  if ((trial.trialExpired || trial.subscriptionStatus === "past_due") && !bypassTrialLock) {
    const recommendedSeats = Math.max(
      1,
      session?.expectedSeats ?? 0,
      members.filter((m) => m.role !== "owner" || Boolean(m.deviceId)).length || 5
    );
    const dynamicCheckoutUrl = buildGumroadCheckoutUrl({
      productUrl: GUMROAD_CHECKOUT_URL,
      quantity: recommendedSeats,
      email: session?.currentUser?.email,
      workspaceId: session?.orgId,
    });
    const isPastDue = trial.subscriptionStatus === "past_due";

    return (
      <div
        data-testid="trial-end-paywall"
        className="max-w-xl mx-auto mt-8 bg-white border border-rose-200 rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-sm"
      >
        <div className="w-12 h-12 rounded-2xl bg-[#FEE2E2] text-[#EF4444] grid place-items-center mx-auto">
          <CreditCard className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-black text-[#09090B]">
          {isPastDue
            ? tx(
                "Subscription Payment Past Due",
                "订阅扣款失败，请更新付款方式",
                "訂閱扣款失敗，請更新付款方式"
              )
            : tx(
                "Your 7-Day Free Trial Has Ended",
                "您的 7 天免费试用已结束（第 8 天起需订阅）",
                "您的 7 天免費試用已結束（第 8 天起需訂閱）"
              )}
        </h1>
        <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed max-w-md mx-auto">
          {tx(
            "100% of your company history, employee timelines, and screenshots are safely preserved. Activate your Gumroad seats to resume live analytics immediately.",
            "您的全部历史记录、员工时间轴与截图证据均已 100% 完整保留。完成 Gumroad 订阅后即可立即恢复实时效率监控。",
            "您的全部歷史紀錄、員工時間軸與截圖證據均已 100% 完整保留。完成 Gumroad 訂閱後即可立即恢復即時效率監控。"
          )}
        </p>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#DCFCE7] text-[#15803D] text-[11px] font-bold">
          <ShieldCheck className="w-3.5 h-3.5" />
          {tx("Zero Data Loss — All Records Intact", "零数据丢失 — 全部企业数据已安全保留", "零資料遺失 — 全部企業資料已安全保留")}
        </div>
        <div className="pt-2 flex flex-col items-center gap-3">
          <GuidedArrow
            direction="down"
            label={tx(
              `Unlock ${recommendedSeats} Employee Seats via Gumroad`,
              `前往 Gumroad 解锁 ${recommendedSeats} 个员工席位`,
              `前往 Gumroad 解鎖 ${recommendedSeats} 個員工席位`
            )}
          />
          <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 w-full">
            <a
              href={dynamicCheckoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="paywall-gumroad-cta"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-xl bg-[#FF6600] text-white text-sm font-bold hover:bg-[#e55b00] w-full sm:w-auto tabular-nums"
            >
              {tx(
                `Subscribe ${recommendedSeats} Seats ($${recommendedSeats * 10}/mo)`,
                `订阅 ${recommendedSeats} 席位 ($${recommendedSeats * 10}/月)`,
                `訂閱 ${recommendedSeats} 席位 ($${recommendedSeats * 10}/月)`
              )}
              <ExternalLink className="w-4 h-4" />
            </a>
            <Link
              href="/billing"
              data-testid="paywall-billing-link"
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-xl border border-[#E5E7EB] bg-white text-xs sm:text-sm font-bold text-[#09090B] hover:border-[#FF6600] w-full sm:w-auto"
            >
              {tx("Enter License Key", "输入授权密钥", "輸入授權金鑰")} <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (requireSetup ? analyticsUnlocked : Boolean(session || analyticsUnlocked)) {
    return <>{children}</>;
  }

  const employeeCount = session
    ? members.filter((m) => m.id !== session.currentUser.id).length
    : 0;

  async function handleUnlockNow() {
    await completeWorkspaceSetup();
    await pushCurrentVaultConfigToRemote();
  }

  if (!session) {
    return (
      <div className="max-w-xl mx-auto mt-8 bg-white border border-[#E4E4E7] rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-[#FFF3EB] text-[#FF6600] grid place-items-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-black text-[#09090B]">
          {tx(
            "Create a Company Account to Start Tracking",
            "创建公司账号以开启团队效率监控",
            "建立公司帳號以開啟團隊效率監控"
          )}
        </h1>
        <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed max-w-md mx-auto">
          {tx(
            "Monitoring analytics, daily timelines, and employee computers unlock right after you set up your company account and Company ID. Or explore a live sample first.",
            "完成公司账号和公司 ID 设置后，即可解锁实时看板、时间轨迹和员工电脑分析。您也可以先体验实时示例。",
            "完成公司帳號與公司 ID 設定後，即可解鎖即時看板、時間軌跡與員工電腦分析。您也可以先體驗即時範例。"
          )}
        </p>
        <div className="flex flex-col items-center gap-3 pt-2">
          <GuidedArrow
            direction="down"
            label={tx("Start your 7-day free trial here", "点击此处开启 7 天免费试用", "點擊此處開啟 7 天免費試用")}
          />
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <Link
              href="/login?mode=create"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF6600] text-white text-xs sm:text-sm font-bold hover:bg-[#E55A00]"
            >
              {tx("Create Company Account", "创建公司账号", "建立公司帳號")} <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => void enterDemoMode().then(() => router.push("/dashboard"))}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E4E4E7] bg-white text-xs sm:text-sm font-semibold text-[#09090B] hover:border-[#FF6600]"
            >
              <Play className="w-3.5 h-3.5 text-[#FF6600]" /> {tx("View Sample Demo", "查看演示示例", "檢視範例展示")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto mt-8 bg-white border border-[#E4E4E7] rounded-2xl p-6 sm:p-8 space-y-5 shadow-sm">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#FFF3EB] text-[#FF6600] grid place-items-center shrink-0">
          <Rocket className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-lg font-black text-[#09090B]">
            {tx("Finish Company Setup to Unlock Monitoring", "完成公司引导设置以解锁监控面板", "完成公司引導設定以解鎖監控面板")}
          </h1>
          <p className="text-xs text-zinc-500">
            {tx(
              "Complete your employee setup so real data appears cleanly on your analytics screens.",
              "添加员工并绑定电脑后，实时效率数据将自动汇总显示。",
              "新增員工並綁定電腦後，即時效率資料將自動彙總顯示。"
            )}
          </p>
        </div>
      </div>

      <div className="space-y-2 text-xs">
        <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            {tx(
              `1. Company Account & ID (${session.inviteCode}) created`,
              `1. 公司账号与 ID (${session.inviteCode}) 已创建`,
              `1. 公司帳號與 ID (${session.inviteCode}) 已建立`
            )}
          </span>
          <span>{tx("Done", "已完成", "已完成")}</span>
        </div>
        <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-zinc-700 font-semibold">
          <span>
            {tx(
              `2. Add Employees with Employee IDs (${employeeCount} added)`,
              `2. 添加员工及员工编号（已添加 ${employeeCount} 人）`,
              `2. 新增員工及員工編號（已新增 ${employeeCount} 人）`
            )}
          </span>
          <Link href="/onboarding" className="text-[#FF6600] hover:underline">
            {tx("Configure →", "去设置 →", "去設定 →")}
          </Link>
        </div>
        <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-zinc-700 font-semibold">
          <span>{tx("3. Install & Pair Employee Computers", "3. 安装并配对员工电脑", "3. 安裝並配對員工電腦")}</span>
          <Link href="/download" className="text-[#FF6600] hover:underline">
            {tx("Download →", "去下载 →", "去下載 →")}
          </Link>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-2 flex-wrap">
        <Link
          href="/onboarding"
          className="inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF6600] text-white text-xs sm:text-sm font-bold hover:bg-[#E55A00]"
        >
          {tx("Continue Guided Setup", "继续引导设置", "繼續引導設定")} <ArrowRight className="w-3.5 h-3.5" />
        </Link>
        <button
          type="button"
          onClick={() => void handleUnlockNow()}
          data-testid="unlock-analytics-btn"
          className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E4E4E7] text-xs sm:text-sm font-semibold text-zinc-700 hover:bg-zinc-50"
        >
          {tx("Launch Monitoring Dashboard Now", "立即进入监控面板", "立即進入監控面板")}
        </button>
      </div>
    </div>
  );
}
