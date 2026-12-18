"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Copy, Download, Globe, HardDrive, Link2, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BoomTeamMark, BrandLogo } from "@/components/BrandLogo";
import { SectionTabs } from "@/components/SectionTabs";
import { useToast } from "@/components/ToastProvider";
import { useLatestAgentRelease } from "@/lib/agentRelease";
import { useI18n } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspaceContext";

type OsTarget = "windows" | "macos" | "linux";

export default function DownloadPage() {
  const { tx } = useI18n();
  const { pushToast } = useToast();
  const { session } = useWorkspace();
  const agentRelease = useLatestAgentRelease();
  const [os, setOs] = useState<OsTarget>("windows");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof navigator === "undefined") return;
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes("mac")) setOs("macos");
    else if (ua.includes("linux")) setOs("linux");
    else setOs("windows");
  }, []);

  const INSTALLERS: Record<
    OsTarget,
    { label: string; file: string; dlName: string; url: string; note: string }
  > = {
    windows: {
      label: "Windows 10 / 11 (x64)",
      file: agentRelease.windowsFile,
      dlName: agentRelease.windowsFile,
      url: agentRelease.windowsUrl,
      note: tx(
        "Includes 8-language glass tray UI, Company ID + Employee ID pairing, active window tracking, and automatic silent background updates.",
        "内置全球 8 语种透明切换、公司 ID + 员工编号配对，并支持新版本发布时后台静默自动升级。",
        "內建全球 8 語種透明切換、公司 ID + 員工編號配對，並支援新版本發佈時背景靜默自動升級。"
      ),
    },
    macos: {
      label: "macOS Universal (Apple Silicon & Intel)",
      file: agentRelease.macFile,
      dlName: agentRelease.macFile,
      url: agentRelease.macUrl,
      note: tx(
        "Grant Accessibility + Screen Recording permissions in System Settings after opening. Auto-checks GitHub releases for new versions.",
        "安装后请在 macOS 系统设置中授权“辅助功能”与“屏幕录制”权限，支持自动检测新版本。",
        "安裝後請於 macOS 系統設定中允許「輔助使用」與「螢幕錄製」權限，支援自動檢測新版本。"
      ),
    },
    linux: {
      label: "Linux (Ubuntu / Debian / AppImage)",
      file: agentRelease.linuxFile,
      dlName: agentRelease.linuxFile,
      url: agentRelease.linuxUrl,
      note: tx(
        "Supports X11, Wayland, PulseAudio/PipeWire active call detection, and automatic AppImage self-updates.",
        "支持 X11/Wayland 桌面、音频通话状态识别与 AppImage 自动升级。",
        "支援 X11/Wayland 桌面環境、通話狀態偵測與 AppImage 自動升級。"
      ),
    },
  };

  const companyId = session?.inviteCode ?? "";
  const empCode = session?.currentUser.employeeCode || session?.currentUser.email || "EMP-001";
  const deepLink = companyId
    ? `boomteam://pair?company=${encodeURIComponent(companyId)}&emp=${encodeURIComponent(empCode)}`
    : "";

  function copyCompanyId() {
    if (!companyId) return;
    void navigator.clipboard.writeText(companyId);
    setCopied(true);
    pushToast(
      tx(
        `Copied Company ID: ${companyId}`,
        `已复制公司 ID：${companyId}`,
        `已複製公司 ID：${companyId}`
      ),
      "success"
    );
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <AppShell>
      <div className="space-y-6 max-w-5xl">
        <SectionTabs group="workspace" />

        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3.5">
            <BoomTeamMark size={48} variant="app-dark" className="rounded-[12px] shadow-xs" />
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="fluid-title text-[#111111] dark:text-white">
                  {tx(
                    "Download BOOM TEAM Desktop App",
                    "下载 BOOM TEAM 电脑客户端",
                    "下載 BOOM TEAM 電腦客戶端"
                  )}
                </h1>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-[#DCFCE7] text-[#16A36A]">
                  <RefreshCw className="w-3 h-3" /> v{agentRelease.version} · Auto-Update
                </span>
              </div>
              <p className="text-xs sm:text-[13px] text-[#737373] dark:text-[#A3A3A3] mt-0.5">
                {tx(
                  "Make Every Hour Count. — Unified Modular BT desktop app with 8 languages, Light/Dark theme, and silent auto-updates.",
                  "Make Every Hour Count. — 统一 Modular BT 品牌桌面客户端，支持全球 8 语言、亮/暗主题与新版本自动静默更新。",
                  "Make Every Hour Count. — 統一 Modular BT 品牌桌面客戶端，支援全球 8 語言、淺/深色主題與新版本自動靜默更新。"
                )}
              </p>
            </div>
          </div>

          <Link
            href="/onboarding"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-[10px] bg-[#FF4D00] hover:bg-[#E04400] text-white text-xs font-semibold transition-colors"
          >
            {tx("Open Guided Setup →", "打开引导式安装 →", "開啟引導式安裝 →")}
          </Link>
        </div>

        {/* Cross-Platform Installer Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(["windows", "macos", "linux"] as OsTarget[]).map((k) => {
            const info = INSTALLERS[k];
            const active = os === k;
            return (
              <div
                key={k}
                onClick={() => setOs(k)}
                className={`cursor-pointer bg-white dark:bg-[#181818] rounded-[14px] p-5 border transition-colors flex flex-col justify-between ${
                  active
                    ? "border-[#FF4D00] ring-1 ring-[#FF4D00]"
                    : "border-[#EAEAEA] dark:border-[#303030] hover:border-[#737373]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[#111111] dark:text-white">
                      {info.label}
                    </span>
                    {active && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FF4D00] text-white">
                        {tx("Recommended", "推荐下载", "推薦下載")}
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-xs text-[#FF4D00] font-semibold mt-3 break-all">
                    {info.file}
                  </div>
                  <p className="text-xs text-[#737373] dark:text-[#A3A3A3] mt-2 leading-relaxed">
                    {info.note}
                  </p>
                </div>

                <a
                  href={info.url}
                  download={info.dlName}
                  className="mt-4 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[10px] bg-[#FF4D00] hover:bg-[#E04400] text-white text-xs font-semibold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />{" "}
                  {tx("Download Installer", "立即下载安装包", "立即下載安裝包")}
                </a>
              </div>
            );
          })}
        </div>

        {/* 3-Step Pairing + Exact Visual Preview of Desktop Software Window Box */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] rounded-[14px] p-6 space-y-4">
            <h2 className="fluid-section text-[#111111] dark:text-white">
              {tx("3-Step Workstation Pairing", "员工电脑 3 步快速配对", "員工電腦 3 步快速配對")}
            </h2>
            <div className="space-y-3 text-[13px] text-[#737373] dark:text-[#A3A3A3]">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#16A36A] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#111111] dark:text-white">01.</strong>{" "}
                  {tx(
                    `Run ${INSTALLERS[os].file} on the employee workstation.`,
                    `在员工电脑运行并安装 ${INSTALLERS[os].file}。`,
                    `在員工電腦執行並安裝 ${INSTALLERS[os].file}。`
                  )}
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#16A36A] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#111111] dark:text-white">02.</strong>{" "}
                  {tx(
                    "Select any of the 8 global languages or Light/Dark mode in the top bar of the BOOM TEAM window.",
                    "在客户端窗口右上角透明下拉菜单中可随时切换全球 8 种语言与亮/暗主题。",
                    "在客戶端視窗右上角透明下拉選單中可隨時切換全球 8 種語言與淺/深色主題。"
                  )}
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#16A36A] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#111111] dark:text-white">03.</strong>{" "}
                  {tx(
                    "Enter your Company Account ID and Employee ID (e.g. EMP-001) — or click the 1-click pairing link.",
                    "输入「公司账号 ID」与「员工编号（如 EMP-001）」即可完成连接并转入静默追踪。",
                    "輸入「公司帳號 ID」與「員工編號（如 EMP-001）」即可完成連線並轉入靜默追蹤。"
                  )}
                </span>
              </div>
            </div>

            {companyId && (
              <div className="pt-3 border-t border-[#EAEAEA] dark:border-[#303030] flex items-center gap-2.5 flex-wrap">
                <a
                  href={deepLink}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-[10px] bg-[#FF4D00] hover:bg-[#E04400] text-white text-xs font-semibold"
                >
                  <Link2 className="w-3.5 h-3.5" /> Connect This Computer ({empCode})
                </a>
                <button
                  type="button"
                  onClick={copyCompanyId}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-[10px] border border-[#EAEAEA] dark:border-[#303030] bg-[#F7F7F5] dark:bg-[#202020] text-xs font-mono font-semibold hover:border-[#FF4D00]"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? "Copied!" : `ID: ${companyId}`}
                </button>
              </div>
            )}
          </div>

          {/* Live Visual Mockup of the Desktop Software Window Box After Download */}
          <div className="lg:col-span-5">
            <div className="rounded-[14px] bg-white dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] overflow-hidden shadow-sm">
              {/* Native OS Titlebar Strip */}
              <div className="px-3.5 py-2 bg-[#F7F7F5] dark:bg-[#202020] border-b border-[#EAEAEA] dark:border-[#303030] flex items-center justify-between text-[11px] text-[#737373] dark:text-[#A3A3A3]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <BoomTeamMark size={14} variant="app-dark" className="rounded-[3px]" />
                  BOOM TEAM Desktop
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#EAEAEA] dark:bg-[#303030]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#EAEAEA] dark:bg-[#303030]" />
                </span>
              </div>

              {/* Desktop Tray Window Interior */}
              <div className="p-4 space-y-3.5">
                <div className="flex items-center justify-between pb-2.5 border-b border-[#EAEAEA] dark:border-[#303030]">
                  <BrandLogo iconSize={22} compact tone="adaptive" />
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] border border-[#EAEAEA] dark:border-[#303030] bg-[#F7F7F5] dark:bg-[#202020] text-[10px] font-semibold">
                    <Globe className="w-3 h-3 text-[#FF4D00]" /> EN ▾
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold">{session?.orgName || "BOOM TEAM"}</div>
                    <div className="text-[11px] font-mono text-[#737373] dark:text-[#A3A3A3]">
                      {empCode}
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#DCFCE7] text-[#16A36A]">
                    ● {tx("Active", "工作中", "工作中")}
                  </span>
                </div>

                <div className="rounded-[10px] bg-[#F7F7F5] dark:bg-[#202020] border border-[#EAEAEA] dark:border-[#303030] py-3 px-4 text-center">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#737373] dark:text-[#A3A3A3]">
                    {tx("Team hours", "今日累计工时", "今日累計工時")}
                  </div>
                  <div className="font-mono text-2xl font-bold tracking-[-0.04em] tabular-nums mt-0.5">
                    06:42:18
                  </div>
                  <div className="text-[11px] text-[#737373] dark:text-[#A3A3A3] mt-0.5">
                    Make Every Hour Count.
                  </div>
                </div>

                <div className="pt-2 border-t border-[#EAEAEA] dark:border-[#303030] flex items-center justify-between text-[10.5px] font-mono text-[#737373] dark:text-[#A3A3A3]">
                  <span className="inline-flex items-center gap-1">
                    <HardDrive className="w-3 h-3" /> Local Vault
                  </span>
                  <span className="text-[#FF4D00] font-semibold">v{agentRelease.version}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
