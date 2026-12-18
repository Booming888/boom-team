"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Check,
  Clock,
  Download,
  Menu,
  Play,
  ShieldCheck,
  X,
} from "lucide-react";
import { BoomTeamMark, BrandLogo } from "@/components/BrandLogo";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { ThemeToggle } from "@/lib/theme";
import { useWorkspace } from "@/lib/workspaceContext";

export default function LandingPage() {
  const router = useRouter();
  const { tx } = useI18n();
  const { session, analyticsUnlocked, enterDemoMode } = useWorkspace();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  async function handlePreviewDemo() {
    await enterDemoMode();
    router.push("/dashboard");
  }

  return (
    <div className="min-h-dvh-safe bg-[var(--bt-app-bg)] text-[var(--bt-text)] selection:bg-[#FF4D00] selection:text-white">
      {/* Precision Sticky Header — Single Navigation Affordance + Glass Utility Switches */}
      <header className="sticky top-0 z-30 pt-safe bg-white/90 dark:bg-[#111111]/90 backdrop-blur-xl border-b border-[#EAEAEA] dark:border-[#303030]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-[64px] flex items-center justify-between gap-3">
          <Link
            href="/"
            className="min-h-[44px] inline-flex items-center gap-2.5 min-w-0 hover:opacity-90 transition-opacity"
          >
            <BrandLogo iconSize={32} tone="adaptive" />
          </Link>

          <nav className="hidden lg:flex items-center gap-7 text-[13.5px] font-medium text-[#737373] dark:text-[#A3A3A3]">
            <a
              href="#capabilities"
              className="min-h-[40px] inline-flex items-center hover:text-[#111111] dark:hover:text-white transition-colors"
            >
              {tx("Capabilities", "核心能力", "核心能力")}
            </a>
            <a
              href="#setup"
              className="min-h-[40px] inline-flex items-center hover:text-[#111111] dark:hover:text-white transition-colors"
            >
              {tx("3-Step Setup", "3 步部署", "3 步部署")}
            </a>
            <Link
              href="/download"
              className="min-h-[40px] inline-flex items-center hover:text-[#111111] dark:hover:text-white transition-colors"
            >
              {tx("Desktop App", "桌面客户端", "桌面客戶端")}
            </Link>
            <Link
              href="/glossary"
              className="min-h-[40px] inline-flex items-center hover:text-[#111111] dark:hover:text-white transition-colors"
            >
              {tx("Glossary", "指标说明", "指標說明")}
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            <LanguageSwitcher />

            <div className="hidden sm:flex items-center gap-2 pl-1">
              {session ? (
                <Link
                  href={analyticsUnlocked ? "/dashboard" : "/onboarding"}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] bg-[#FF4D00] hover:bg-[#E04400] text-white text-[13px] font-semibold transition-colors whitespace-nowrap"
                >
                  {tx(`Open ${session.orgName}`, `进入 ${session.orgName}`, `進入 ${session.orgName}`)}
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              ) : (
                <>
                  <Link
                    href="/login?mode=login"
                    className="inline-flex items-center min-h-[40px] px-3.5 rounded-[10px] text-[13px] font-medium text-[#111111] dark:text-white hover:bg-[#F7F7F5] dark:hover:bg-[#181818] transition-colors whitespace-nowrap"
                  >
                    {tx("Sign In", "登录", "登入")}
                  </Link>
                  <Link
                    href="/login?mode=create"
                    data-testid="hero-start-btn"
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-[10px] bg-[#FF4D00] hover:bg-[#E04400] text-white text-[13px] font-semibold transition-colors whitespace-nowrap"
                  >
                    {tx("Start 7-Day Free Trial", "开启 7 天免费试用", "開啟 7 天免費試用")}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden w-11 h-11 rounded-[10px] border border-[#EAEAEA] dark:border-[#303030] bg-[#F7F7F5] dark:bg-[#181818] grid place-items-center text-[#111111] dark:text-white shrink-0"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Clean Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-white dark:bg-[#181818] border-t border-[#EAEAEA] dark:border-[#303030] px-4 py-4 space-y-3">
            <div className="grid grid-cols-2 gap-1.5 text-[13.5px] font-medium">
              <a
                href="#capabilities"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center px-3 rounded-[10px] hover:bg-[#F7F7F5] dark:hover:bg-[#202020]"
              >
                {tx("Capabilities", "核心能力", "核心能力")}
              </a>
              <a
                href="#setup"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center px-3 rounded-[10px] hover:bg-[#F7F7F5] dark:hover:bg-[#202020]"
              >
                {tx("3-Step Setup", "3 步部署", "3 步部署")}
              </a>
              <Link
                href="/download"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center px-3 rounded-[10px] hover:bg-[#F7F7F5] dark:hover:bg-[#202020]"
              >
                {tx("Desktop App", "桌面客户端", "桌面客戶端")}
              </Link>
              <Link
                href="/glossary"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center px-3 rounded-[10px] hover:bg-[#F7F7F5] dark:hover:bg-[#202020]"
              >
                {tx("Glossary", "指标说明", "指標說明")}
              </Link>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#EAEAEA] dark:border-[#303030]">
              {session ? (
                <Link
                  href={analyticsUnlocked ? "/dashboard" : "/onboarding"}
                  className="w-full min-h-[44px] inline-flex items-center justify-center px-4 rounded-[10px] bg-[#FF4D00] text-white text-[13.5px] font-semibold"
                >
                  {tx(`Open ${session.orgName}`, `进入 ${session.orgName}`, `進入 ${session.orgName}`)}
                </Link>
              ) : (
                <>
                  <Link
                    href="/login?mode=create"
                    className="w-full min-h-[44px] inline-flex items-center justify-center px-4 rounded-[10px] bg-[#FF4D00] text-white text-[13.5px] font-semibold"
                  >
                    {tx("Start 7-Day Free Trial", "开启 7 天免费试用", "開啟 7 天免費試用")}
                  </Link>
                  <Link
                    href="/login?mode=login"
                    className="w-full min-h-[44px] inline-flex items-center justify-center px-4 rounded-[10px] border border-[#EAEAEA] dark:border-[#303030] text-[13.5px] font-medium"
                  >
                    {tx("Sign In", "登录", "登入")}
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* SECTION 1: Bold Architectural Hero + Live Executive Telemetry Frame */}
      <section className="px-4 sm:px-6 pt-12 pb-14 sm:pt-20 sm:pb-20 border-b border-[#EAEAEA] dark:border-[#303030]">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F7F7F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] text-[11px] font-semibold uppercase tracking-[0.08em] text-[#737373] dark:text-[#A3A3A3]">
              <span className="w-2 h-2 rounded-full bg-[#FF4D00]" />
              {tx("PRODUCTIVITY INTELLIGENCE", "团队生产力智能分析", "團隊生產力智能分析")}
            </div>

            <h1 className="fluid-hero text-[#111111] dark:text-white">
              {tx("Make Every Hour Count", "让每一小时都创造价值", "讓每一小時都創造價值")}
              <span className="text-[#FF4D00]">.</span>
            </h1>

            <p className="fluid-body text-[#737373] dark:text-[#A3A3A3] max-w-xl">
              {tx(
                "Understand how time is spent. Help teams work better — with 100% local data ownership.",
                "清晰看见时间去向，帮助团队更专注高效地协作——100% 本地数据主权，零云端存储风险。",
                "清晰看見時間去向，幫助團隊更專注高效地協作——100% 本地資料主權，零雲端儲存風險。"
              )}
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <Link
                href={session ? (analyticsUnlocked ? "/dashboard" : "/onboarding") : "/login?mode=create"}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-6 rounded-[10px] bg-[#FF4D00] hover:bg-[#E04400] text-white text-[14px] font-semibold transition-colors"
              >
                {session
                  ? tx(`Open ${session.orgName}`, `进入 ${session.orgName}`, `進入 ${session.orgName}`)
                  : tx("Start 7-Day Free Trial", "开启 7 天免费试用", "開啟 7 天免費試用")}
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>

              <button
                type="button"
                onClick={() => void handlePreviewDemo()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 rounded-[10px] bg-white dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] hover:border-[#111111] dark:hover:border-white text-[14px] font-semibold transition-colors"
              >
                <Play className="w-3.5 h-3.5 text-[#FF4D00] fill-[#FF4D00]" />
                {tx("Explore Live Demo", "体验实时演示看板", "體驗即時展示看板")}
              </button>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] font-medium text-[#737373] dark:text-[#A3A3A3]">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#16A36A]" />
                {tx("Zero cloud storage", "零云端数据存储", "零雲端資料儲存")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#16A36A]" />
                {tx("No employee email needed", "无需员工企业邮箱", "無需員工企業信箱")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#16A36A]" />
                {tx("Auto-updating desktop app", "客户端自动静默更新", "客戶端自動靜默更新")}
              </span>
            </div>
          </div>

          {/* Right Architectural Operations Snapshot */}
          <div className="lg:col-span-6">
            <div className="rounded-[18px] bg-[#F7F7F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BoomTeamMark size={22} variant="app-dark" className="rounded-[5px]" />
                  <span className="text-[12.5px] font-semibold">BOOM TEAM</span>
                  <span className="text-[11px] text-[#737373] dark:text-[#A3A3A3]">· Live Operations</span>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] text-[11px] font-mono font-semibold text-[#16A36A]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#16A36A]" />
                  {tx("Live Sync", "实时已连接", "即時已連線")}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                <div className="rounded-[14px] bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] p-3.5">
                  <div className="text-[11px] font-medium text-[#737373] dark:text-[#A3A3A3]">
                    {tx("Team hours", "团队工时", "團隊工時")}
                  </div>
                  <div className="font-mono font-bold text-lg sm:text-2xl tracking-[-0.04em] tabular-nums mt-1">
                    38h 40m
                  </div>
                  <div className="text-[11px] font-mono text-[#16A36A] mt-0.5">+6.4% vs avg</div>
                </div>

                <div className="rounded-[14px] bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] p-3.5">
                  <div className="text-[11px] font-medium text-[#737373] dark:text-[#A3A3A3]">
                    {tx("Utilization", "专注效率", "專注效率")}
                  </div>
                  <div className="font-mono font-bold text-lg sm:text-2xl tracking-[-0.04em] tabular-nums mt-1 text-[#FF4D00]">
                    91.4%
                  </div>
                  <div className="text-[11px] font-mono text-[#737373] dark:text-[#A3A3A3] mt-0.5">
                    Target 85%
                  </div>
                </div>

                <div className="rounded-[14px] bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] p-3.5">
                  <div className="text-[11px] font-medium text-[#737373] dark:text-[#A3A3A3]">
                    {tx("Active stations", "在线工位", "在線工位")}
                  </div>
                  <div className="font-mono font-bold text-lg sm:text-2xl tracking-[-0.04em] tabular-nums mt-1">
                    12 / 12
                  </div>
                  <div className="text-[11px] font-mono text-[#737373] dark:text-[#A3A3A3] mt-0.5">
                    3 in meeting
                  </div>
                </div>
              </div>

              {/* Clean 24-Hour Timeline Preview Strip */}
              <div className="rounded-[14px] bg-white dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] p-4 space-y-2.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="font-semibold">{tx("24h Activity Strip", "24 小时工作轨迹", "24 小時工作軌跡")}</span>
                  <span className="font-mono text-[#737373] dark:text-[#A3A3A3] tabular-nums">09:00 — 18:00</span>
                </div>
                <div className="space-y-2">
                  {[
                    { code: "EMP-001", pcts: [44, 18, 26, 6, 6], util: "94%" },
                    { code: "EMP-002", pcts: [36, 28, 22, 10, 4], util: "89%" },
                    { code: "EMP-003", pcts: [52, 14, 24, 6, 4], util: "92%" },
                  ].map((row) => (
                    <div key={row.code} className="flex items-center gap-2.5">
                      <span className="font-mono text-[11px] font-semibold text-[#737373] dark:text-[#A3A3A3] w-14 shrink-0 tabular-nums">
                        {row.code}
                      </span>
                      <div className="flex-1 h-2.5 rounded-[4px] overflow-hidden flex gap-[2px] bg-[#F7F7F5] dark:bg-[#181818]">
                        <div style={{ width: `${row.pcts[0]}%` }} className="bg-[#16A36A]" />
                        <div style={{ width: `${row.pcts[1]}%` }} className="bg-[#FF4D00]" />
                        <div style={{ width: `${row.pcts[2]}%` }} className="bg-[#16A36A]" />
                        <div style={{ width: `${row.pcts[3]}%` }} className="bg-[#F2A900]" />
                        <div style={{ width: `${row.pcts[4]}%` }} className="bg-[#16A36A]" />
                      </div>
                      <span className="font-mono text-[11px] font-bold w-9 text-right tabular-nums">
                        {row.util}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: 3 Concise Architectural Capability Pillars */}
      <section
        id="capabilities"
        className="px-4 sm:px-6 py-14 sm:py-20 bg-[#F7F7F5] dark:bg-[#181818]/60 border-b border-[#EAEAEA] dark:border-[#303030]"
      >
        <div className="max-w-6xl mx-auto space-y-10">
          <div className="max-w-2xl space-y-2">
            <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-[#FF4D00]">
              01 / {tx("Capabilities", "核心能力", "核心能力")}
            </div>
            <h2 className="fluid-display">
              {tx("Clarity over noise.", "去繁就简，直击效率本质。", "去繁就簡，直擊效率本質。")}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            {[
              {
                icon: Activity,
                title: tx("Activity & 24h Timelines", "活动轨迹与 24 小时时间轴", "活動軌跡與 24 小時時間軸"),
                desc: tx(
                  "Minute-by-minute work blocks, active apps, and smart call detection without keystroke logging.",
                  "按分钟还原专注软件、网页域名与语音会议状态，绝不记录键盘输入与密码。",
                  "按分鐘還原專注軟體、網頁網域與語音會議狀態，絕不記錄鍵盤輸入與密碼。"
                ),
              },
              {
                icon: Clock,
                title: tx("Utilization & Attendance", "专注工时与考勤报表", "專注工時與考勤報表"),
                desc: tx(
                  "Automatic clock-in/out, weekly trends, offline time review, and 1-click payroll CSV export.",
                  "自动统计上下班时间、周度趋势与外勤补录审批，一键导出标准考勤 CSV。",
                  "自動統計上下班時間、週度趨勢與外勤補登審批，一鍵匯出標準考勤 CSV。"
                ),
              },
              {
                icon: ShieldCheck,
                title: tx("Local-First Privacy", "本地优先的数据安全", "本地優先的資料安全"),
                desc: tx(
                  "Telemetry and visual proof stay on your devices — giving operators full visibility with zero cloud risk.",
                  "所有活动记录与截图仅保存在您的本地设备，兼顾团队透明管理与企业数据隐私。",
                  "所有活動紀錄與截圖僅保存在您的本地裝置，兼顧團隊透明管理與企業資料隱私。"
                ),
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.title}
                  className="rounded-[14px] bg-white dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] p-6 space-y-3"
                >
                  <div className="w-9 h-9 rounded-[10px] bg-[#F7F7F5] dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] grid place-items-center">
                    <Icon className="w-4 h-4 text-[#FF4D00]" />
                  </div>
                  <h3 className="fluid-section">{card.title}</h3>
                  <p className="text-[13.5px] leading-relaxed text-[#737373] dark:text-[#A3A3A3]">
                    {card.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 3: 3-Step Deployment ("Live in 3 minutes.") */}
      <section
        id="setup"
        className="px-4 sm:px-6 py-14 sm:py-20 border-b border-[#EAEAEA] dark:border-[#303030]"
      >
        <div className="max-w-6xl mx-auto space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2">
              <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-[#FF4D00]">
                02 / {tx("3-Step Setup", "快速上线", "快速上線")}
              </div>
              <h2 className="fluid-display">
                {tx("Live in 3 minutes.", "3 分钟完成团队部署。", "3 分鐘完成團隊部署。")}
              </h2>
            </div>

            <Link
              href="/download"
              className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-[10px] border border-[#EAEAEA] dark:border-[#303030] hover:border-[#FF4D00] text-[13px] font-semibold self-start sm:self-auto transition-colors"
            >
              <Download className="w-4 h-4 text-[#FF4D00]" />
              {tx("Download Desktop App", "下载电脑客户端", "下載電腦客戶端")}
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            {[
              {
                num: "01",
                title: tx("Create workspace", "创建公司工作台", "建立公司工作台"),
                desc: tx(
                  "Verify your admin email and receive your 6-digit Company ID.",
                  "验证管理员邮箱，立即生成专属 6 位公司账号 ID。",
                  "驗證管理員信箱，立即產生專屬 6 位公司帳號 ID。"
                ),
              },
              {
                num: "02",
                title: tx("Assign employee IDs", "分配员工编号", "分配員工編號"),
                desc: tx(
                  "Add EMP-001, EMP-002 in seconds — corporate email addresses optional.",
                  "几秒内创建 EMP-001 等编号，员工无需企业邮箱即可绑定。",
                  "幾秒內建立 EMP-001 等編號，員工無需企業信箱即可綁定。"
                ),
              },
              {
                num: "03",
                title: tx("Connect desktop app", "安装桌面客户端", "安裝桌面客戶端"),
                desc: tx(
                  "Install on Windows, macOS, or Linux. Updates install automatically.",
                  "支持 Windows、macOS 与 Linux，新版本发布后自动静默升级。",
                  "支援 Windows、macOS 與 Linux，新版本發佈後自動靜默升級。"
                ),
              },
            ].map((step) => (
              <div
                key={step.num}
                className="rounded-[14px] bg-[#F7F7F5] dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] p-6 space-y-2.5"
              >
                <div className="font-mono text-xs font-bold text-[#FF4D00]">{step.num}</div>
                <h3 className="fluid-section">{step.title}</h3>
                <p className="text-[13.5px] leading-relaxed text-[#737373] dark:text-[#A3A3A3]">
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 4: Bold Closing CTA Card & Official Stacked Brand Footer */}
      <section className="px-4 sm:px-6 py-14 sm:py-20">
        <div className="max-w-6xl mx-auto space-y-14">
          <div className="rounded-[18px] bg-[#111111] dark:bg-[#181818] border border-[#303030] text-white px-6 py-12 sm:px-12 sm:py-14 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="space-y-2.5 max-w-xl">
              <h2 className="fluid-display text-white">
                {tx("Ready to see how your team works?", "准备好清晰掌控团队效率了吗？", "準備好清晰掌控團隊效率了嗎？")}
              </h2>
              <p className="text-[14px] text-[#A3A3A3]">
                {tx("Make Every Hour Count", "让每一小时都创造价值", "讓每一小時都創造價值")}
                <span className="text-[#FF4D00]">.</span>{" "}
                {tx("3. 7-Day Free Trial", "7 天全功能免费试用", "7 天全功能免費試用")}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <Link
                href="/login?mode=create"
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-6 rounded-[10px] bg-[#FF4D00] hover:bg-[#E04400] text-white text-[14px] font-semibold transition-colors"
              >
                {tx("Start 7-Day Free Trial", "免费创建公司账号", "免費建立公司帳號")}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <button
                type="button"
                onClick={() => void handlePreviewDemo()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 rounded-[10px] bg-[#202020] border border-[#303030] hover:border-white text-white text-[14px] font-semibold transition-colors"
              >
                {tx("Explore Live Demo", "查看演示示例", "檢視範例展示")}
              </button>
            </div>
          </div>

          <footer className="pt-4 border-t border-[#EAEAEA] dark:border-[#303030] flex flex-col sm:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-3.5">
              <BrandLogo iconSize={30} tone="adaptive" showSubtitle subtitle="Make Every Hour Count." />
            </div>

            <div className="flex items-center flex-wrap justify-center gap-6 text-[13px] font-medium text-[#737373] dark:text-[#A3A3A3]">
              <Link href="/download" className="hover:text-[#111111] dark:hover:text-white transition-colors">
                {tx("Desktop App", "桌面客户端", "桌面客戶端")}
              </Link>
              <Link href="/glossary" className="hover:text-[#111111] dark:hover:text-white transition-colors">
                {tx("Glossary", "指标说明", "指標說明")}
              </Link>
              <Link href="/login?mode=login" className="hover:text-[#111111] dark:hover:text-white transition-colors">
                {tx("Sign In", "登录", "登入")}
              </Link>
              <span className="font-mono text-[12px] text-[#A3A3A3]">© BOOM TEAM</span>
            </div>
          </footer>
        </div>
      </section>
    </div>
  );
}
