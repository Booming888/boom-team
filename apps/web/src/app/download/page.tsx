"use client";

import React, { useEffect, useState } from "react";
import { Download, Link2, CheckCircle2, Copy } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useWorkspace } from "@/lib/workspaceContext";

type OsTarget = "windows" | "macos" | "linux";

const RELEASES_BASE =
  process.env.NEXT_PUBLIC_AGENT_RELEASES_BASE_URL ||
  "https://github.com/Booming888/pulselite/releases/latest/download";

const INSTALLERS: Record<OsTarget, { label: string; file: string; dlName: string; note: string }> = {
  windows: {
    label: "Windows 10 / 11 (x64)",
    file: "PulseLite_1.0.0_x64-setup.exe",
    dlName: "PulseLite_1.0.0_x64-setup.exe",
    note: "Includes silent/visible tray mode and UIAutomation browser domain hooks.",
  },
  macos: {
    label: "macOS Universal (Apple Silicon & Intel)",
    file: "PulseLite_1.0.0_universal.dmg",
    dlName: "PulseLite_1.0.0_universal.dmg",
    note: "Grant Accessibility + Screen Recording permissions in System Settings.",
  },
  linux: {
    label: "Linux (Ubuntu / Debian / AppImage)",
    file: "PulseLite_1.0.0_amd64.AppImage",
    dlName: "PulseLite_1.0.0_amd64.AppImage",
    note: "Supports X11 + D-Bus Wayland session & PipeWire/PulseAudio meeting check.",
  },
};

export default function DownloadPage() {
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

  const companyId = session?.inviteCode ?? "";
  const empCode = session?.currentUser.employeeCode || session?.currentUser.email || "EMP-001";
  const deepLink = companyId
    ? `pulselite://pair?company=${encodeURIComponent(companyId)}&emp=${encodeURIComponent(empCode)}`
    : "";

  function copyCompanyId() {
    if (!companyId) return;
    void navigator.clipboard.writeText(companyId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <AppShell>
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="text-xl font-bold text-[#09090B]">Download Desktop Agent &amp; 1-Click Pairing</h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Lightweight background agent storing all telemetry locally on each workstation until synced.
          </p>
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
                      Recommended
                    </span>
                  )}
                </div>
                <div className="font-mono text-xs text-[#FF6600] font-semibold mt-3">{info.file}</div>
                <p className="text-xs text-zinc-500 mt-2">{info.note}</p>
                <a
                  href={`${RELEASES_BASE}/${info.dlName}`}
                  download={info.dlName}
                  className="mt-4 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  <Download className="w-3.5 h-3.5" /> Download Installer
                </a>
              </div>
            );
          })}
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 space-y-4">
          <h2 className="font-semibold text-sm text-[#09090B]">3-Step Workstation Pairing</h2>
          <div className="space-y-2.5 text-xs text-zinc-700">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong>Step 1:</strong> Install and open <code>{INSTALLERS[os].file}</code> on the employee computer.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong>Step 2:</strong> On macOS, grant <em>Screen Recording</em> and <em>Accessibility</em> permissions so website names and blurred proof captures work.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                <strong>Step 3:</strong> Enter your <strong>Company Account ID</strong> and that employee&apos;s assigned <strong>Employee ID</strong> (e.g. <code>EMP-001</code>) in the tray app, or send them their 1-click link from Team &amp; Employees.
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
