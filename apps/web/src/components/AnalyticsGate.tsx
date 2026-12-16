"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, CreditCard, Lock, Play, Rocket } from "lucide-react";
import { GuidedArrow } from "./GuidedArrow";
import { useI18n } from "@/lib/i18n";
import { pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { getTrialStatus } from "@/lib/subscription";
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
    simulatorActive,
    analyticsUnlocked,
    enterDemoMode,
    completeWorkspaceSetup,
  } = useWorkspace();

  const trial = getTrialStatus(session, simulatorActive);
  const bypassTrialLock = pathname === "/billing" || pathname === "/team";

  if (trial.trialExpired && !bypassTrialLock) {
    return (
      <div className="max-w-xl mx-auto mt-8 bg-white border border-rose-200 rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 grid place-items-center mx-auto">
          <CreditCard className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-black text-[#09090B]">
          {tx(
            "Your 7-Day Free Trial Has Ended",
            "您的 7 天免费试用已结束（第 8 天起需订阅）",
            "您的 7 天免費試用已結束（第 8 天起需訂閱）"
          )}
        </h1>
        <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed max-w-md mx-auto">
          {tx(
            "Subscribe via Gumroad and enter your License Key in Subscription & Billing to unlock live employee tracking.",
            "请前往 Gumroad 订阅并在“订阅与计费”中输入授权密钥，即可立即恢复团队实时监控与深度分析。",
            "請前往 Gumroad 訂閱並在「訂閱與計費」中輸入授權金鑰，即可立即恢復團隊即時監控與深度分析。"
          )}
        </p>
        <div className="pt-2 flex flex-col items-center gap-3">
          <GuidedArrow
            direction="down"
            label={tx("Activate Plan to Continue", "点击前往激活订阅", "點擊前往啟用訂閱")}
          />
          <Link
            href="/billing"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 py-2.5 rounded-xl bg-[#FF6600] text-white text-sm font-bold hover:bg-[#e55b00]"
          >
            {tx("Go to Subscription & Billing", "前往订阅与计费", "前往訂閱與計費")} <ArrowRight className="w-4 h-4" />
          </Link>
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
