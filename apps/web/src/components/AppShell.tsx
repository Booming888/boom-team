"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BookOpen,
  Clock,
  CalendarCheck,
  Camera,
  CreditCard,
  FolderKanban,
  Download,
  Settings,
  Users,
  Menu,
  X,
  Shield,
  Rocket,
  Lock,
  Play,
  Home,
  LogIn,
  LogOut,
} from "lucide-react";
import { TopFilterBar } from "./TopFilterBar";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { getTrialStatus } from "@/lib/subscription";
import { useWorkspace } from "@/lib/workspaceContext";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { tx } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { session, simulatorActive, analyticsUnlocked, enterDemoMode, signOutWorkspace } = useWorkspace();
  const trial = getTrialStatus(session, simulatorActive);

  const monitoringItems: NavItem[] = [
    { href: "/dashboard", label: tx("Team Overview", "团队总览看板", "團隊總覽看板"), icon: Activity },
    { href: "/timeline", label: tx("24h Timelines", "24小时轨迹", "24小時軌跡"), icon: Clock },
    { href: "/timesheets", label: tx("Attendance & Timesheets", "考勤与工时表", "考勤與工時表"), icon: CalendarCheck },
    { href: "/screenshots", label: tx("Screenshots", "截图凭据库", "截圖憑證庫"), icon: Camera },
  ];

  const orgItems: NavItem[] = [
    { href: "/onboarding", label: tx("Setup & Download App", "设置向导与下载客户端", "設定精靈與下載客戶端"), icon: Rocket },
    { href: "/team", label: tx("Team & Employees", "员工与账号管理", "員工與帳號管理"), icon: Users },
    { href: "/projects", label: tx("Projects & Tasks", "项目与任务归类", "專案與任務歸類"), icon: FolderKanban },
    { href: "/settings", label: tx("Settings & AI Rules", "规则与 AI 分类", "規則與 AI 分類"), icon: Settings },
    { href: "/billing", label: tx("Plan & Billing", "订阅与 7 天试用", "訂閱與 7 天試用"), icon: CreditCard },
  ];

  const setupItems: NavItem[] = [
    { href: "/onboarding", label: tx("1. Setup & Download App", "1. 设置与下载客户端", "1. 設定與下載客戶端"), icon: Rocket },
    { href: "/team", label: tx("2. Employees & IDs", "2. 员工与编号", "2. 員工與編號"), icon: Users },
    { href: "/billing", label: tx("3. 7-Day Free Trial Plan", "3. 7天免费试用", "3. 7天免費試用"), icon: CreditCard },
  ];

  function renderLinks(items: NavItem[]) {
    return items.map((item) => {
      const Icon = item.icon;
      const active = pathname === item.href;
      return (
        <Link
          key={item.href}
          href={item.href}
          onClick={() => setMobileOpen(false)}
          className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
            active
              ? "bg-[#FF6600] text-white font-semibold"
              : "text-zinc-300 hover:bg-zinc-900 hover:text-white"
          }`}
        >
          <Icon className="w-4 h-4 shrink-0" />
          <span>{item.label}</span>
        </Link>
      );
    });
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#FAFAFA] text-[#09090B]">
      {/* Mobile Sticky Top Header */}
      <header className="lg:hidden sticky top-0 z-40 h-14 px-4 bg-[#09090B] text-white border-b border-zinc-800 flex items-center justify-between gap-2">
        <Link href="/" className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#FF6600] text-white grid place-items-center font-black text-xs shrink-0">
            BT
          </div>
          <span className="font-extrabold text-sm tracking-tight truncate">BOOM TEAM</span>
        </Link>
        <div className="flex items-center gap-2 shrink-0">
          <LanguageSwitcher dark />
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            className="w-10 h-10 rounded-lg bg-zinc-900 border border-zinc-700 grid place-items-center text-white"
            aria-label="Toggle Navigation"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* Left Navigation Rail (Obsidian Black + YC Orange) */}
      <aside
        className={`w-[248px] shrink-0 bg-[#09090B] text-white border-r border-zinc-800 flex flex-col justify-between fixed lg:sticky top-0 h-screen z-30 transition-transform overflow-y-auto ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div>
          <Link
            href="/"
            className="h-16 px-5 flex items-center gap-2.5 border-b border-zinc-800 hover:bg-zinc-900"
          >
            <div className="w-8 h-8 rounded-lg bg-[#FF6600] text-white grid place-items-center font-black text-xs">
              BT
            </div>
            <div>
              <div className="font-extrabold text-sm tracking-tight text-white">BOOM TEAM</div>
              <div className="text-[11px] text-zinc-400 font-medium">
                {tx("Workforce Console", "团队管理控制台", "團隊管理控制台")}
              </div>
            </div>
          </Link>

          <nav className="p-3 space-y-5">
            {!session && !simulatorActive ? (
              <div className="space-y-1">
                <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  {tx("Get Started", "开始使用", "開始使用")}
                </div>
                {renderLinks([
                  { href: "/", label: tx("Overview Home", "首页介绍", "首頁介紹"), icon: Home },
                  { href: "/login", label: tx("Create / Sign In", "创建 / 登录账号", "建立 / 登入帳號"), icon: LogIn },
                  { href: "/download", label: tx("Download Desktop App", "下载电脑客户端", "下載電腦客戶端"), icon: Download },
                  { href: "/glossary", label: tx("Glossary & Guide", "名词与图表说明", "名詞與圖表說明"), icon: BookOpen },
                ])}
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void enterDemoMode().then(() => router.push("/dashboard"));
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-[#FF6600] hover:bg-zinc-900 transition-colors"
                >
                  <Play className="w-4 h-4 shrink-0" />
                  <span>{tx("View Sample Demo", "查看演示示例", "檢視範例展示")}</span>
                </button>
              </div>
            ) : !analyticsUnlocked ? (
              <>
                <div className="space-y-1">
                  <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#FF6600]">
                    {tx("Workspace Setup", "完成公司设置", "完成公司設定")}
                  </div>
                  {renderLinks(setupItems)}
                  {renderLinks([
                    { href: "/glossary", label: tx("Glossary & Guide", "名词与图表说明", "名詞與圖表說明"), icon: BookOpen },
                  ])}
                </div>

                <div className="px-3 py-3 rounded-xl bg-zinc-900/70 border border-zinc-800 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-zinc-300">
                    <Lock className="w-3.5 h-3.5 text-[#FF6600]" />
                    {tx("Analytics Locked", "看板数据暂未开启", "看板資料暫未開啟")}
                  </div>
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    {tx(
                      "Finish setup steps above to unlock real-time dashboards, timelines, and attendance reports.",
                      "请先完成上方设置步骤，完成后即可解锁实时看板、时间轴和考勤统计。",
                      "請先完成上方設定步驟，完成後即可解鎖即時看板、時間軸與考勤統計。"
                    )}
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    {tx("Monitoring & Analytics", "效率监控与分析", "效率監控與分析")}
                  </div>
                  {renderLinks(monitoringItems)}
                </div>

                <div className="space-y-1">
                  <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    {tx("Manage & Setup", "团队管理与设置", "團隊管理與設定")}
                  </div>
                  {renderLinks(orgItems)}
                  {renderLinks([
                    { href: "/glossary", label: tx("Glossary & Guide", "名词与图表说明", "名詞與圖表說明"), icon: BookOpen },
                  ])}
                </div>
              </>
            )}
          </nav>
        </div>

        <div className="border-t border-zinc-800">
          {session && (
            <Link
              href="/billing"
              className={`block px-4 py-2.5 text-[11px] font-bold border-b border-zinc-800 ${
                trial.trialExpired
                  ? "bg-rose-950/70 text-rose-300"
                  : trial.isPaid
                    ? "bg-emerald-950/50 text-emerald-300"
                    : "bg-zinc-900 text-[#FF6600]"
              }`}
            >
              {trial.isPaid
                ? `${trial.planLabel.toUpperCase()} · ${trial.maxSeats} seats`
                : trial.trialExpired
                  ? tx("Trial Ended · Upgrade via Gumroad →", "试用已结束 · 去 Gumroad 订阅 →", "試用已結束 · 去 Gumroad 訂閱 →")
                  : tx(
                      `Free Trial: ${trial.daysLeft}d ${trial.hoursLeft}h left`,
                      `免费试用剩余：${trial.daysLeft}天${trial.hoursLeft}小时`,
                      `免費試用剩餘：${trial.daysLeft}天${trial.hoursLeft}小時`
                    )}
            </Link>
          )}
          <div className="p-4 text-xs text-zinc-400 space-y-2.5">
            <Link href={session ? "/team" : "/login"} className="block hover:text-white">
              <div className="flex items-center gap-1.5 font-semibold text-white mb-0.5">
                <Shield className="w-3.5 h-3.5 text-[#FF6600]" />
                {session ? session.currentUser.displayName : tx("Not Signed In", "未登录", "未登入")}
              </div>
              <div className="truncate">
                {session
                  ? `${session.orgName} · ID: ${session.inviteCode}`
                  : tx("Create Company or Sign In", "创建公司或登录", "建立公司或登入")}
              </div>
            </Link>
            {session ? (
              <button
                type="button"
                onClick={() => {
                  void signOutWorkspace().then(() => router.push("/login?mode=login"));
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-200 hover:border-[#FF6600] hover:text-white"
              >
                <LogOut className="w-3.5 h-3.5 text-[#FF6600]" />
                {tx("Sign Out / Switch Account", "退出登录 / 切换账号", "登出 / 切換帳號")}
              </button>
            ) : (
              <Link
                href="/login?mode=login"
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#e55b00]"
              >
                <LogIn className="w-3.5 h-3.5" />
                {tx("Sign In", "登录账号", "登入帳號")}
              </Link>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <TopFilterBar />
        <main className="flex-1 p-3 sm:p-6 pb-20 lg:pb-6 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>

      {/* Mobile Bottom Quick Nav (iPhone-friendly 44px+ tap targets) */}
      {(session || simulatorActive) && (
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-[#E4E4E7] grid grid-cols-4 h-16 px-1">
          {[
            { href: "/dashboard", label: tx("Pulse", "看板", "看板"), icon: Activity },
            { href: "/timeline", label: tx("Timeline", "轨迹", "軌跡"), icon: Clock },
            { href: "/team", label: tx("Team", "员工", "員工"), icon: Users },
            { href: "/billing", label: tx("Plan", "订阅", "訂閱"), icon: CreditCard },
          ].map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                  active ? "text-[#FF6600]" : "text-zinc-500"
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
