"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Download, Link2, CheckCircle2, Copy } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { SectionTabs } from "@/components/SectionTabs";
import { useToast } from "@/components/ToastProvider";
import { useI18n } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspaceContext";

type OsTarget = "windows" | "macos" | "linux";

const WINDOWS_EXE_URL =
  "https://github.com/Booming888/boom-team/releases/download/agent-v1.1.4/BOOM-TEAM_1.1.4_x64-setup.exe";
const MAC_DMG_URL =
  "https://github.com/Booming888/boom-team/releases/download/agent-v1.1.4/BOOM-TEAM_1.1.4_universal.dmg";
const RELEASES_BASE =
  process.env.NEXT_PUBLIC_AGENT_RELEASES_BASE_URL ||
  "https://github.com/Booming888/boom-team/releases/download/agent-v1.1.4";

export default function DownloadPage() {
  const { tx } = useI18n();
  const { pushToast } = useToast();
  const { session } = useWorkspace();
  const [os, setOs] = useState<OsTarget>("windows");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof navigator === "undefined") return;
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes("mac")) setOs("macos");
    else if (ua.includes("linux")) setOs("linux");
    else setOs("windows");
  }, []);

  const INSTALLERS: Record<OsTarget, { label: string; file: string; dlName: string; url: string; note: string }> = {
    windows: {
      label: "Windows 10 / 11 (x64)",
      file: "BOOM-TEAM_1.1.4_x64-setup.exe",
      dlName: "BOOM-TEAM_1.1.4_x64-setup.exe",
      url: WINDOWS_EXE_URL,
      note: tx(
        "Includes EN / 简中 / 繁中 tray app, Company ID + Employee ID pairing, and active window tracking.",
        "内置 英文 / 简中 / 繁中 三语托盘程序，支持公司 ID + 员工编号连接及高效窗口统计。",
        "內建 英文 / 簡中 / 繁中 三語系統匣程式，支援公司 ID + 員工編號配對及視窗追蹤。"
      ),
    },
    macos: {
      label: "macOS Universal (Apple Silicon & Intel)",
      file: "BOOM-TEAM_1.1.4_universal.dmg",
      dlName: "BOOM-TEAM_1.1.4_universal.dmg",
      url: MAC_DMG_URL,
      note: tx(
        "Grant Accessibility + Screen Recording permissions in System Settings after opening.",
        "安装后请在 macOS 系统设置中授权“辅助功能”与“屏幕录制”权限。",
        "安裝後請於 macOS 系統設定中允許「輔助使用」與「螢幕錄製」權限。"
      ),
    },
    linux: {
      label: "Linux (Ubuntu / Debian / AppImage)",
      file: "BOOM-TEAM_1.1.4_amd64.AppImage",
      dlName: "BOOM-TEAM_1.1.4_amd64.AppImage",
      url: `${RELEASES_BASE}/BOOM-TEAM_1.1.4_amd64.AppImage`,
      note: tx(
        "Supports X11, Wayland, and PulseAudio/PipeWire active call detection.",
        "支持 X11/Wayland 桌面与音频通话状态识别。",
        "支援 X11/Wayland 桌面環境與通話狀態偵測。"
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
    pushToast(tx(`Copied Company ID: ${companyId}`, `已复制公司 ID：${companyId}`, `已複製公司 ID：${companyId}`), "success");
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <AppShell>
      <div className="space-y-5 max-w-4xl">
        <SectionTabs group="workspace" />
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#09090B]">
              {tx("Download BOOM TEAM Desktop App", "下载 BOOM TEAM 电脑客户端", "下載 BOOM TEAM 電腦客戶端")}
            </h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              {tx(
                "Lightweight desktop agent with English, 简体中文 & 繁體中文 tray language switch.",
                "轻量后台客户端，内置英文、简体中文与繁體中文切换。",
                "輕量背景桌面端，內建英文、簡體中文與繁體中文切換。"
              )}
            </p>
          </div>
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#e55b00]"
          >
            {tx("Open All-in-One Guided Setup →", "打开一站式引导设置与安装 →", "開啟一站式引導設定與安裝 →")}
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(["windows", "macos", "linux"] as OsTarget[]).map((k) => {
            const info = INSTALLERS[k];
            const active = os === k;
            return (
              <div
                key={k}
                onClick={() => setOs(k)}
                className={`cursor-pointer bg-white rounded-xl p-5 border-2 transition-colors ${
                  active ? "border-[#FF6600] bg-[#FFF3EB]/50" : "border-[#E4E4E7]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#09090B]">{info.label}</span>
                  {active && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FF6600] text-white">
                      {tx("Recommended", "推荐下载", "推薦下載")}
                    </span>
                  )}
                </div>
                <div className="font-mono text-xs text-[#FF6600] font-semibold mt-3">{info.file}</div>
                <p className="text-xs text-zinc-500 mt-2">{info.note}</p>
                <a
                  href={info.url}
                  download={info.dlName}
                  className="mt-4 min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> {tx("Download Installer", "立即下载安装包", "立即下載安裝包")}
                </a>
              </div>
            );
          })}
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 space-y-4">
          <h2 className="font-semibold text-sm text-[#09090B]">
            {tx("3-Step Workstation Pairing", "员工电脑 3 步快速配对", "員工電腦 3 步快速配對")}
          </h2>
          <div className="space-y-2.5 text-xs text-zinc-700">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong>Step 1:</strong>{" "}
                {tx(
                  `Install and open ${INSTALLERS[os].file} on the employee computer.`,
                  `在员工电脑双击运行并安装 ${INSTALLERS[os].file}。`,
                  `在員工電腦雙擊執行並安裝 ${INSTALLERS[os].file}。`
                )}
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong>Step 2:</strong>{" "}
                {tx(
                  "Choose your preferred language (EN / 简中 / 繁中) at the top-right of the tray window.",
                  "可在电脑端右上角随时切换「EN / 简中 / 繁中」语言。",
                  "可在電腦端右上角隨時切換「EN / 簡中 / 繁中」語言。"
                )}
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong>Step 3:</strong>{" "}
                {tx(
                  "Enter your Company Account ID and that employee's assigned Employee ID (e.g. EMP-001), or use the 1-click link from Team & Employees.",
                  "填入「公司账号 ID」与「员工编号（如 EMP-001）」点击连接即可开始追踪。",
                  "填入「公司帳號 ID」與「員工編號（如 EMP-001）」點擊連線即可開始追蹤。"
                )}
              </span>
            </div>
          </div>

          {companyId && (
            <div className="pt-3 border-t border-[#E4E4E7] flex items-center gap-3 flex-wrap">
              <a
                href={deepLink}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
              >
                <Link2 className="w-4 h-4" /> Connect This Computer ({empCode})
              </a>
              <button
                type="button"
                onClick={copyCompanyId}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] text-xs font-mono text-zinc-700 hover:border-[#FF6600]"
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? "Copied Company ID!" : `Copy Company ID (${companyId})`}
              </button>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
