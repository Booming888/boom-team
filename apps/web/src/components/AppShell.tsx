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
} from "lucide-react";
import { TopFilterBar } from "./TopFilterBar";
import { useI18n } from "@/lib/i18n";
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
  const { session, simulatorActive, analyticsUnlocked, enterDemoMode } = useWorkspace();

  const monitoringItems: NavItem[] = [
    { href: "/dashboard", label: tx("Real-Time Team", "实时团队看板", "即時團隊看板"), icon: Activity },
    { href: "/timeline", label: tx("Daily Timelines", "24小时轨迹", "24小時軌跡"), icon: Clock },
    { href: "/timesheets", label: tx("Timesheets & Attendance", "考勤与工时表", "考勤與工時表"), icon: CalendarCheck },
    { href: "/screenshots", label: tx("Screenshots", "截图凭据库", "截圖憑證庫"), icon: Camera },
  ];

  const orgItems: NavItem[] = [
    { href: "/projects", label: tx("Projects & Tasks", "项目与任务", "專案與任務"), icon: FolderKanban },
    { href: "/team", label: tx("Team & Employees", "团队与账号", "團隊與帳號"), icon: Users },
    { href: "/settings", label: tx("Settings & AI Rules", "规则与 AI 分类", "規則與 AI 分類"), icon: Settings },
  ];

  const setupItems: NavItem[] = [
    { href: "/onboarding", label: tx("1. Setup Checklist", "1. 引导设置步骤", "1. 引導設定步驟"), icon: Rocket },
    { href: "/team", label: tx("2. Company & Employees", "2. 公司与员工编号", "2. 公司與員工編號"), icon: Users },
    { href: "/download", label: tx("3. Install Desktop App", "3. 安装桌面软件", "3. 安裝桌面軟件"), icon: Download },
    { href: "/settings", label: tx("4. Tracking Rules", "4. 追踪与分类规则", "4. 追蹤與分類規則"), icon: Settings },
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
    <div className="min-h-screen flex bg-[#FAFAFA] text-[#09090B]">
      {/* Mobile Sidebar Drawer Toggle */}
      <button
        type="button"
        onClick={() => setMobileOpen(!mobileOpen)}
        className="lg:hidden fixed bottom-4 right-4 z-40 p-3 rounded-full bg-[#FF6600] text-white shadow-lg"
        aria-label="Toggle Navigation"
      >
        {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
      </button>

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
                    {tx("Organization", "团队与分类管理", "團隊與分類管理")}
                  </div>
                  {renderLinks(orgItems)}
                </div>

                <div className="space-y-1">
                  <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    {tx("Rollout & Help", "安装与说明手册", "安裝與說明手冊")}
                  </div>
                  {renderLinks([
                    { href: "/onboarding", label: tx("Setup Checklist", "设置向导", "設定精靈"), icon: Rocket },
                    { href: "/download", label: tx("Download Desktop App", "下载电脑客户端", "下載電腦客戶端"), icon: Download },
                    { href: "/glossary", label: tx("Glossary & Guide", "名词与图表说明", "名詞與圖表說明"), icon: BookOpen },
                  ])}
                </div>
              </>
            )}
          </nav>
        </div>

        <Link
          href={session ? "/team" : "/login"}
          className="p-4 border-t border-zinc-800 text-xs text-zinc-400 hover:bg-zinc-900 block"
        >
          <div className="flex items-center gap-1.5 font-semibold text-white mb-1">
            <Shield className="w-3.5 h-3.5 text-[#FF6600]" />
            {session ? session.currentUser.displayName : tx("Not Signed In", "未登录", "未登入")}
          </div>
          <div className="truncate">
            {session
              ? `${session.orgName} · ID: ${session.inviteCode}`
              : tx("Create Company or Sign In", "创建公司或登录", "建立公司或登入")}
          </div>
        </Link>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <TopFilterBar />
        <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
