"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { OrgMember } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { GuidedArrow } from "@/components/GuidedArrow";
import { SectionTabs } from "@/components/SectionTabs";
import { useToast } from "@/components/ToastProvider";
import { db } from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import { pullRemoteOrgConfig, pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { useWorkspace } from "@/lib/workspaceContext";

const WINDOWS_EXE_URL =
  "https://github.com/Booming888/boom-team/releases/download/agent-v1.1.4/BOOM-TEAM_1.1.4_x64-setup.exe";
const MAC_DMG_URL =
  "https://github.com/Booming888/boom-team/releases/download/agent-v1.1.4/BOOM-TEAM_1.1.4_universal.dmg";

export default function OnboardingPage() {
  const router = useRouter();
  const { tx } = useI18n();
  const { pushToast } = useToast();
  const { session, members, livePeers, simulatorActive, demoSandbox, completeWorkspaceSetup, refreshVault, bumpDemoVersion, vaultVersion } =
    useWorkspace();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [workStart, setWorkStart] = useState("09:00");
  const [workEnd, setWorkEnd] = useState("18:00");
  const [idleSec, setIdleSec] = useState(300);
  const [shotSec, setShotSec] = useState(900);
  const [blurEnabled, setBlurEnabled] = useState(false);

  const [newEmpCode, setNewEmpCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newTeam, setNewTeam] = useState("Sales");
  const [bulkText, setBulkText] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (session?.policy) {
      setWorkStart(session.policy.workStart || "09:00");
      setWorkEnd(session.policy.workEnd || "18:00");
      setIdleSec(session.policy.idleThresholdSec);
      setShotSec(session.policy.screenshotIntervalSec);
      setBlurEnabled(session.policy.blurEnabled);
    }
  }, [session, vaultVersion]);

  useEffect(() => {
    if (!newEmpCode) {
      setNewEmpCode(`EMP-${String(members.length + 1).padStart(3, "0")}`);
    }
  }, [members.length, newEmpCode]);

  const companyId = session?.inviteCode || "";
  const orgName = session?.orgName || "Your Company";
  const employeesOnly = members.filter((m) => m.id !== session?.currentUser.id);
  const onlineIds = new Set(livePeers.map((p) => p.employeeId));

  async function savePolicyStep() {
    if (!session) return;
    setSaving(true);
    setStatusMsg("");
    try {
      const nextPolicy = {
        ...session.policy,
        workStart,
        workEnd,
        idleThresholdSec: idleSec,
        screenshotIntervalSec: shotSec,
        blurEnabled,
      };
      if (simulatorActive && demoSandbox) {
        demoSandbox.session.policy = nextPolicy;
        bumpDemoVersion();
        pushToast(tx("Tracking policy saved (Demo Sandbox).", "追踪策略已保存（演示模式）。", "追蹤策略已儲存（展示模式）。"), "success");
        setStep(3);
        return;
      }
      await db.sessions.update("active", { policy: nextPolicy });
      await pushCurrentVaultConfigToRemote();
      await refreshVault();
      pushToast(tx("Tracking policy saved and synced.", "追踪策略已保存并同步。", "追蹤策略已儲存並同步。"), "success");
      setStep(3);
    } finally {
      setSaving(false);
    }
  }

  async function addSingleEmployee(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg("");
    const code = newEmpCode.trim().toUpperCase().replace(/\s+/g, "-");
    const nm = newName.trim();
    const em = newEmail.trim().toLowerCase();
    if (!nm || !code) {
      setStatusMsg("Please enter both Employee ID and Employee Name.");
      return;
    }
    if (members.some((m) => (m.employeeCode || "").trim().toUpperCase() === code)) {
      setStatusMsg(`Employee ID "${code}" already exists in your company roster.`);
      return;
    }
    const member: OrgMember = {
      id: `usr_${crypto.randomUUID().slice(0, 12)}`,
      employeeCode: code,
      email: em,
      displayName: nm,
      role: "employee",
      teamId: newTeam.trim() || "default",
      joinedAt: Math.floor(Date.now() / 1000),
    };
    if (simulatorActive && demoSandbox) {
      demoSandbox.members.push(member);
      setNewName("");
      setNewEmail("");
      setNewEmpCode(`EMP-${String(members.length + 2).padStart(3, "0")}`);
      bumpDemoVersion();
      pushToast(tx(`Added ${member.displayName} (${code}).`, `已添加员工 ${member.displayName} (${code})。`, `已新增員工 ${member.displayName} (${code})。`), "success");
      return;
    }
    await db.members.put(member);
    setNewName("");
    setNewEmail("");
    setNewEmpCode(`EMP-${String(members.length + 2).padStart(3, "0")}`);
    await refreshVault();
    pushToast(tx(`Added ${member.displayName} (${code}).`, `已添加员工 ${member.displayName} (${code})。`, `已新增員工 ${member.displayName} (${code})。`), "success");
  }

  async function importBulkEmployees() {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const toAdd: OrgMember[] = [];
    const seenCodes = new Set(
      members.map((m) => (m.employeeCode || "").trim().toUpperCase()).filter(Boolean)
    );
    let seq = members.length + 1;

    for (const line of lines) {
      const parts = line.split(/[,\t;]+/).map((s) => s.trim());
      if (parts.length < 2) continue;
      // Format: Employee ID, Name, Department, [Optional Email]
      const rawCode = parts[0].toUpperCase().replace(/\s+/g, "-");
      const nm = parts[1];
      const team = parts[2] || "default";
      const em = (parts[3] || "").toLowerCase();
      if (!nm) continue;
      const code = rawCode || `EMP-${String(seq++).padStart(3, "0")}`;
      if (seenCodes.has(code)) continue;
      seenCodes.add(code);
      toAdd.push({
        id: `usr_${crypto.randomUUID().slice(0, 12)}`,
        employeeCode: code,
        email: em,
        displayName: nm,
        role: "employee",
        teamId: team,
        joinedAt: Math.floor(Date.now() / 1000),
      });
    }
    if (toAdd.length) {
      if (simulatorActive && demoSandbox) {
        demoSandbox.members.push(...toAdd);
        setBulkText("");
        bumpDemoVersion();
      } else {
        await db.members.bulkPut(toAdd);
        setBulkText("");
        await refreshVault();
      }
      const msg = tx(`Added ${toAdd.length} employees to roster.`, `已批量导入 ${toAdd.length} 名员工。`, `已批次匯入 ${toAdd.length} 名員工。`);
      setStatusMsg(msg);
      pushToast(msg, "success");
    }
  }

  function fillStarterTemplate() {
    const startIdx = members.length + 1;
    const sample = Array.from({ length: 5 }, (_, i) => {
      const num = startIdx + i;
      const code = `EMP-${String(num).padStart(3, "0")}`;
      const dept = i < 2 ? "Sales" : i < 4 ? "Operations" : "Support";
      return `${code}, Team Member ${i + 1}, ${dept}`;
    }).join("\n");
    setBulkText(sample);
  }

  async function removeMember(id: string) {
    if (simulatorActive && demoSandbox) {
      demoSandbox.members = demoSandbox.members.filter((m) => m.id !== id);
      bumpDemoVersion();
      return;
    }
    await db.members.delete(id);
    await refreshVault();
  }

  async function saveRosterAndContinue() {
    setSaving(true);
    try {
      if (simulatorActive) {
        setStep(4);
        return;
      }
      const res = await pushCurrentVaultConfigToRemote();
      const msg = res.ok
        ? tx("Roster & policy synced to server.", "员工名单与策略已同步至云端。", "員工名單與策略已同步至雲端。")
        : `Saved locally (${res.error || ""})`;
      setStatusMsg(msg);
      pushToast(msg, res.ok ? "success" : "warning");
      await refreshVault();
      setStep(4);
    } finally {
      setSaving(false);
    }
  }

  async function finishSetupAndOpenDashboard() {
    setSaving(true);
    try {
      await completeWorkspaceSetup();
      await pushCurrentVaultConfigToRemote();
      router.push("/dashboard");
    } finally {
      setSaving(false);
    }
  }

  async function refreshConnectionStatus() {
    await pullRemoteOrgConfig();
    await refreshVault();
    setStatusMsg("Refreshed paired computer status.");
  }

  function copyEmployeeInvite(m: OrgMember) {
    const winUrl = WINDOWS_EXE_URL;
    const macUrl = MAC_DMG_URL;
    const empCode = m.employeeCode || m.email || m.id;
    const deepLink = `boomteam://pair?company=${encodeURIComponent(companyId)}&emp=${encodeURIComponent(empCode)}`;
    const txt = [
      `Hi ${m.displayName} — please set up BOOM TEAM for ${orgName}:`,
      `• Windows installer: ${winUrl}`,
      `• macOS installer: ${macUrl}`,
      `• Open BOOM TEAM Agent from your system tray and enter:`,
      `  - Company Account ID: ${companyId}`,
      `  - Your Employee ID: ${empCode}`,
      `• Or click 1-Click Connect after installing: ${deepLink}`,
    ].join("\n");
    void navigator.clipboard.writeText(txt);
    setCopiedId(m.id);
    pushToast(tx(`Copied setup message for ${m.displayName}.`, `已复制 ${m.displayName} 的安装配对指引。`, `已複製 ${m.displayName} 的安裝配對指引。`), "success");
    setTimeout(() => setCopiedId(""), 2000);
  }

  return (
    <AppShell>
      <AnalyticsGate requireSetup={false}>
        <div className="max-w-4xl mx-auto space-y-5">
          <SectionTabs group="workspace" />
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] text-[11px] font-bold">
                {tx("GUIDED COMPANY SETUP", "公司引导式设置", "公司引導式設定")}
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-[#09090B] mt-1">
                {tx(`Set Up ${orgName} in 4 Simple Steps`, `4 步完成 ${orgName} 的团队设置`, `4 步完成 ${orgName} 的團隊設定`)}
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                {tx(
                  "Follow the orange arrow at each step to configure your Company ID, employees, and desktop pairing.",
                  "跟随每一步的橙色动态箭头指引，快速完成公司 ID、员工编号与电脑配对。",
                  "跟隨每一步的橙色動態箭頭指引，快速完成公司 ID、員工編號與電腦配對。"
                )}
              </p>
            </div>
            <GuidedArrow
              direction="down"
              label={
                step === 1
                  ? tx("Step 1: Confirm Company ID below", "第 1 步：确认下方公司 ID", "第 1 步：確認下方公司 ID")
                  : step === 2
                    ? tx("Step 2: Save Work Hours & Policy", "第 2 步：保存工时与规则", "第 2 步：儲存工時與規則")
                    : step === 3
                      ? tx("Step 3: Add Employee IDs below", "第 3 步：添加员工编号", "第 3 步：新增員工編號")
                      : tx("Step 4: Install & Launch Dashboard", "第 4 步：安装并打开看板", "第 4 步：安裝並開啟看板")
              }
            />
          </div>

          {/* 4-Step Progress Stepper */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { num: 1, label: tx("1. Company ID", "1. 公司 ID", "1. 公司 ID") },
              { num: 2, label: tx("2. Tracking Policy", "2. 监控规则", "2. 監控規則") },
              { num: 3, label: tx("3. Assign Employee IDs", "3. 分配员工编号", "3. 分配員工編號") },
              { num: 4, label: tx("4. Pair & Launch", "4. 配对并启动", "4. 配對並啟動") },
            ].map((s) => (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num as 1 | 2 | 3 | 4)}
                className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-xs font-semibold text-left transition-colors ${
                  step === s.num
                    ? "bg-[#FF6600] text-white border-[#FF6600]"
                    : step > s.num
                      ? "bg-[#09090B] text-white border-[#09090B]"
                      : "bg-white text-zinc-600 border-[#E4E4E7]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {statusMsg && (
            <div className="bg-[#FFF3EB] border border-[#FFD5B8] text-[#09090B] rounded-xl px-4 py-2.5 text-xs font-semibold">
              {statusMsg}
            </div>
          )}

          {/* STEP 1 */}
          {step === 1 && (
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between flex-wrap gap-4">
                <div>
                  <h2 className="text-base font-bold text-[#09090B]">
                    Step 1: Confirm Your Company Account ID
                  </h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    Employees enter this <strong>Company Account ID</strong> alongside their assigned Employee ID to link their computer to <strong>{orgName}</strong>.
                  </p>
                </div>
                <ShieldCheck className="w-6 h-6 text-[#FF6600]" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7]">
                  <div className="text-[11px] font-semibold text-zinc-500 uppercase">Company</div>
                  <div className="text-base font-bold text-[#09090B] mt-1">{orgName}</div>
                </div>
                <div className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7]">
                  <div className="text-[11px] font-semibold text-zinc-500 uppercase">Owner Login</div>
                  <div className="text-sm font-semibold text-[#09090B] mt-1 truncate">
                    {session?.currentUser.email || "Not signed in"}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-[#FFF3EB] border border-[#FFD5B8]">
                  <div className="text-[11px] font-semibold text-[#FF6600] uppercase">Company Account ID</div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-xl font-extrabold font-mono text-[#FF6600] tracking-wider">
                      {companyId}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(companyId);
                        setStatusMsg("Copied Company Account ID.");
                      }}
                      className="p-1.5 rounded bg-white text-[#FF6600] border border-[#FFD5B8] hover:bg-[#FFF3EB]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  Continue to Tracking Policy <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2 */}
          {step === 2 && (
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 space-y-5">
              <div>
                <h2 className="text-base font-bold text-[#09090B]">Step 2: Configure Company Tracking Rules</h2>
                <p className="text-xs text-zinc-500 mt-1">
                  These rules automatically apply to all employee computers when they pair.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">Work Shift Start</label>
                  <input type="time" value={workStart} onChange={(e) => setWorkStart(e.target.value)} className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">Work Shift End</label>
                  <input type="time" value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">Idle Detection Threshold</label>
                  <select value={idleSec} onChange={(e) => setIdleSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg">
                    <option value={180}>3 minutes</option>
                    <option value={300}>5 minutes (Recommended)</option>
                    <option value={600}>10 minutes</option>
                    <option value={900}>15 minutes</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Screenshot Capture Interval", "屏幕截图间隔", "螢幕截圖間隔")}
                  </label>
                  <select value={shotSec} onChange={(e) => setShotSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E5E7EB] rounded-lg">
                    <option value={300}>{tx("Every 5 min (Randomized)", "每 5 分钟（随机）", "每 5 分鐘（隨機）")}</option>
                    <option value={600}>{tx("Every 10 min (Randomized)", "每 10 分钟（随机）", "每 10 分鐘（隨機）")}</option>
                    <option value={900}>{tx("Every 15 min + Distraction Trigger (Recommended)", "每 15 分钟 + 分心立即抓拍（推荐）", "每 15 分鐘 + 分心立即抓拍（推薦）")}</option>
                    <option value={0}>{tx("Off (Activity Only)", "关闭截图（仅记录活动）", "關閉截圖（僅記錄活動）")}</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-zinc-700">
                <input type="checkbox" checked={blurEnabled} onChange={(e) => setBlurEnabled(e.target.checked)} />
                {tx(
                  "Optional: apply 6px Gaussian privacy blur locally before saving WebP screenshots (off by default for clear proof)",
                  "可选：截图保存前在本地应用 6px 隐私模糊（默认关闭，保留清晰工作截图）",
                  "選用：截圖儲存前在本地套用 6px 隱私模糊（預設關閉，保留清晰工作截圖）"
                )}
              </label>

              <div className="flex justify-between">
                <button type="button" onClick={() => setStep(1)} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-[#E4E4E7] text-xs font-semibold">
                  <ArrowLeft className="w-3.5 h-3.5" /> Back
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void savePolicyStep()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  {saving ? "Saving..." : "Save Policy & Add Employees"} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3 */}
          {step === 3 && (
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#09090B]">Step 3: Assign Employee IDs</h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    Give each employee a unique Employee ID (like <code>EMP-001</code>) and Name. Work email is completely optional.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={fillStarterTemplate}
                  data-testid="fill-starter-employees-btn"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFF3EB] text-[#FF6600] border border-[#FFD5B8] text-xs font-bold hover:bg-orange-100"
                >
                  <Users className="w-3.5 h-3.5" /> Fill 5 Sample Employee Rows
                </button>
              </div>

              <form onSubmit={(e) => void addSingleEmployee(e)} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                <input
                  type="text"
                  value={newEmpCode}
                  onChange={(e) => setNewEmpCode(e.target.value.toUpperCase())}
                  placeholder="ID (e.g. EMP-001)"
                  className="px-3 py-2 border border-[#E4E4E7] rounded-lg text-xs font-mono uppercase"
                />
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Employee Name *"
                  className="px-3 py-2 border border-[#E4E4E7] rounded-lg text-xs"
                />
                <input
                  type="text"
                  value={newTeam}
                  onChange={(e) => setNewTeam(e.target.value)}
                  placeholder="Department"
                  className="px-3 py-2 border border-[#E4E4E7] rounded-lg text-xs"
                />
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="px-3 py-2 border border-[#E4E4E7] rounded-lg text-xs"
                />
                <button type="submit" className="px-3 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800">
                  + Add Row
                </button>
              </form>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-700">
                  Or Bulk Import (Format: <code>Employee ID, Name, Department</code> per line)
                </label>
                <textarea
                  rows={4}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={"EMP-001, Sarah Lin, Sales\nEMP-002, Ken Wu, Operations"}
                  className="w-full p-3 border border-[#E4E4E7] rounded-lg text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => void importBulkEmployees()}
                  data-testid="bulk-import-btn"
                  className="px-3.5 py-1.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] text-xs font-semibold hover:bg-zinc-100"
                >
                  Import Lines to Roster
                </button>
              </div>

              <div className="border border-[#E4E4E7] rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFAFA] uppercase text-zinc-500 border-b border-[#E4E4E7]">
                    <tr>
                      <th className="px-4 py-2.5">Employee ID</th>
                      <th className="px-4 py-2.5">Name</th>
                      <th className="px-4 py-2.5">Department</th>
                      <th className="px-4 py-2.5">Email (Optional)</th>
                      <th className="px-4 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {employeesOnly.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-2 font-mono font-bold text-[#09090B]">{m.employeeCode || m.id}</td>
                        <td className="px-4 py-2 font-semibold text-[#09090B]">{m.displayName}</td>
                        <td className="px-4 py-2 text-zinc-600">{m.teamId}</td>
                        <td className="px-4 py-2 font-mono text-zinc-500">{m.email || "--"}</td>
                        <td className="px-4 py-2 text-right">
                          <button type="button" onClick={() => void removeMember(m.id)} className="text-zinc-400 hover:text-rose-600">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {employeesOnly.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-zinc-400">
                          No employees added yet. Add rows above or click &ldquo;Fill 5 Sample Employee Rows&rdquo;.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between">
                <button type="button" onClick={() => setStep(2)} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-[#E4E4E7] text-xs font-semibold">
                  <ArrowLeft className="w-3.5 h-3.5" /> Back
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveRosterAndContinue()}
                  data-testid="save-roster-next-btn"
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  {saving ? "Syncing..." : `Save Roster (${employeesOnly.length}) & Continue`} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4 */}
          {step === 4 && (
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#09090B]">
                    {tx("Step 4: Pair Employee Computers & Launch", "第 4 步：安装配对员工电脑并启动看板", "第 4 步：安裝配對員工電腦並啟動看板")}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    {tx(
                      "Each employee installs BOOM TEAM Desktop Agent (v1.1.4) and connects using Company ID",
                      "每位员工安装 BOOM TEAM 电脑客户端 (v1.1.4)，填入公司 ID",
                      "每位員工安裝 BOOM TEAM 電腦客戶端 (v1.1.4)，填入公司 ID"
                    )}{" "}
                    <strong>{companyId}</strong> + {tx("their Employee ID.", "对应员工编号即可实时回传。", "對應員工編號即可即時回傳。")}
                  </p>
                </div>
                <div className="flex gap-2">
                  <a
                    href={WINDOWS_EXE_URL}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                  >
                    <Download className="w-3.5 h-3.5" /> Windows .EXE
                  </a>
                  <a
                    href={MAC_DMG_URL}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-semibold hover:bg-zinc-50"
                  >
                    <Download className="w-3.5 h-3.5" /> macOS .DMG
                  </a>
                  <button
                    type="button"
                    onClick={() => void refreshConnectionStatus()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-semibold hover:bg-zinc-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh Status
                  </button>
                </div>
              </div>

              <div className="border border-[#E4E4E7] rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFAFA] uppercase text-zinc-500 border-b border-[#E4E4E7]">
                    <tr>
                      <th className="px-4 py-2.5">Employee ID</th>
                      <th className="px-4 py-2.5">Name</th>
                      <th className="px-4 py-2.5">Setup Status</th>
                      <th className="px-4 py-2.5 text-right">Rollout Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {employeesOnly.map((m) => {
                      const isLive = onlineIds.has(m.id);
                      const isPaired = Boolean(m.deviceId) || isLive;
                      return (
                        <tr key={m.id}>
                          <td className="px-4 py-2.5 font-mono font-bold text-[#09090B]">
                            {m.employeeCode || m.id}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-[#09090B]">{m.displayName}</td>
                          <td className="px-4 py-2.5">
                            {isLive ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3 h-3" /> Live Tracking
                              </span>
                            ) : isPaired ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-700 font-semibold">
                                Paired (Offline)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-semibold">
                                Pending Setup
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => copyEmployeeInvite(m)}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded border border-[#E4E4E7] bg-[#FAFAFA] hover:border-[#FF6600] font-semibold"
                            >
                              <Copy className="w-3 h-3" />
                              {copiedId === m.id ? "Copied!" : "Copy Setup Message"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-between items-center pt-2">
                <button type="button" onClick={() => setStep(3)} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-[#E4E4E7] text-xs font-semibold">
                  <ArrowLeft className="w-3.5 h-3.5" /> Edit Roster
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void finishSetupAndOpenDashboard()}
                  data-testid="finish-onboarding-btn"
                  className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  {saving ? "Activating..." : "Complete Setup & Unlock Analytics"} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </AnalyticsGate>
    </AppShell>
  );
}
