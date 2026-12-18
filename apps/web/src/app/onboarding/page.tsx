"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { OrgMember } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { GuidedArrow } from "@/components/GuidedArrow";
import { SectionTabs } from "@/components/SectionTabs";
import {
  WorkingHoursControl,
  WorkingHoursScheduleValue,
} from "@/components/WorkingHoursControl";
import { useToast } from "@/components/ToastProvider";
import {
  buildGumroadCheckoutUrl,
  calculateSubscriptionPricing,
  db,
  detectLocalTimeZone,
  hashAgentLockPassword,
  normalizeTrackingPolicy,
} from "@/lib/db";
import { useLatestAgentRelease } from "@/lib/agentRelease";
import { SetupLanguageSelector, useI18n } from "@/lib/i18n";
import { pullRemoteOrgConfig, pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { getTrialStatus, GUMROAD_CHECKOUT_URL } from "@/lib/subscription";
import { SetupThemeSelector } from "@/lib/theme";
import { useWorkspace } from "@/lib/workspaceContext";

const TEAM_SIZE_PRESETS = [1, 3, 5, 10, 25, 50];

export default function OnboardingPage() {
  const router = useRouter();
  const { tx } = useI18n();
  const agentRelease = useLatestAgentRelease();
  const { pushToast } = useToast();
  const {
    session,
    members,
    livePeers,
    simulatorActive,
    demoSandbox,
    enterDemoMode,
    completeWorkspaceSetup,
    refreshVault,
    bumpDemoVersion,
    vaultVersion,
  } = useWorkspace();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [stepInitialized, setStepInitialized] = useState(false);

  // Step 1: Workspace Name, Expected Team Size N & Policy Defaults
  const [workspaceName, setWorkspaceName] = useState("");
  const [expectedSeats, setExpectedSeats] = useState<number>(5);
  const [showAdvancedPolicy, setShowAdvancedPolicy] = useState(false);
  const [scheduleVal, setScheduleVal] = useState<WorkingHoursScheduleValue>(() => ({
    timezone: detectLocalTimeZone(),
    workStart: "09:00",
    workEnd: "18:00",
    workDays: [1, 2, 3, 4, 5],
    applyWorkingHoursToCalculations: true,
    breakEnabled: true,
    breakStart: "12:00",
    breakEnd: "13:00",
  }));
  const [idleSec, setIdleSec] = useState(300);
  const [shotSec, setShotSec] = useState(900);
  const [blurEnabled, setBlurEnabled] = useState(false);
  const [lockPassword, setLockPassword] = useState("");

  // Step 2: Add / Invite Employees
  const [newEmpCode, setNewEmpCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newTeam, setNewTeam] = useState("Sales");
  const [bulkText, setBulkText] = useState("");

  // Step 4: Optional Gumroad Subscription
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">("monthly");
  const [checkoutSeats, setCheckoutSeats] = useState<number>(5);

  const [statusMsg, setStatusMsg] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [saving, setSaving] = useState(false);
  const [step1Saved, setStep1Saved] = useState(false);

  useEffect(() => {
    if (!session) return;
    setWorkspaceName(session.orgName || "");
    const initialSeats = Math.max(
      1,
      session.expectedSeats ?? Math.max(5, members.length)
    );
    setExpectedSeats(initialSeats);
    setCheckoutSeats(initialSeats);
    if (session.policy) {
      setScheduleVal({
        timezone: session.policy.timezone || detectLocalTimeZone(),
        workStart: session.policy.workStart || "09:00",
        workEnd: session.policy.workEnd || "18:00",
        workDays:
          Array.isArray(session.policy.workDays) && session.policy.workDays.length > 0
            ? session.policy.workDays
            : [1, 2, 3, 4, 5],
        applyWorkingHoursToCalculations:
          session.policy.applyWorkingHoursToCalculations ?? initialSeats > 1,
        breakEnabled: session.policy.breakEnabled ?? initialSeats > 1,
        breakStart: session.policy.breakStart || "12:00",
        breakEnd: session.policy.breakEnd || "13:00",
      });
      setIdleSec(session.policy.idleThresholdSec);
      setShotSec(session.policy.screenshotIntervalSec);
      setBlurEnabled(session.policy.blurEnabled);
    }
    if (!stepInitialized) {
      const persisted = session.onboardingStep;
      if (persisted && persisted >= 1 && persisted <= 4) {
        setStep(persisted as 1 | 2 | 3 | 4);
      }
      if ((persisted ?? 1) > 1 || session.setupCompleted) {
        setStep1Saved(true);
      }
      setStepInitialized(true);
    }
  }, [session, vaultVersion, members.length, stepInitialized]);

  useEffect(() => {
    if (!newEmpCode) {
      setNewEmpCode(`EMP-${String(members.length + 1).padStart(3, "0")}`);
    }
  }, [members.length, newEmpCode]);

  const companyId = session?.inviteCode || "";
  const orgName = workspaceName.trim() || session?.orgName || "Your Company";
  const employeesOnly = members.filter((m) => m.id !== session?.currentUser.id);
  const onlineIds = useMemo(() => new Set(livePeers.map((p) => p.employeeId)), [livePeers]);
  const pairedOrOnlineCount = useMemo(
    () =>
      members.filter((m) => Boolean(m.deviceId) || onlineIds.has(m.id)).length,
    [members, onlineIds]
  );
  const liveDataFlowing = livePeers.length > 0 || pairedOrOnlineCount > 0;

  const trial = getTrialStatus(session, simulatorActive);
  const pricing = calculateSubscriptionPricing(checkoutSeats, billingCycle);
  const gumroadDynamicUrl = buildGumroadCheckoutUrl({
    productUrl: GUMROAD_CHECKOUT_URL,
    quantity: pricing.seatCount,
    email: session?.currentUser?.email,
    workspaceId: session?.orgId,
  });

  // Step completion flags (drive animated GuidedArrow visibility — arrows disappear automatically once done!)
  const step1Done = step1Saved || (session?.onboardingStep ?? 1) >= 2 || Boolean(session?.setupCompleted);
  const step2Done = employeesOnly.length > 0;
  const step3Done = liveDataFlowing || simulatorActive;
  const step4Done = Boolean(session?.onboardingCompletedAt) || Boolean(session?.setupCompleted) || trial.isPaid;

  async function persistOnboardingState(patch: {
    orgName?: string;
    expectedSeats?: number;
    onboardingStep?: number;
    onboardingCompletedAt?: number | null;
    setupCompleted?: boolean;
    policy?: NonNullable<typeof session>["policy"];
  }) {
    if (!session) return;
    if (simulatorActive && demoSandbox) {
      if (patch.orgName !== undefined) demoSandbox.session.orgName = patch.orgName;
      if (patch.expectedSeats !== undefined) demoSandbox.session.expectedSeats = patch.expectedSeats;
      if (patch.onboardingStep !== undefined) demoSandbox.session.onboardingStep = patch.onboardingStep;
      if (patch.onboardingCompletedAt !== undefined) {
        demoSandbox.session.onboardingCompletedAt = patch.onboardingCompletedAt;
      }
      if (patch.setupCompleted !== undefined) demoSandbox.session.setupCompleted = patch.setupCompleted;
      if (patch.policy !== undefined) demoSandbox.session.policy = patch.policy;
      bumpDemoVersion();
      return;
    }
    await db.sessions.update("active", patch);
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
  }

  async function saveStep1AndContinue() {
    if (!session) return;
    setSaving(true);
    setStatusMsg("");
    try {
      const cleanSeats = Math.max(1, Math.min(10000, Math.floor(expectedSeats || 5)));
      const cleanName = workspaceName.trim() || session.orgName;
      const nextLockHash = lockPassword.trim()
        ? await hashAgentLockPassword(lockPassword.trim())
        : (session.policy.agentLockPasswordHash ?? null);
      const nextPolicy = normalizeTrackingPolicy({
        ...session.policy,
        timezone: scheduleVal.timezone || detectLocalTimeZone(),
        workStart: scheduleVal.workStart,
        workEnd: scheduleVal.workEnd,
        workDays: scheduleVal.workDays,
        applyWorkingHoursToCalculations: scheduleVal.applyWorkingHoursToCalculations,
        breakEnabled: Boolean(scheduleVal.breakEnabled),
        breakStart: scheduleVal.breakStart || "12:00",
        breakEnd: scheduleVal.breakEnd || "13:00",
        idleThresholdSec: idleSec,
        screenshotIntervalSec: shotSec,
        blurEnabled,
        agentLockPasswordHash: nextLockHash,
        hasAgentLockPassword: Boolean(nextLockHash),
      });
      await persistOnboardingState({
        orgName: cleanName,
        expectedSeats: cleanSeats,
        onboardingStep: Math.max(2, session.onboardingStep ?? 1),
        policy: nextPolicy,
      });
      setExpectedSeats(cleanSeats);
      setCheckoutSeats(cleanSeats);
      setStep1Saved(true);
      pushToast(
        tx(
          `Workspace saved (${cleanSeats} expected seats).`,
          `工作区已保存（预计 ${cleanSeats} 名员工）。`,
          `工作區已儲存（預計 ${cleanSeats} 位員工）。`
        ),
        "success"
      );
      setStep(2);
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
      setStatusMsg(
        tx(
          "Please enter both Employee ID and Employee Name.",
          "请同时输入员工编号与姓名。",
          "請同時輸入員工編號與姓名。"
        )
      );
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
      isSuperAdmin: false,
    };
    if (simulatorActive && demoSandbox) {
      demoSandbox.members.push(member);
      setNewName("");
      setNewEmail("");
      setNewEmpCode(`EMP-${String(members.length + 2).padStart(3, "0")}`);
      bumpDemoVersion();
      pushToast(tx(`Added ${member.displayName} (${code}).`, `已添加 ${member.displayName} (${code})。`, `已新增 ${member.displayName} (${code})。`), "success");
      return;
    }
    await db.members.put(member);
    setNewName("");
    setNewEmail("");
    setNewEmpCode(`EMP-${String(members.length + 2).padStart(3, "0")}`);
    await refreshVault();
    pushToast(tx(`Added ${member.displayName} (${code}).`, `已添加 ${member.displayName} (${code})。`, `已新增 ${member.displayName} (${code})。`), "success");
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
        isSuperAdmin: false,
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
      const msg = tx(
        `Added ${toAdd.length} employees to roster.`,
        `已批量导入 ${toAdd.length} 名员工。`,
        `已批次匯入 ${toAdd.length} 名員工。`
      );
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

  async function saveStep2AndContinue() {
    setSaving(true);
    try {
      const targetSeats = Math.max(expectedSeats, employeesOnly.length || 1);
      setCheckoutSeats(targetSeats);
      await persistOnboardingState({
        expectedSeats: targetSeats,
        onboardingStep: Math.max(3, session?.onboardingStep ?? 2),
      });
      setStep(3);
    } finally {
      setSaving(false);
    }
  }

  async function refreshConnectionStatus() {
    setSaving(true);
    try {
      if (!simulatorActive) {
        await pullRemoteOrgConfig();
        await refreshVault();
      }
      pushToast(
        liveDataFlowing
          ? tx("Live workstation telemetry detected!", "已检测到员工电脑实时回传数据！", "已偵測到員工電腦即時回傳資料！")
          : tx("Checked for live heartbeats. Install the desktop agent on 1 PC or try Sample Data.", "已检查连接状态。请在 1 台电脑安装客户端，或点击体验示例数据。", "已檢查連線狀態。請在 1 台電腦安裝客戶端，或點擊體驗範例資料。"),
        liveDataFlowing ? "success" : "info"
      );
    } finally {
      setSaving(false);
    }
  }

  async function goToStep4() {
    setSaving(true);
    try {
      await persistOnboardingState({
        onboardingStep: 4,
      });
      setStep(4);
    } finally {
      setSaving(false);
    }
  }

  async function finishSetupAndOpenDashboard() {
    setSaving(true);
    try {
      const now = Math.floor(Date.now() / 1000);
      await completeWorkspaceSetup();
      await persistOnboardingState({
        expectedSeats: Math.max(1, checkoutSeats),
        onboardingStep: 4,
        onboardingCompletedAt: now,
        setupCompleted: true,
      });
      router.push("/dashboard");
    } finally {
      setSaving(false);
    }
  }

  function copyEmployeeInvite(m: OrgMember) {
    const empCode = m.employeeCode || m.email || m.id;
    const deepLink = `boomteam://pair?company=${encodeURIComponent(companyId)}&emp=${encodeURIComponent(empCode)}`;
    const txt = [
      `Hi ${m.displayName} — please install BOOM TEAM Desktop Tracker for ${orgName}:`,
      `• Windows installer (v${agentRelease.version}): ${agentRelease.windowsUrl}`,
      `• macOS installer (v${agentRelease.version}): ${agentRelease.macUrl}`,
      `• Enter Company Account ID: ${companyId}  |  Employee ID: ${empCode}`,
      `• Or 1-Click Connect after install: ${deepLink}`,
    ].join("\n");
    void navigator.clipboard.writeText(txt);
    setCopiedId(m.id);
    pushToast(
      tx(
        `Copied install & pair kit for ${m.displayName}.`,
        `已复制 ${m.displayName} 的安装配对指引。`,
        `已複製 ${m.displayName} 的安裝配對指引。`
      ),
      "success"
    );
    setTimeout(() => setCopiedId(""), 2000);
  }

  const stepsMeta = [
    {
      num: 1 as const,
      title: tx("1. Workspace & Team Size", "1. 工作区与团队规模", "1. 工作區與團隊規模"),
      done: step1Done,
    },
    {
      num: 2 as const,
      title: tx("2. Add Employee & Install", "2. 添加员工与下载客户端", "2. 新增員工與下載客戶端"),
      done: step2Done,
    },
    {
      num: 3 as const,
      title: tx("3. Verify Live Data", "3. 验证实时数据回传", "3. 驗證即時資料回傳"),
      done: step3Done,
    },
    {
      num: 4 as const,
      title: tx("4. Activate Plan / Launch", "4. 订阅激活 / 开启看板", "4. 訂閱啟用 / 開啟看板"),
      done: step4Done,
    },
  ];

  const completedCount = stepsMeta.filter((s) => s.done).length;

  return (
    <AppShell>
      <AnalyticsGate requireSetup={false}>
        <div className="max-w-4xl mx-auto space-y-5" data-testid="onboarding-launchpad">
          <SectionTabs group="workspace" />

          {/* Launchpad Hero Header */}
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between flex-wrap gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] text-[11px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  {tx("BUSINESS OWNER LAUNCHPAD", "企业主引导启动台", "企業主引導啟動台")}
                </span>
                <h1 className="text-xl sm:text-2xl font-black text-[#09090B] mt-1.5">
                  {tx(
                    `Launch ${orgName} in 4 Guided Steps`,
                    `4 步开启 ${orgName} 团队效率追踪`,
                    `4 步開啟 ${orgName} 團隊效率追蹤`
                  )}
                </h1>
                <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                  {tx(
                    "Your progress is saved automatically. Complete each step below — animated arrows disappear as you finish.",
                    "您的配置进度会自动保存。按下方引导完成每一步，完成后橙色指引箭头会自动隐藏。",
                    "您的設定進度會自動儲存。按下方引導完成每一步，完成後橙色指引箭頭會自動隱藏。"
                  )}
                </p>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs font-bold text-zinc-500">
                  {tx("Setup Progress", "完成进度", "完成進度")}
                </div>
                <div className="text-xl font-black font-mono text-[#FF6600] tabular-nums">
                  {completedCount}/4
                </div>
              </div>
            </div>

            {/* 4-Step Horizontal Progress Stepper */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {stepsMeta.map((s) => (
                <button
                  key={s.num}
                  type="button"
                  data-testid={`onboarding-stepper-${s.num}`}
                  onClick={() => setStep(s.num)}
                  className={`min-h-[46px] px-3 py-2.5 rounded-xl border text-xs font-bold text-left flex items-center justify-between gap-2 transition-all ${
                    step === s.num
                      ? "bg-[#FF6600] text-white border-[#FF6600] shadow-sm"
                      : s.done
                        ? "bg-[#09090B] text-white border-[#09090B]"
                        : "bg-[#F8F9FC] text-zinc-700 border-[#E5E7EB] hover:border-[#FF6600]"
                  }`}
                >
                  <span className="truncate">{s.title}</span>
                  {s.done && (
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        step === s.num ? "text-white" : "text-[#22C55E]"
                      }`}
                    />
                  )}
                </button>
              ))}
            </div>
          </div>

          {statusMsg && (
            <div className="bg-[#FFF3EB] border border-[#FFD5B8] text-[#09090B] rounded-xl px-4 py-2.5 text-xs font-semibold">
              {statusMsg}
            </div>
          )}

          {/* STEP 1: WORKSPACE & TEAM SIZE */}
          {step === 1 && (
            <div
              data-testid="onboarding-step-1"
              className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div>
                  <h2 className="text-base font-black text-[#09090B]">
                    {tx("Step 1: Workspace Name & Expected Team Size", "第 1 步：确认公司名称与预计团队规模", "第 1 步：確認公司名稱與預計團隊規模")}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    {tx(
                      "Choose how many employees you plan to track. This pre-fills your seat quota and checkout calculator automatically.",
                      "设定您预计监控的员工数量，系统将自动同步您的席位配额与订阅测算。",
                      "設定您預計監控的員工數量，系統將自動同步您的席位配額與訂閱試算。"
                    )}
                  </p>
                </div>
                <ShieldCheck className="w-6 h-6 text-[#FF6600] shrink-0" />
              </div>

              {/* Global Setup Language & Light/Dark Appearance Selection */}
              <div className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="text-xs font-bold text-[#09090B]">
                      {tx("Language & Appearance", "系统显示语言与亮/暗外观", "系統顯示語言與淺/深色外觀")}
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      {tx(
                        "Choose your workspace display language and Light/Dark theme. You can switch anytime from the top bar.",
                        "选择您的工作台语言与亮色/暗黑模式，后续可随时在顶部玻璃下拉菜单或设置中一键切换。",
                        "選擇您的工作台語言與淺色/深色模式，日後可隨時於頂部玻璃下拉選單或設定中一鍵切換。"
                      )}
                    </p>
                  </div>
                  <SetupThemeSelector />
                </div>
                <SetupLanguageSelector compact />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                    {tx("Company / Workspace Name", "公司 / 工作区名称", "公司 / 工作區名稱")}
                  </label>
                  <input
                    type="text"
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    data-testid="onboarding-workspace-name"
                    className="w-full min-h-[44px] px-3.5 py-2 border border-[#E5E7EB] rounded-xl text-base sm:text-sm font-semibold focus:border-[#FF6600] outline-none"
                  />
                </div>

                <div className="p-3.5 rounded-xl bg-[#FFF3EB] border border-[#FFD5B8]">
                  <div className="text-[11px] font-bold text-[#FF6600] uppercase">
                    {tx("Company Account ID (For Employee Pairing)", "公司账号 ID（员工配对专用）", "公司帳號 ID（員工配對專用）")}
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-xl font-black font-mono text-[#FF6600] tracking-wider tabular-nums">
                      {companyId}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(companyId);
                        pushToast(tx("Copied Company Account ID.", "已复制公司账号 ID。", "已複製公司帳號 ID。"), "success");
                      }}
                      className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1 px-3 py-1 rounded-xl sm:rounded-lg bg-white text-[#FF6600] border border-[#FFD5B8] text-xs font-bold hover:bg-orange-50"
                    >
                      <Copy className="w-3.5 h-3.5" /> {tx("Copy", "复制", "複製")}
                    </button>
                  </div>
                </div>
              </div>

              {/* Expected Team Size N */}
              <div className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="text-xs font-bold text-[#09090B]">
                    {tx("Expected Team Size (Tracked Employees)", "预计监控的员工人数", "預計監控的員工人數")}
                  </label>
                  <span className="text-xs font-mono font-bold text-[#FF6600] tabular-nums">
                    {expectedSeats} {tx("seats", "个席位", "個席位")} · ${expectedSeats * 10}/mo {tx("after 7-day trial", "（7 天试用后）", "（7 天試用後）")}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {TEAM_SIZE_PRESETS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setExpectedSeats(n);
                        setCheckoutSeats(n);
                        setScheduleVal((prev) =>
                          n === 1
                            ? {
                                ...prev,
                                applyWorkingHoursToCalculations: false,
                                breakEnabled: false,
                              }
                            : {
                                ...prev,
                                applyWorkingHoursToCalculations: true,
                                breakEnabled: true,
                                breakStart: prev.breakStart || "12:00",
                                breakEnd: prev.breakEnd || "13:00",
                              }
                        );
                      }}
                      className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl sm:rounded-lg border text-xs font-mono font-bold tabular-nums transition-colors ${
                        expectedSeats === n
                          ? "bg-[#09090B] text-white border-[#09090B]"
                          : "bg-white text-zinc-700 border-[#E5E7EB] hover:border-[#FF6600]"
                      }`}
                    >
                      {n === 1
                        ? tx("1 (Solo / 24h)", "1 人（一人公司）", "1 人（一人公司）")
                        : `${n} ${tx("seats", "人", "人")}`}
                    </button>
                  ))}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={1000}
                    aria-label="Custom Expected Team Size"
                    data-testid="onboarding-expected-seats"
                    value={expectedSeats}
                    onChange={(e) => {
                      const v = Math.max(1, Number(e.target.value) || 1);
                      setExpectedSeats(v);
                      setCheckoutSeats(v);
                    }}
                    className="w-24 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-base sm:text-xs font-mono font-bold tabular-nums"
                  />
                </div>
              </div>

              {/* Manager Lock Password (Anti-Uninstall & Anti-Stop) */}
              <div className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-bold text-[#09090B]">
                    {tx(
                      "Employee PC Lock Password (Prevent Uninstall & Stop)",
                      "员工电脑管理密码（防止员工卸载或关闭追踪）",
                      "員工電腦管理密碼（防止員工解除安裝或關閉追蹤）"
                    )}
                  </label>
                  {session?.policy?.agentLockPasswordHash && (
                    <span className="px-2 py-0.5 rounded-full bg-[#DCFCE7] text-emerald-800 text-[10px] font-bold">
                      {tx("Lock Active", "已开启密码保护", "已開啟密碼保護")}
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={lockPassword}
                  onChange={(e) => setLockPassword(e.target.value)}
                  data-testid="onboarding-lock-password"
                  placeholder={
                    session?.policy?.agentLockPasswordHash
                      ? tx("Leave blank to keep existing password, or enter new...", "留空保持现有密码，或输入新密码...", "留空保持現有密碼，或輸入新密碼...")
                      : tx("Optional: set a password employees need to pause/quit/uninstall", "可选：设置员工暂停、退出或卸载软件时必须输入的管理密码", "選用：設定員工暫停、退出或解除安裝軟體時必須輸入的管理密碼")
                  }
                  className="w-full min-h-[44px] px-3.5 py-2 border border-[#E5E7EB] rounded-xl bg-white text-base sm:text-xs"
                />
              </div>

              {/* Company Timezone & Dual-Point Working Hours Schedule */}
              <WorkingHoursControl compact value={scheduleVal} onChange={setScheduleVal} />

              {/* Collapsible Policy Fine-Tuning */}
              <div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedPolicy((v) => !v)}
                  className="min-h-[44px] sm:min-h-0 inline-flex items-center text-xs font-bold text-zinc-700 hover:text-[#FF6600] underline"
                >
                  {showAdvancedPolicy
                    ? tx("Hide idle & screenshot fine-tuning", "隐藏空闲与截图高级参数", "隱藏閒置與截圖進階參數")
                    : tx("Customize idle threshold & screenshot frequency (Optional)", "自定义空闲阈值与截图频率（可选）", "自訂閒置閾值與截圖頻率（選用）")}
                </button>
                {showAdvancedPolicy && (
                  <div className="mt-3 p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block font-semibold text-zinc-700 mb-1">Idle Threshold</label>
                      <select value={idleSec} onChange={(e) => setIdleSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E5E7EB] rounded-lg bg-white">
                        <option value={180}>3 minutes</option>
                        <option value={300}>5 minutes (Recommended)</option>
                        <option value={600}>10 minutes</option>
                        <option value={900}>15 minutes</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-zinc-700 mb-1">Screenshot Interval</label>
                      <select value={shotSec} onChange={(e) => setShotSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E5E7EB] rounded-lg bg-white">
                        <option value={900}>Every 15 min + Distraction Trigger (Recommended)</option>
                        <option value={600}>Every 10 min</option>
                        <option value={300}>Every 5 min</option>
                        <option value={0}>Off (Activity Only)</option>
                      </select>
                    </div>
                    <label className="sm:col-span-2 flex items-center gap-2 font-medium text-zinc-700 pt-1">
                      <input type="checkbox" checked={blurEnabled} onChange={(e) => setBlurEnabled(e.target.checked)} />
                      {tx("Apply optional 6px local privacy blur on screenshots", "在本地对截图启用 6px 隐私模糊（默认清晰）", "在本地對截圖啟用 6px 隱私模糊（預設清晰）")}
                    </label>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 flex-wrap pt-2">
                {!step1Done && (
                  <GuidedArrow
                    direction="right"
                    label={tx("Save team size & continue", "确认规模并进入下一步", "確認規模並進入下一步")}
                  />
                )}
                <button
                  type="button"
                  disabled={saving}
                  data-testid="onboarding-step1-next"
                  onClick={() => void saveStep1AndContinue()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00] disabled:opacity-60"
                >
                  {saving
                    ? tx("Saving...", "保存中...", "儲存中...")
                    : tx("Save & Add First Employee", "保存并添加首位员工", "儲存並新增首位員工")}{" "}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: ADD / INVITE FIRST EMPLOYEE & INSTALL TRACKER */}
          {step === 2 && (
            <div
              data-testid="onboarding-step-2"
              className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div>
                  <h2 className="text-base font-black text-[#09090B]">
                    {tx(
                      `Step 2: Add Employees & Install Desktop Tracker (v${agentRelease.version})`,
                      `第 2 步：添加员工编号并安装桌面客户端 (v${agentRelease.version})`,
                      `第 2 步：新增員工編號並安裝桌面客戶端 (v${agentRelease.version})`
                    )}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    {tx(
                      `Assign each employee an Employee ID (work email optional), then download BOOM TEAM v${agentRelease.version} (auto-updates silently on new releases) or copy their 1-click invite kit.`,
                      `为每位员工分配编号（邮箱选填），下载 v${agentRelease.version} 客户端（发布新版本时将自动静默升级）或复制一键配对指引发送给员工。`,
                      `為每位員工分配編號（信箱選填），下載 v${agentRelease.version} 客戶端（發佈新版本時將自動靜默升級）或複製一鍵配對指引傳送給員工。`
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <a
                    href={agentRelease.windowsUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800"
                  >
                    <Download className="w-3.5 h-3.5 text-[#FF6600]" /> Windows .EXE
                  </a>
                  <a
                    href={agentRelease.macUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E5E7EB] bg-white text-xs font-bold hover:border-[#FF6600]"
                  >
                    <Download className="w-3.5 h-3.5" /> macOS .DMG
                  </a>
                </div>
              </div>

              {!step2Done && (
                <div>
                  <GuidedArrow
                    direction="down"
                    label={tx(
                      "Add your first employee below (or click Fill 5 Sample Rows)",
                      "在下方添加首位员工（或点击一键填充 5 名示例员工）",
                      "在下方新增首位員工（或點擊一鍵填充 5 位範例員工）"
                    )}
                  />
                </div>
              )}

              <form onSubmit={(e) => void addSingleEmployee(e)} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                <input
                  type="text"
                  autoCapitalize="characters"
                  value={newEmpCode}
                  onChange={(e) => setNewEmpCode(e.target.value.toUpperCase())}
                  placeholder="EMP-001"
                  aria-label="Employee ID"
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs font-mono uppercase"
                />
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  data-testid="onboarding-emp-name-input"
                  placeholder={tx("Employee Name *", "员工姓名 *", "員工姓名 *")}
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs"
                />
                <input
                  type="text"
                  value={newTeam}
                  onChange={(e) => setNewTeam(e.target.value)}
                  placeholder={tx("Team / Dept", "部门", "部門")}
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs"
                />
                <input
                  type="email"
                  inputMode="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder={tx("Email (optional)", "邮箱（选填）", "信箱（選填）")}
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs"
                />
                <button
                  type="submit"
                  data-testid="onboarding-add-emp-btn"
                  className="min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl sm:rounded-lg bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800"
                >
                  + {tx("Add Employee", "添加员工", "新增員工")}
                </button>
              </form>

              <div className="p-3.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-bold text-zinc-700">
                    {tx("Quick Bulk Import (Employee ID, Name, Department)", "批量粘贴导入（员工编号, 姓名, 部门）", "批次貼上匯入（員工編號, 姓名, 部門）")}
                  </span>
                  <button
                    type="button"
                    onClick={fillStarterTemplate}
                    data-testid="fill-starter-employees-btn"
                    className="min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1 px-3 py-1 rounded-xl sm:rounded-lg bg-[#FFF3EB] text-[#FF6600] border border-[#FFD5B8] text-xs sm:text-[11px] font-bold hover:bg-orange-100"
                  >
                    <Users className="w-3.5 h-3.5" /> {tx("Fill 5 Sample Rows", "一键填充 5 人示例", "一鍵填充 5 人範例")}
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={"EMP-001, Sarah Lin, Sales\nEMP-002, Ken Wu, Operations"}
                  className="w-full p-2.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs font-mono bg-white"
                />
                {bulkText.trim() && (
                  <button
                    type="button"
                    onClick={() => void importBulkEmployees()}
                    data-testid="bulk-import-btn"
                    className="min-h-[44px] sm:min-h-[36px] px-4 py-1.5 rounded-xl sm:rounded-lg bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800"
                  >
                    {tx("Import Lines to Roster", "确认批量导入", "確認批次匯入")}
                  </button>
                )}
              </div>

              <div className="border border-[#E5E7EB] rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8F9FC] uppercase text-zinc-600 border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-2.5">Employee ID</th>
                      <th className="px-4 py-2.5">Name</th>
                      <th className="px-4 py-2.5">Team</th>
                      <th className="px-4 py-2.5 text-right">Invite Kit &amp; Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {employeesOnly.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5 font-mono font-bold text-[#09090B]">{m.employeeCode || m.id}</td>
                        <td className="px-4 py-2.5 font-semibold text-[#09090B]">{m.displayName}</td>
                        <td className="px-4 py-2.5 text-zinc-600">{m.teamId}</td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => copyEmployeeInvite(m)}
                              className="min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1 px-3 sm:px-2.5 py-1 rounded-xl sm:rounded border border-[#E5E7EB] bg-[#F8F9FC] hover:border-[#FF6600] font-semibold"
                            >
                              <Copy className="w-3 h-3" />
                              {copiedId === m.id ? tx("Copied!", "已复制!", "已複製!") : tx("Copy Invite Kit", "复制配对指引", "複製配對指引")}
                            </button>
                            <button
                              type="button"
                              onClick={() => void removeMember(m.id)}
                              className="w-11 h-11 sm:w-8 sm:h-8 grid place-items-center rounded-xl sm:rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50"
                              aria-label={`Remove ${m.displayName}`}
                            >
                              <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {employeesOnly.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-zinc-500">
                          {tx("No employees added yet.", "暂未添加员工。", "尚未新增員工。")}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="min-h-[44px] inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-[#E5E7EB] text-xs font-semibold hover:bg-zinc-50"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> {tx("Back", "上一步", "上一步")}
                </button>
                <div className="flex items-center gap-3">
                  {step2Done && (
                    <GuidedArrow
                      direction="right"
                      label={tx("Roster ready! Verify live data next", "名单就绪！前往验证实时数据", "名單就緒！前往驗證即時資料")}
                    />
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveStep2AndContinue()}
                    data-testid="save-roster-next-btn"
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                  >
                    {saving
                      ? tx("Syncing...", "同步中...", "同步中...")
                      : tx(`Save Roster (${employeesOnly.length}) & Verify Data`, `保存名单 (${employeesOnly.length}人) 并验证回传`, `儲存名單 (${employeesOnly.length}人) 並驗證回傳`)}{" "}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: VERIFY LIVE DATA FLOWING (OR PREVIEW WITH SAMPLE DATA) */}
          {step === 3 && (
            <div
              data-testid="onboarding-step-3"
              className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div>
                  <h2 className="text-base font-black text-[#09090B]">
                    {tx("Step 3: Verify Live Data Flowing", "第 3 步：验证电脑实时数据回传", "第 3 步：驗證電腦即時資料回傳")}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    {tx(
                      "Check that at least one employee desktop is sending live heartbeats — or click Preview with Sample Data to explore dashboards immediately.",
                      "确认至少有一台员工电脑开始回传实时心跳数据，或一键开启隔离示例预览提前体验完整看板。",
                      "確認至少有一台員工電腦開始回傳即時心跳資料，或一鍵開啟隔離範例預覽提前體驗完整看板。"
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void refreshConnectionStatus()}
                  data-testid="onboarding-check-heartbeat-btn"
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-bold hover:border-[#FF6600]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${saving ? "animate-spin" : ""}`} />
                  {tx("Check Live Heartbeats", "检测实时心跳", "偵測即時心跳")}
                </button>
              </div>

              <div
                className={`rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  liveDataFlowing
                    ? "bg-[#DCFCE7]/60 border-emerald-200"
                    : "bg-[#F8F9FC] border-[#E5E7EB]"
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${
                      liveDataFlowing
                        ? "bg-[#22C55E] text-white"
                        : "bg-[#09090B] text-[#FF6600]"
                    }`}
                  >
                    <Radio className={`w-5 h-5 ${liveDataFlowing ? "animate-pulse" : ""}`} />
                  </div>
                  <div>
                    <div className="text-sm font-black text-[#09090B]">
                      {liveDataFlowing
                        ? tx(
                            `Live Telemetry Connected (${livePeers.length} online, ${pairedOrOnlineCount} paired)`,
                            `已检测到实时回传数据（${livePeers.length} 台在线，${pairedOrOnlineCount} 台已配对）`,
                            `已偵測到即時回傳資料（${livePeers.length} 台上線，${pairedOrOnlineCount} 台已配對）`
                          )
                        : tx(
                            "Waiting for first desktop heartbeat...",
                            "正在等待首台员工电脑回传心跳...",
                            "正在等待首台員工電腦回傳心跳..."
                          )}
                    </div>
                    <p className="text-xs text-zinc-600 mt-1">
                      {liveDataFlowing
                        ? tx(
                            "Real-time window tracking, 24h timelines, and distraction captures are flowing directly to your browser vault.",
                            "软件轨迹、24 小时时间轴与分心截图已开始实时同步至您的管理端。",
                            "軟件軌跡、24 小時時間軸與分心截圖已開始即時同步至您的管理端。"
                          )
                        : tx(
                            "Not at an employee desk right now? Launch our isolated Sample Data Preview to inspect live employee cards and timelines without modifying your company account.",
                            "暂时还没在员工电脑上安装？点击右侧按钮即可安全预览虚拟团队数据（绝不污染您的真实企业账号）。",
                            "暫時還沒在員工電腦上安裝？點擊右側按鈕即可安全預覽虛擬團隊資料（絕不污染您的真實企業帳號）。"
                          )}
                    </p>
                  </div>
                </div>

                {!simulatorActive && (
                  <button
                    type="button"
                    data-testid="onboarding-preview-sample-btn"
                    onClick={() => void enterDemoMode().then(() => router.push("/dashboard"))}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800 shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 text-[#FF6600]" />
                    {tx("Preview with Sample Data", "一键体验示例数据", "一鍵體驗範例資料")}
                  </button>
                )}
              </div>

              {!step3Done && (
                <div>
                  <GuidedArrow
                    direction="down"
                    label={tx(
                      "Install on 1 computer, preview sample data, or continue to Step 4",
                      "安装客户端、体验示例数据，或直接进入第 4 步",
                      "安裝客戶端、體驗範例資料，或直接進入第 4 步"
                    )}
                  />
                </div>
              )}

              <div className="flex items-center justify-between flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="min-h-[44px] inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-[#E5E7EB] text-xs font-semibold hover:bg-zinc-50"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> {tx("Back to Roster", "返回员工名单", "返回員工名單")}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  data-testid="onboarding-step3-next"
                  onClick={() => void goToStep4()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  {tx("Continue to Trial & Subscription", "下一步：试用与订阅激活", "下一步：試用與訂閱啟用")}{" "}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: ACTIVATE GUMROAD SUBSCRIPTION (OPTIONAL DURING 7-DAY FREE TRIAL) */}
          {step === 4 && (
            <div
              data-testid="onboarding-step-4"
              className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex items-start justify-between flex-wrap gap-3">
                <div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#15803D] text-[11px] font-bold">
                    {tx(
                      `7-Day Free Trial Active (${trial.daysLeft}d ${trial.hoursLeft}h left)`,
                      `7 天免费试用生效中（剩 ${trial.daysLeft} 天 ${trial.hoursLeft} 小时）`,
                      `7 天免費試用生效中（剩 ${trial.daysLeft} 天 ${trial.hoursLeft} 小時）`
                    )}
                  </span>
                  <h2 className="text-base font-black text-[#09090B] mt-2">
                    {tx(
                      "Step 4: Lock In Your Team Plan (Optional During Trial)",
                      "第 4 步：锁定团队席位订阅（试用期内可选）",
                      "第 4 步：鎖定團隊席位訂閱（試用期內可選）"
                    )}
                  </h2>
                  <p className="text-xs text-zinc-500 mt-1">
                    {tx(
                      "Start monitoring free right now, or pre-authorize your team seats via Gumroad so tracking continues uninterrupted after Day 7.",
                      "您现在即可免费进入控制台，也可直接通过 Gumroad 绑定席位订阅，确保第 8 天后无缝衔接不中断。",
                      "您現在即可免費進入控制台，也可直接透過 Gumroad 綁定席位訂閱，確保第 8 天後無縫銜接不中斷。"
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 bg-[#F8F9FC] border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 items-center">
                <div className="md:col-span-7 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#09090B]">
                      {tx("Seats Pre-Filled From Your Team Size", "已根据团队规模自动预填席位数", "已根據團隊規模自動預填席位數")}
                    </label>
                    <div className="inline-flex gap-1 rounded-xl border border-[#E5E7EB] bg-white p-1 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setBillingCycle("monthly")}
                        className={`min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-lg ${
                          billingCycle === "monthly" ? "bg-[#09090B] text-white" : "text-zinc-700"
                        }`}
                      >
                        $10/mo
                      </button>
                      <button
                        type="button"
                        onClick={() => setBillingCycle("annual")}
                        className={`min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-lg ${
                          billingCycle === "annual" ? "bg-[#FF6600] text-white" : "text-zinc-700"
                        }`}
                      >
                        $8/mo (-20%)
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={1}
                      max={100}
                      aria-label="Checkout Seats Slider"
                      value={Math.min(100, checkoutSeats)}
                      onChange={(e) => setCheckoutSeats(Number(e.target.value))}
                      className="flex-1 accent-[#FF6600]"
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={1000}
                      aria-label="Checkout Seat Count"
                      data-testid="onboarding-checkout-seats"
                      value={checkoutSeats}
                      onChange={(e) => setCheckoutSeats(Math.max(1, Number(e.target.value) || 1))}
                      className="w-20 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg bg-white text-base sm:text-xs font-mono font-bold tabular-nums"
                    />
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {tx(
                      "Managers and executives are 100% free. Checkout automatically passes your workspace_id and email for instant webhook activation.",
                      "老板与管理员席位永久免费。结账链接已自动附带您的 workspace_id 与邮箱，付款后 Webhook 秒级自动扩容。",
                      "老闆與管理員席位永遠免費。結帳連結已自動附帶您的 workspace_id 與信箱，付款後 Webhook 秒級自動擴容。"
                    )}
                  </div>
                </div>

                <div className="md:col-span-5 bg-[#09090B] text-white rounded-xl p-4 space-y-3">
                  <div className="flex items-baseline justify-between tabular-nums">
                    <span className="text-xs text-zinc-400 font-semibold">
                      {pricing.seatCount} {tx("seats", "个席位", "個席位")}
                    </span>
                    <span className="text-2xl font-black font-mono text-[#FF6600]">
                      ${pricing.monthlyTotal}
                      <span className="text-xs font-normal text-zinc-400">/mo</span>
                    </span>
                  </div>
                  <a
                    href={gumroadDynamicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="onboarding-gumroad-checkout-btn"
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                  >
                    <CreditCard className="w-4 h-4" />
                    {tx(
                      `Subscribe ${pricing.seatCount} Seats on Gumroad`,
                      `前往 Gumroad 订阅 ${pricing.seatCount} 席位`,
                      `前往 Gumroad 訂閱 ${pricing.seatCount} 席位`
                    )}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              <div className="flex items-center justify-between flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="min-h-[44px] inline-flex items-center gap-1 px-4 py-2 rounded-xl border border-[#E5E7EB] text-xs font-semibold hover:bg-zinc-50"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> {tx("Back", "上一步", "上一步")}
                </button>
                <div className="flex items-center gap-3">
                  {!step4Done && (
                    <GuidedArrow
                      direction="right"
                      label={tx("Ready! Launch live dashboard now", "已就绪！立即开启控制台", "已就緒！立即開啟控制台")}
                    />
                  )}
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void finishSetupAndOpenDashboard()}
                    data-testid="finish-onboarding-btn"
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-6 py-2.5 rounded-xl bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800"
                  >
                    {saving
                      ? tx("Launching...", "正在开启...", "正在開啟...")
                      : tx("Continue Free Trial & Open Dashboard", "继续免费试用并进入实时看板", "繼續免費試用並進入即時看板")}{" "}
                    <ArrowRight className="w-3.5 h-3.5 text-[#FF6600]" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </AnalyticsGate>
    </AppShell>
  );
}
