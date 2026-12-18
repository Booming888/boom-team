"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Home,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Play,
  Rocket,
  Settings,
  Shield,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { AiSummaryChatbot } from "./AiSummaryChatbot";
import { BrandLogo } from "./BrandLogo";
import { CommandPalette } from "./CommandPalette";
import { TopFilterBar } from "./TopFilterBar";
import { buildGumroadCheckoutUrl } from "@/lib/db";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { getTrialStatus, GUMROAD_CHECKOUT_URL } from "@/lib/subscription";
import { ThemeToggle } from "@/lib/theme";
import { useWorkspace } from "@/lib/workspaceContext";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPaths?: string[];
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { tx } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Close mobile drawer on route change or Escape key, and lock background scroll while open
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);
  const {
    session,
    realSession,
    members,
    simulatorActive,
    analyticsUnlocked,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    enterDemoMode,
    exitDemoMode,
    signOutWorkspace,
  } = useWorkspace();
  const trial = getTrialStatus(session, simulatorActive);
  const bannerSeatCount = Math.max(
    1,
    session?.expectedSeats ?? 0,
    members.filter((m) => m.role !== "owner" || Boolean(m.deviceId)).length || 5
  );
  const bannerGumroadUrl = buildGumroadCheckoutUrl({
    productUrl: GUMROAD_CHECKOUT_URL,
    quantity: bannerSeatCount,
    email: session?.currentUser?.email,
    workspaceId: session?.orgId,
  });

  // Clean 5-destination information architecture (preserving 100% of existing routes)
  const coreItems: NavItem[] = [
    {
      href: "/dashboard",
      label: tx("Team Overview", "团队总览", "團隊總覽"),
      icon: Activity,
      matchPaths: ["/dashboard", "/employee"],
    },
    {
      href: "/timeline",
      label: tx("Activity & Reports", "工时轨迹与截图", "工時軌跡與截圖"),
      icon: Clock,
      matchPaths: ["/timeline", "/timesheets", "/screenshots"],
    },
    {
      href: "/team",
      label: tx("Team, Projects & Setup", "员工、项目与安装", "員工、專案與安裝"),
      icon: Users,
      matchPaths: ["/team", "/projects", "/onboarding", "/download"],
    },
    {
      href: "/settings",
      label: tx("Rules & AI", "效率规则与 AI", "效率規則與 AI"),
      icon: Settings,
      matchPaths: ["/settings"],
    },
    {
      href: "/billing",
      label: tx("Plan & Billing", "订阅与 7 天试用", "訂閱與 7 天試用"),
      icon: CreditCard,
      matchPaths: ["/billing"],
    },
  ];

  const setupItems: NavItem[] = [
    { href: "/onboarding", label: tx("1. Setup & Download App", "1. 设置与下载客户端", "1. 設定與下載客戶端"), icon: Rocket, matchPaths: ["/onboarding", "/download"] },
    { href: "/team", label: tx("2. Employees & IDs", "2. 员工与编号", "2. 員工與編號"), icon: Users, matchPaths: ["/team", "/projects"] },
    { href: "/billing", label: tx("3. 7-Day Free Trial", "3. 7 天免费试用", "3. 7 天免費試用"), icon: CreditCard, matchPaths: ["/billing"] },
  ];

  function renderLinks(items: NavItem[]) {
    return items.map((item) => {
      const Icon = item.icon;
      const active = item.matchPaths
        ? item.matchPaths.includes(pathname)
        : pathname === item.href;
      return (
        <Link
          key={item.href}
          href={item.href}
          title={sidebarCollapsed ? item.label : undefined}
          aria-current={active ? "page" : undefined}
          onClick={() => setMobileOpen(false)}
          className={`relative flex items-center min-h-[44px] lg:min-h-[38px] ${
            sidebarCollapsed ? "lg:justify-center lg:px-2" : "px-3.5"
          } gap-3 py-2 rounded-[8px] text-[13px] font-medium transition-colors ${
            active
              ? "bg-[#202020] text-white font-semibold"
              : "text-[#A3A3A3] hover:bg-[#181818] hover:text-white"
          }`}
        >
          {active && (
            <span
              aria-hidden="true"
              className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#FF4D00]"
            />
          )}
          <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#FF4D00]" : ""}`} />
          <span className={`truncate ${sidebarCollapsed ? "lg:hidden" : ""}`}>{item.label}</span>
        </Link>
      );
    });
  }

  const showTopBanner = simulatorActive || Boolean(session && !trial.isPaid);
  const hideUtilityTopBar = pathname === "/login" && !session && !simulatorActive;

  return (
    <div className="min-h-dvh-safe flex flex-col bg-[#F7F7F5] dark:bg-[#111111] text-[#111111] dark:text-white">
      {/* Conditional Top Status Banner (Isolated Demo Mode OR Trial Status) */}
      {showTopBanner && (
        <div
          data-testid="top-status-banner"
          className={`pt-safe min-h-[40px] px-4 py-2 text-xs font-semibold flex items-center justify-between gap-2.5 flex-wrap no-print border-b ${
            simulatorActive
              ? "bg-[#FEF3C7] text-[#92400E] border-amber-200"
              : trial.trialExpired
                ? "bg-[#FEE2E2] text-rose-900 border-rose-200"
                : "bg-[#FEF3C7] text-[#92400E] border-amber-200"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#FF6600]" />
            <span className="line-clamp-2 sm:truncate">
              {simulatorActive
                ? realSession
                  ? tx(
                      `Isolated Sales Demo Active — Your real workspace (${realSession.orgName}) is safely untouched.`,
                      `隔离演示模式已开启 — 您的真实公司数据（${realSession.orgName}）完好无损。`,
                      `隔離展示模式已開啟 — 您的真實公司資料（${realSession.orgName}）完好無損。`
                    )
                  : tx(
                      "Isolated Sales Demo Mode — Explore live analytics safely with sample data.",
                      "隔离演示模式 — 正在使用虚拟团队数据安全体验完整功能。",
                      "隔離展示模式 — 正在使用虛擬團隊資料安全體驗完整功能。"
                    )
                : trial.trialExpired
                  ? tx(
                      "Your 7-day free trial has ended — subscribe via Gumroad to keep live monitoring active.",
                      "您的 7 天免费试用已结束 — 请通过 Gumroad 订阅以恢复实时监控。",
                      "您的 7 天免費試用已結束 — 請透過 Gumroad 訂閱以恢復即時監控。"
                    )
                  : tx(
                      `7-Day Free Trial Active · ${trial.daysLeft}d ${trial.hoursLeft}h remaining before Day 8 billing.`,
                      `7 天免费试用进行中 · 距离第 8 天计费还剩 ${trial.daysLeft} 天 ${trial.hoursLeft} 小时。`,
                      `7 天免費試用進行中 · 距離第 8 天計費還剩 ${trial.daysLeft} 天 ${trial.hoursLeft} 小時。`
                    )}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {simulatorActive ? (
              <button
                type="button"
                data-testid="banner-exit-demo-btn"
                onClick={() => void exitDemoMode().then(() => { if (!realSession) router.push("/login?mode=create"); })}
                className="min-h-[44px] sm:min-h-[30px] inline-flex items-center px-3 py-1.5 sm:py-1 rounded-lg bg-[#09090B] text-white text-xs sm:text-[11px] font-bold hover:bg-zinc-800"
              >
                {realSession
                  ? tx("Return to Real Workspace", "返回真实公司看板", "返回真實公司看板")
                  : tx("Exit Demo & Create Company", "退出演示并创建公司", "退出展示並建立公司")}
              </button>
            ) : (
              <>
                <a
                  href={bannerGumroadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="banner-gumroad-cta"
                  className="min-h-[44px] sm:min-h-[30px] inline-flex items-center px-3 py-1.5 sm:py-1 rounded-lg bg-[#09090B] text-white text-xs sm:text-[11px] font-bold hover:bg-zinc-800"
                >
                  {tx(`Upgrade (${bannerSeatCount} Seats)`, `升级订阅 (${bannerSeatCount}席位)`, `升級訂閱 (${bannerSeatCount}席位)`)}
                </a>
                <Link
                  href="/billing"
                  className="min-h-[44px] sm:min-h-[30px] inline-flex items-center px-3 py-1.5 sm:py-1 rounded-lg bg-[#FF6600] text-white text-xs sm:text-[11px] font-bold hover:bg-[#E55A00]"
                >
                  {tx("Manage Billing →", "管理订阅 →", "管理訂閱 →")}
                </Link>
              </>
            )}
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row min-w-0">
        {/* Mobile Sticky Top Header (Single Consolidated Navigation Affordance + >=44pt Hit Targets) */}
        <header
          className={`lg:hidden sticky top-0 z-30 ${
            showTopBanner ? "" : "pt-safe"
          } min-h-[56px] px-3.5 sm:px-4 py-1.5 bg-[#111111] text-white border-b border-[#262626] flex items-center justify-between gap-2 no-print`}
        >
          <Link href="/" className="min-h-[44px] inline-flex items-center gap-2 min-w-0 pr-1">
            <BrandLogo iconSize={28} compact tone="dark-bg" />
          </Link>
          <div className="flex items-center gap-1.5 shrink-0">
            <ThemeToggle darkSurface />
            <LanguageSwitcher dark />
            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="w-11 h-11 rounded-[10px] bg-[#181818] border border-[#303030] grid place-items-center text-white shrink-0"
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </header>

        {/* Mobile Drawer Backdrop */}
        {mobileOpen && (
          <div
            className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
        )}

        {/* Collapsible Left Navigation Rail (244px expanded / 72px compact icon rail; Safe-Area Full-Height Mobile Drawer) */}
        <aside
          data-testid="app-sidebar"
          className={`${
            sidebarCollapsed ? "lg:w-[72px]" : "lg:w-[244px]"
          } w-[272px] max-w-[84vw] shrink-0 bg-[#111111] text-white border-r border-[#262626] flex flex-col justify-between fixed lg:sticky top-0 h-dvh-safe pt-safe pb-safe z-50 lg:z-30 transition-transform duration-200 overflow-y-auto overscroll-contain no-print ${
            mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
          }`}
        >
          <div>
            <div className="min-h-[64px] px-4 flex items-center justify-between gap-2 border-b border-[#262626]">
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                className={`min-h-[44px] flex items-center min-w-0 hover:opacity-95 transition-opacity ${
                  sidebarCollapsed ? "lg:justify-center" : ""
                }`}
              >
                <BrandLogo
                  iconSize={30}
                  showWordmark={!sidebarCollapsed}
                  showSubtitle={!sidebarCollapsed}
                  subtitle="Make Every Hour Count."
                  tone="dark-bg"
                />
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation drawer"
                className="lg:hidden w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-800 grid place-items-center text-zinc-300 hover:text-white shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
              <button
                type="button"
                data-testid="sidebar-collapse-btn"
                onClick={toggleSidebarCollapsed}
                className="hidden lg:grid w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 place-items-center text-zinc-300 hover:text-white hover:border-zinc-700 shrink-0"
                title={sidebarCollapsed ? tx("Expand sidebar", "展开侧边栏", "展開側邊欄") : tx("Collapse sidebar", "折叠侧边栏", "摺疊側邊欄")}
                aria-label="Toggle Sidebar Width"
              >
                {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>
            </div>

            <nav className="p-3 space-y-4">
              {!session && !simulatorActive ? (
                <div className="space-y-2">
                  <div className={`px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                    {tx("Get Started", "开始使用", "開始使用")}
                  </div>
                  {renderLinks([
                    { href: "/", label: tx("Overview Home", "产品首页", "產品首頁"), icon: Home },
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
                    title={sidebarCollapsed ? tx("View Sample Demo", "查看演示示例", "檢視範例展示") : undefined}
                    className={`w-full min-h-[44px] lg:min-h-[40px] flex items-center ${
                      sidebarCollapsed ? "lg:justify-center lg:px-2" : "px-3.5"
                    } gap-3 py-2.5 rounded-xl text-[13px] font-semibold text-[#FF6600] hover:bg-zinc-900 transition-colors`}
                  >
                    <Play className="w-4 h-4 shrink-0" />
                    <span className={`truncate ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                      {tx("View Sample Demo", "查看演示示例", "檢視範例展示")}
                    </span>
                  </button>
                </div>
              ) : !analyticsUnlocked ? (
                <>
                  <div className="space-y-2">
                    <div className={`px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#FF6600] ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                      {tx("Quick Setup", "快速引导设置", "快速引導設定")}
                    </div>
                    {renderLinks(setupItems)}
                    {renderLinks([
                      { href: "/glossary", label: tx("Glossary & Guide", "名词与图表说明", "名詞與圖表說明"), icon: BookOpen },
                    ])}
                  </div>

                  {!sidebarCollapsed && (
                    <div className="px-3.5 py-3 rounded-xl bg-zinc-900/80 border border-zinc-800 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-zinc-200">
                        <Lock className="w-3.5 h-3.5 text-[#FF6600]" />
                        {tx("Analytics Locked", "看板数据暂未开启", "看板資料暫未開啟")}
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        {tx(
                          "Finish setup steps above to unlock real-time dashboards, timelines, and reports.",
                          "请先完成上方设置步骤，完成后即可解锁实时看板、时间轴和报表。",
                          "請先完成上方設定步驟，完成後即可解鎖即時看板、時間軸與報表。"
                        )}
                      </p>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-2">
                  <div className={`px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                    {tx("Workspace", "管理工作台", "管理工作台")}
                  </div>
                  {renderLinks(coreItems)}

                  <div className="pt-3 mt-3 border-t border-zinc-800/80 space-y-2">
                    {renderLinks([
                      { href: "/glossary", label: tx("Glossary & Help", "名词与帮助文档", "名詞與幫助文件"), icon: BookOpen },
                      ...(session?.currentUser?.isSuperAdmin
                        ? [{ href: "/admin", label: tx("Super Admin", "超级管理后台", "超級管理後台"), icon: Shield }]
                        : []),
                    ])}
                    {!simulatorActive && (
                      <button
                        type="button"
                        data-testid="sidebar-sales-demo-btn"
                        title={tx("Safe Isolated Sales Demo", "隔离演示模式（不污染真实数据）", "隔離展示模式（不污染真實資料）")}
                        onClick={() => {
                          setMobileOpen(false);
                          void enterDemoMode().then(() => router.push("/dashboard"));
                        }}
                        className={`w-full min-h-[44px] lg:min-h-[40px] flex items-center ${
                          sidebarCollapsed ? "lg:justify-center lg:px-2" : "px-3.5"
                        } gap-3 py-2 rounded-xl text-[12px] font-semibold text-amber-300 hover:bg-zinc-900 transition-colors`}
                      >
                        <Play className="w-4 h-4 shrink-0" />
                        <span className={`truncate ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                          {tx("Live Sales Demo", "安全体验演示数据", "安全體驗展示資料")}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </nav>
          </div>

          <div className="border-t border-zinc-800/80">
            {session && !sidebarCollapsed && (
              <Link
                href="/billing"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center min-h-[44px] px-4 py-2.5 text-[11px] font-bold border-b border-zinc-800/80 tabular-nums ${
                  trial.trialExpired
                    ? "bg-rose-950/70 text-rose-300"
                    : trial.isPaid
                      ? "bg-emerald-950/50 text-emerald-300"
                      : "bg-zinc-900/90 text-[#FF6600]"
                }`}
              >
                {trial.isPaid
                  ? `${trial.planLabel.toUpperCase()} · ${trial.maxSeats} seats`
                  : trial.trialExpired
                    ? tx("Trial Ended · Subscribe →", "试用已结束 · 去订阅 →", "試用已結束 · 去訂閱 →")
                    : tx(
                        `7-Day Free Trial: ${trial.daysLeft}d ${trial.hoursLeft}h left`,
                        `7天免费试用剩余：${trial.daysLeft}天${trial.hoursLeft}小时`,
                        `7天免費試用剩餘：${trial.daysLeft}天${trial.hoursLeft}小時`
                      )}
              </Link>
            )}
            <div className={`p-3.5 text-xs text-zinc-400 space-y-2.5 ${sidebarCollapsed ? "lg:flex lg:flex-col lg:items-center" : ""}`}>
              <Link
                href={session ? "/team" : "/login"}
                onClick={() => setMobileOpen(false)}
                title={session ? `${session.currentUser.displayName} (${session.orgName})` : "Sign In"}
                className="flex flex-col justify-center min-h-[44px] hover:text-white min-w-0"
              >
                <div className={`flex items-center gap-1.5 font-semibold text-white mb-0.5 ${sidebarCollapsed ? "lg:justify-center" : ""}`}>
                  <Shield className="w-3.5 h-3.5 text-[#FF6600] shrink-0" />
                  <span className={`truncate ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                    {session ? session.currentUser.displayName : tx("Not Signed In", "未登录", "未登入")}
                  </span>
                </div>
                <div className={`truncate ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                  {session
                    ? `${session.orgName} · ID: ${session.inviteCode}`
                    : tx("Create Company or Sign In", "创建公司或登录", "建立公司或登入")}
                </div>
              </Link>
              {simulatorActive ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void exitDemoMode().then(() => {
                      if (!realSession) router.push("/login?mode=create");
                    });
                  }}
                  title={tx("Exit Demo", "退出演示", "退出展示")}
                  className="w-full min-h-[44px] lg:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 border border-amber-500/40 text-xs font-semibold text-amber-200 hover:border-[#FF6600] hover:text-white transition-colors"
                >
                  <LogOut className="w-4 h-4 text-[#FF6600] shrink-0" />
                  <span className={sidebarCollapsed ? "lg:hidden" : ""}>
                    {realSession ? tx("Exit Demo", "返回真实工作区", "返回真實工作區") : tx("Exit Demo", "退出演示", "退出展示")}
                  </span>
                </button>
              ) : session ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    void signOutWorkspace().then(() => router.push("/login?mode=login"));
                  }}
                  title={tx("Sign Out", "退出登录", "登出")}
                  className="w-full min-h-[44px] lg:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-200 hover:border-[#FF6600] hover:text-white transition-colors"
                >
                  <LogOut className="w-4 h-4 text-[#FF6600] shrink-0" />
                  <span className={sidebarCollapsed ? "lg:hidden" : ""}>{tx("Sign Out", "退出登录", "登出")}</span>
                </button>
              ) : (
                <Link
                  href="/login?mode=login"
                  onClick={() => setMobileOpen(false)}
                  title={tx("Sign In", "登录账号", "登入帳號")}
                  className="w-full min-h-[44px] lg:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#e55b00]"
                >
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span className={sidebarCollapsed ? "lg:hidden" : ""}>{tx("Sign In", "登录账号", "登入帳號")}</span>
                </Link>
              )}
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="flex-1 min-w-0 flex flex-col">
          {!hideUtilityTopBar && <TopFilterBar />}
          <main className="flex-1 p-3.5 sm:p-6 pb-safe-main max-w-[1440px] w-full mx-auto min-w-0">
            {children}
          </main>
        </div>

        {/* Mobile Bottom Thumb-Zone Navigation (5 Core Destinations <= 5 HIG/MD3 Limit + Safe-Area Inset) */}
        {(session || simulatorActive) && (
          <nav
            aria-label="Mobile Primary Navigation"
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#E5E7EB] pb-safe no-print"
          >
            <div className="grid grid-cols-5 gap-1 min-h-[60px] px-1.5 py-1">
              {[
                { href: "/dashboard", label: tx("Overview", "总览", "總覽"), icon: Activity, matches: ["/dashboard", "/employee"] },
                { href: "/timeline", label: tx("Reports", "报表", "報表"), icon: Clock, matches: ["/timeline", "/timesheets", "/screenshots"] },
                { href: "/team", label: tx("Team", "团队", "團隊"), icon: Users, matches: ["/team", "/projects", "/onboarding", "/download"] },
                { href: "/settings", label: tx("Rules", "规则", "規則"), icon: Settings, matches: ["/settings"] },
                { href: "/billing", label: tx("Billing", "订阅", "訂閱"), icon: CreditCard, matches: ["/billing"] },
              ].map((item) => {
                const Icon = item.icon;
                const active = item.matches.includes(pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`min-h-[48px] min-w-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
                      active ? "text-[#FF6600] bg-[#FFF3EB]/70" : "text-zinc-600 hover:text-[#09090B]"
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="truncate max-w-full px-0.5">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        )}
      </div>

      <CommandPalette />
      <AiSummaryChatbot />
    </div>
  );
}
