"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Laptop,
  Lock,
  Menu,
  Monitor,
  Play,
  ShieldCheck,
  Users,
  Video,
  X,
} from "lucide-react";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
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
    <div className="min-h-dvh-safe bg-[#FFFFFF] text-[#09090B]">
      {/* Dynamically Responsive Sticky Header */}
      <header className="sticky top-0 z-30 pt-safe bg-[#09090B] text-white border-b-2 border-[#FF6600]">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 min-h-[64px] py-1.5 flex items-center justify-between gap-2 sm:gap-3">
          <Link href="/" className="min-h-[44px] inline-flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#FF6600] text-white grid place-items-center font-black text-xs tracking-tighter shrink-0">
              BT
            </div>
            <span className="font-extrabold text-sm sm:text-base tracking-tight truncate">
              BOOM TEAM
            </span>
          </Link>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-zinc-300">
            <a href="#story" className="min-h-[44px] inline-flex items-center hover:text-white whitespace-nowrap">
              {tx("Why BOOM TEAM", "为什么选择我们", "為什麼選擇我們")}
            </a>
            <a href="#roles" className="min-h-[44px] inline-flex items-center hover:text-white whitespace-nowrap">
              {tx("How Setup Works", "使用流程", "使用流程")}
            </a>
            <a href="#features" className="min-h-[44px] inline-flex items-center hover:text-white whitespace-nowrap">
              {tx("Features", "核心功能", "核心功能")}
            </a>
            <Link href="/glossary" className="min-h-[44px] inline-flex items-center hover:text-white whitespace-nowrap">
              {tx("Glossary", "名词与图表说明", "名詞與圖表說明")}
            </Link>
          </nav>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <LanguageSwitcher dark />

            <div className="hidden sm:flex items-center gap-2">
              {session ? (
                <Link
                  href={analyticsUnlocked ? "/dashboard" : "/onboarding"}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00] whitespace-nowrap"
                >
                  {tx(`Open ${session.orgName}`, `进入 ${session.orgName}`, `進入 ${session.orgName}`)}{" "}
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              ) : (
                <>
                  <Link
                    href="/login?mode=login"
                    className="inline-flex items-center min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
                  >
                    {tx("Sign In", "登录", "登入")}
                  </Link>
                  <Link
                    href="/login?mode=create"
                    data-testid="hero-start-btn"
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00] whitespace-nowrap"
                  >
                    {tx("Start Free Account", "免费创建公司账号", "免費建立公司帳號")}{" "}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden w-11 h-11 rounded-xl border border-zinc-700 bg-zinc-900 grid place-items-center text-zinc-200 hover:bg-zinc-800 shrink-0"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Dynamic Mobile/Tablet Dropdown Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-zinc-950 border-t border-zinc-800 px-4 py-4 space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2 text-zinc-200 font-medium">
              <a href="#story" onClick={() => setMobileMenuOpen(false)} className="min-h-[44px] flex items-center px-3 py-2 rounded-xl hover:bg-zinc-900">
                {tx("Why BOOM TEAM", "为什么选择我们", "為什麼選擇我們")}
              </a>
              <a href="#roles" onClick={() => setMobileMenuOpen(false)} className="min-h-[44px] flex items-center px-3 py-2 rounded-xl hover:bg-zinc-900">
                {tx("How Setup Works", "使用流程", "使用流程")}
              </a>
              <a href="#features" onClick={() => setMobileMenuOpen(false)} className="min-h-[44px] flex items-center px-3 py-2 rounded-xl hover:bg-zinc-900">
                {tx("Features", "核心功能", "核心功能")}
              </a>
              <Link href="/glossary" onClick={() => setMobileMenuOpen(false)} className="min-h-[44px] flex items-center px-3 py-2 rounded-xl hover:bg-zinc-900">
                {tx("Glossary", "名词说明", "名詞說明")}
              </Link>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-zinc-800">
              {session ? (
                <Link
                  href={analyticsUnlocked ? "/dashboard" : "/onboarding"}
                  className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#FF6600] text-white text-xs font-bold"
                >
                  {tx(`Open ${session.orgName}`, `进入 ${session.orgName}`, `進入 ${session.orgName}`)}
                </Link>
              ) : (
                <>
                  <Link
                    href="/login?mode=create"
                    className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#FF6600] text-white text-xs font-bold"
                  >
                    {tx("Start Free Company Account", "免费创建公司账号", "免費建立公司帳號")}
                  </Link>
                  <Link
                    href="/login?mode=login"
                    className="w-full min-h-[44px] inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-zinc-700 text-zinc-200 text-xs font-semibold"
                  >
                    {tx("Sign In", "登录已有账号", "登入已有帳號")}
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Hero Section with Plain-Language Storytelling & Animated Visual Flow */}
      <section className="relative overflow-hidden bg-[#09090B] text-white pt-14 pb-18 px-4 sm:px-6 border-b border-zinc-800">
        <div className="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#FF6600]/15 blur-3xl animate-pulse" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 w-96 h-96 rounded-full bg-[#FF6600]/10 blur-3xl animate-pulse" />

        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center relative z-10 py-4">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-xs font-bold text-[#FF6600]">
              <span>WORK INTELLIGENCE BY BOOM TECH · FREE 7-DAY TRIAL</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-[1.1]">
              {tx(
                "See what your team actually worked on today ",
                "清晰掌握团队每天的电脑工作进度 ",
                "清晰掌握團隊每天的電腦工作進度 "
              )}
              <span className="text-[#FF6600]">
                {tx("at a single glance.", "效率一目了然。", "效率一目了然。")}
              </span>
            </h1>

            <p className="text-sm sm:text-base text-zinc-300 leading-relaxed max-w-xl">
              {tx(
                "Set up your company workspace in one minute, assign each employee a simple ID (no company email needed), and view live work status, daily timelines, distraction alerts, and attendance from your computer or phone.",
                "一分钟创建您的公司账号，给每位员工分配简单编号（无需企业邮箱也能用）。打开电脑或手机浏览器，即可随时查看实时在岗状态、全天时间轴、摸鱼预警与考勤报表。",
                "一分鐘建立您的公司帳號，為每位員工分配簡單編號（無需企業信箱也能用）。打開電腦或手機瀏覽器，即可隨時檢視即時在崗狀態、全天時間軸、分心預警與考勤報表。"
              )}
            </p>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <Link
                href="/login?mode=create"
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#FF6600] text-white text-sm font-bold shadow-lg hover:bg-[#E55A00] transition-colors"
              >
                {tx("Start Free Company Account", "免费创建公司账号", "免費建立公司帳號")}{" "}
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
              <button
                type="button"
                onClick={() => void handlePreviewDemo()}
                data-testid="landing-try-demo"
                className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-sm font-semibold hover:border-[#FF6600] transition-colors"
              >
                <Play className="w-4 h-4 text-[#FF6600] shrink-0" />
                {tx("View Sample Demo", "查看演示示例", "檢視範例展示")}
              </button>
            </div>

            <div className="pt-2 flex items-center gap-5 text-xs text-zinc-400 flex-wrap">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#FF6600]" />
                {tx("Company ID + Employee ID Pairing", "公司 ID + 员工编号快速配对", "公司 ID + 員工編號快速配對")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#FF6600]" />
                {tx("Mobile & Desktop Ready", "手机与电脑浏览器通用", "手機與電腦瀏覽器通用")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#FF6600]" />
                {tx("Windows & macOS Apps", "支持 Windows 与 macOS", "支援 Windows 與 macOS")}
              </span>
            </div>
          </div>

          {/* Visual Animated Overview Card */}
          <div className="lg:col-span-6">
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-6 space-y-5 shadow-2xl">
              <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                <span>{tx("LIVE WORKFLOW OVERVIEW", "实时数据同步示意图", "即時資料同步示意圖")}</span>
                <span className="text-[#FF6600] font-bold">● BOOM TEAM</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
                <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-2.5 animate-float">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <Laptop className="w-4 h-4 text-[#FF6600]" />
                    {tx("Employee PCs", "员工电脑端", "員工電腦端")}
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between bg-zinc-900 px-2 py-1 rounded">
                      <span className="text-zinc-300">EMP-001</span>
                      <span className="text-emerald-400 font-bold">{tx("Working", "工作中", "工作中")}</span>
                    </div>
                    <div className="flex items-center justify-between bg-zinc-900 px-2 py-1 rounded">
                      <span className="text-zinc-300">EMP-002</span>
                      <span className="text-sky-400 font-bold">{tx("Meeting", "开会中", "開會中")}</span>
                    </div>
                    <div className="flex items-center justify-between bg-zinc-900 px-2 py-1 rounded">
                      <span className="text-zinc-300">EMP-003</span>
                      <span className="text-amber-400 font-bold">{tx("Break / Idle", "休息空闲", "休息閒置")}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center py-2">
                  <div className="relative flex items-center justify-center">
                    <span className="absolute w-10 h-10 rounded-full bg-[#FF6600]/30 animate-ping-soft" />
                    <div className="w-9 h-9 rounded-full bg-[#FF6600] text-white grid place-items-center font-black text-xs z-10">
                      SYNC
                    </div>
                  </div>
                  <svg viewBox="0 0 120 24" className="w-full h-6 mt-2">
                    <line
                      x1="4"
                      y1="12"
                      x2="116"
                      y2="12"
                      stroke="#FF6600"
                      strokeWidth="2.5"
                      className="animate-dash"
                    />
                  </svg>
                  <span className="text-[10px] font-mono text-zinc-400 text-center">
                    {tx("Private Encrypted Sync", "私密直连同步至老板控制台", "私密直連同步至老闆控制台")}
                  </span>
                </div>

                <div className="bg-white text-[#09090B] rounded-xl p-4 space-y-2.5 animate-float">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Monitor className="w-4 h-4 text-[#FF6600]" />
                    {tx("Manager View", "管理者仪表盘", "管理者儀表板")}
                  </div>
                  <div className="text-[11px] text-zinc-600 space-y-1.5">
                    <div className="flex justify-between font-semibold">
                      <span>{tx("Team Focus", "团队高效率", "團隊高效比")}</span>
                      <span className="text-emerald-600">86%</span>
                    </div>
                    <div className="h-2 bg-zinc-100 rounded-full overflow-hidden flex">
                      <div className="w-3/5 bg-emerald-500" />
                      <div className="w-1/5 bg-sky-500" />
                      <div className="w-1/5 bg-amber-400" />
                    </div>
                    <div className="text-[10px] text-zinc-500 pt-1">
                      {tx(
                        "Real-time apps, daily strip, alerts & screenshots.",
                        "实时软件、24小时时间条、摸鱼提醒与截屏证据。",
                        "即時軟件、24小時時間條、分心提醒與截圖證據。"
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Plain-Language Value Section */}
      <section id="story" className="py-16 px-4 sm:px-6 bg-white border-b border-[#E4E4E7]">
        <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-10 items-center">
          <div className="space-y-4">
            <div className="text-xs font-bold uppercase tracking-wider text-[#FF6600]">
              {tx("Built for Real Operations", "专为实际带团队的老板设计", "專為實際管理團隊的老闆設計")}
            </div>
            <h2 className="text-3xl font-black tracking-tight text-[#09090B]">
              {tx(
                "Know who is focused, who is in meetings, and who needs help — without guessing.",
                "谁在认真工作、谁在开会沟通、谁长期分心摸鱼，打开手机就清楚。",
                "誰在專注工作、誰在開會溝通、誰長期分心摸魚，打開手機就清楚。"
              )}
            </h2>
            <p className="text-sm text-zinc-600 leading-relaxed">
              {tx(
                "Traditional timers mistake long video meetings for idle breaks, force every employee to register complex email accounts, or charge high monthly fees per computer.",
                "传统监控软件经常把视频开会误判成“没动鼠标的摸鱼”，或者强制每个员工都必须用邮箱注册，配置极为繁琐。",
                "傳統監控軟體常把視訊開會誤判為「閒置」，或者強制每位員工都必須擁有公司信箱才能註冊。"
              )}
            </p>
            <p className="text-sm text-zinc-600 leading-relaxed">
              {tx(
                "BOOM TEAM keeps data directly on your own devices, recognizes meetings automatically, flags high distraction streaks clearly, and lets you classify new apps with 1 click.",
                "BOOM TEAM 让每位员工只凭「公司 ID + 员工编号」即可接入，自动识别会议声音不误判，自动汇总未知软件交给 AI 一键分类，并给出直观的摸鱼预警。",
                "BOOM TEAM 讓每位員工僅憑「公司 ID + 員工編號」即可配對，自動辨識會議音訊不誤判，並把新出現的網站與軟件一鍵交由 AI 分類。"
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {[
              {
                num: "01",
                title: tx("Simple ID Pairing (No Employee Email Needed)", "无需员工邮箱，输编号即可连接", "無需員工信箱，輸入編號即可連線"),
                desc: tx(
                  "Assign Employee IDs like EMP-001 in seconds. Works smoothly even for staff without corporate inboxes.",
                  "老板设置好员工编号（如 EMP-001）与公司 ID，员工安装后填入两个编号即可开始工作追踪。",
                  "老闆設定好員工編號（如 EMP-001）與公司 ID，員工安裝後填入兩個編號即可完成連線。"
                ),
              },
              {
                num: "02",
                title: tx("AI-Assisted App & Website Classification", "未知软件/网站 AI 一键自动分类", "未知軟件與網站 AI 一鍵自動分類"),
                desc: tx(
                  "Includes 200 built-in work & distraction rules. New software automatically queues up so you can classify and recalculate history in 1 click.",
                  "自带 200+ 常见工作/娱乐软件规则；发现新软件时可一键复制提示词给 AI 生成分类，自动更新历史数据。",
                  "內建 200+ 常見工作與娛樂軟件規則；發現新項目時可一鍵複製給 AI 自動分類，即時更新歷史統計。"
                ),
              },
              {
                num: "03",
                title: tx("Procrastination Alerts & Phone-Friendly Dashboard", "分心摸鱼提醒 + 手机清晰查看", "分心預警 + 手機瀏覽器清晰查閱"),
                desc: tx(
                  "See exact distraction evidence, customize your dashboard card order, and tap any ? icon for plain explanations.",
                  "清晰列明摸鱼时长与打开的娱乐网站作为客观凭证，支持手机端自适应排版与每个图表的白话文说明。",
                  "清楚列出低效時長與開啟的娛樂網址作為客觀憑證，支援手機版清晰排版與圖表白話文說明。"
                ),
              },
            ].map((item) => (
              <div key={item.num} className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] flex gap-3.5">
                <div className="w-8 h-8 rounded-lg bg-[#09090B] text-[#FF6600] font-mono font-bold text-xs grid place-items-center shrink-0">
                  {item.num}
                </div>
                <div>
                  <div className="font-bold text-sm text-[#09090B]">{item.title}</div>
                  <div className="text-xs text-zinc-600 mt-1">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4-Step Workflow */}
      <section id="roles" className="py-16 px-4 sm:px-6 bg-[#FAFAFA] border-b border-[#E4E4E7]">
        <div className="max-w-5xl mx-auto space-y-10">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#FF6600]">
              {tx("HOW IT WORKS", "使用步骤", "使用步驟")}
            </div>
            <h2 className="text-3xl font-black text-[#09090B]">
              {tx("Four Steps From Signup to Live Team Insights", "四步完成部署，立即查看团队实时状态", "四步完成部署，立即掌握團隊動態")}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                step: "STEP 1",
                role: tx("Business Owner", "公司管理员", "公司管理員"),
                title: tx("Create Company & ID", "注册公司并设置 ID", "註冊公司並設定 ID"),
                desc: tx(
                  "Choose your Company Name and a custom Company Account ID for pairing employee computers.",
                  "输入公司名称，设置一个专属公司编号（例如 880100 或公司英文简称）。",
                  "輸入公司名稱，自訂一個專屬公司帳號 ID（如 880100 或公司簡稱）。"
                ),
                icon: Lock,
              },
              {
                step: "STEP 2",
                role: tx("Business Owner", "公司管理员", "公司管理員"),
                title: tx("Add Employees & IDs", "添加员工及编号", "新增員工及編號"),
                desc: tx(
                  "Assign each employee an Employee ID (like EMP-001) and copy their personal pairing instructions.",
                  "为每位员工分配编号（如 EMP-001，可不填邮箱），复制一对一安装提示信息。",
                  "為每位員工分配編號（如 EMP-001，無須信箱），複製專屬安裝指引。"
                ),
                icon: Users,
              },
              {
                step: "STEP 3",
                role: tx("Each Employee", "员工电脑", "員工電腦"),
                title: tx("Install & Connect", "安装并输入 ID 连接", "安裝並輸入 ID 連線"),
                desc: tx(
                  "Install the desktop app on Windows or Mac and enter the Company ID + Employee ID.",
                  "在电脑上双击安装客户端，填入公司 ID 和员工编号点击连接即完成。",
                  "在電腦上雙擊安裝桌面端，填入公司 ID 與員工編號點擊連線即完成。"
                ),
                icon: Download,
              },
              {
                step: "STEP 4",
                role: tx("Live Analytics", "老板控制台", "老闆控制台"),
                title: tx("Monitor & Export", "实时分析与报表导出", "即時分析與報表匯出"),
                desc: tx(
                  "Track real-time focus, daily timelines, distraction alerts, screenshots, and payroll CSVs anywhere.",
                  "在电脑或手机打开看板，随时查看每日工作明细、摸鱼警报、模糊截图与考勤表。",
                  "透過電腦或手機開啟看板，即時檢視工作明細、分心預警、截圖憑證與考勤報表。"
                ),
                icon: Activity,
              },
            ].map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.step} className="bg-white border border-[#E4E4E7] rounded-2xl p-5 space-y-3 hover:border-[#FF6600] transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-mono text-[11px] font-bold">
                      {s.step}
                    </span>
                    <Icon className="w-4 h-4 text-zinc-400" />
                  </div>
                  <div className="text-[11px] font-bold uppercase text-zinc-400">{s.role}</div>
                  <h3 className="font-bold text-sm text-[#09090B]">{s.title}</h3>
                  <p className="text-xs text-zinc-600 leading-relaxed">{s.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-16 px-4 sm:px-6 bg-white border-b border-[#E4E4E7]">
        <div className="max-w-5xl mx-auto space-y-8">
          <div className="text-center max-w-xl mx-auto">
            <h2 className="text-3xl font-black text-[#09090B]">
              {tx("Everything You Need to Manage Team Focus", "全面而清晰的团队效率管理能力", "全面且直覺的團隊效率管理工具")}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                icon: Activity,
                title: tx("Customizable Real-Time Home", "可自定义主页指标看板", "可自訂首頁指標看板"),
                desc: tx(
                  "Rearrange or hide KPI cards, distraction alerts, and team lists cleanly on desktop and mobile phones.",
                  "自由调整核心数据卡片、摸鱼警报与员工列表的顺序，手机端浏览同样清晰。",
                  "自由調整數據卡片、分心預警與員工列表的順序，手機瀏覽同樣一目了然。"
                ),
              },
              {
                icon: Video,
                title: tx("Smart Meeting Protection", "智能识别会议防误判", "智能辨識會議不誤判"),
                desc: tx(
                  "Active audio calls on Zoom, Teams, Meet, WeCom, or Feishu automatically count as Meetings even when the mouse rests.",
                  "支持 Zoom、Teams、企业微信、飞书等语音会议检测，开会不动鼠标也不会算成偷懒。",
                  "支援 Zoom、Teams、企業微信、飛書等語音檢測，開會不動滑鼠也不會算作閒置。"
                ),
              },
              {
                icon: Clock,
                title: tx("24-Hour Color Timeline", "24 小时彩色轨迹条", "24 小時彩色軌跡條"),
                desc: tx(
                  "Inspect every work block across Productive, Meeting, Neutral, Idle, and Unproductive categories with built-in ? explanations.",
                  "用不同颜色展示全天每一段电脑使用记录，每个图表旁都有“？”白话文解读按钮。",
                  "用不同顏色呈現全天每段電腦紀錄，每個圖表旁皆附「？」白話文說明。"
                ),
              },
              {
                icon: Camera,
                title: tx("Smart Visual Proof (Optional Blur)", "定时与分心智能抓拍（可选模糊）", "定時與分心智能抓拍（可選模糊）"),
                desc: tx(
                  "Captures clear desktop snapshots every 15 minutes and immediately when unproductive sites are opened, with optional local privacy blur.",
                  "每 15 分钟自动留存清晰工作截图，员工打开分心网站时立即抓拍，并支持在设置中按需开启隐私模糊。",
                  "每 15 分鐘自動留存清晰工作截圖，員工開啟分心網站時立即抓拍，並支援於設定中按需開啟隱私模糊。"
                ),
              },
              {
                icon: ShieldCheck,
                title: tx("AI Unclassified App Scanner", "未知软件 AI 智能分类", "未知軟件 AI 智能分類"),
                desc: tx(
                  "Spots new employee tools/sites automatically and exports a 1-click AI prompt to label them and update past reports.",
                  "员工用到了系统库里没有的新网站或软件时自动提醒，一键交给 AI 生成分类并重算历史评分。",
                  "員工使用了系統尚未收錄的新網站或軟件時自動彙總，一鍵交由 AI 分類並重算歷史評分。"
                ),
              },
              {
                icon: CheckCircle2,
                title: tx("1-Click Payroll CSV & Print", "一键导出考勤表", "一鍵匯出考勤表"),
                desc: tx(
                  "Export clean daily Clock-In, Clock-Out, Productive hours, and approved offline claims anytime.",
                  "包含上下班打卡时间、有效工时、会议与请假审批，支持一键下载 Excel 兼容 CSV 或打印。",
                  "包含上下班打卡時間、有效工時、會議與外勤核准，支援一鍵匯出 Excel 相容 CSV 或列印。"
                ),
              },
            ].map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="p-5 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <Icon className="w-5 h-5 text-[#FF6600]" />
                  <div className="font-bold text-sm text-[#09090B]">{f.title}</div>
                  <div className="text-xs text-zinc-600 leading-relaxed">{f.desc}</div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-16 px-4 sm:px-6 bg-[#09090B] text-white text-center">
        <div className="max-w-3xl mx-auto space-y-5">
          <h2 className="text-3xl font-black">
            {tx("Ready to organize your team with BOOM TEAM?", "准备好用 BOOM TEAM 管理团队效率了吗？", "準備好用 BOOM TEAM 提升團隊效率了嗎？")}
          </h2>
          <p className="text-sm text-zinc-300">
            {tx(
              "Create your company account today and connect your first employee computer in under 3 minutes.",
              "现在免费创建公司账号，3 分钟内即可让第一台员工电脑上线并开始统计。",
              "立即免費建立公司帳號，3 分鐘內即可讓第一台員工電腦完成連線並開始統計。"
            )}
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
            <Link
              href="/login?mode=create"
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#FF6600] text-white text-sm font-bold hover:bg-[#E55A00]"
            >
              {tx("Start Free Company Account", "免费创建公司账号", "免費建立公司帳號")}{" "}
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => void handlePreviewDemo()}
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-sm font-semibold hover:border-[#FF6600]"
            >
              {tx("View Sample Demo", "查看演示示例", "檢視範例展示")}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
