"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Cloud,
  Copy,
  Download,
  HardDrive,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  AppRule,
  DEFAULT_APP_CATALOG,
  OrgMember,
  ProductivityScore,
  Role,
} from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { HelpTip } from "@/components/HelpTip";
import {
  WorkingHoursControl,
  WorkingHoursScheduleValue,
} from "@/components/WorkingHoursControl";
import { useToast } from "@/components/ToastProvider";
import { exportWorkspaceBackupZip, restoreWorkspaceBackupZip } from "@/lib/backupZip";
import {
  db,
  detectLocalTimeZone,
  findUnclassifiedItems,
  formatHms,
  hashAgentLockPassword,
  isCustomOrModifiedAppRule,
  matchAppRule,
  normalizeAppRulePattern,
  normalizeTrackingPolicy,
  readOwnerCustomRulesJournal,
  reclassifyAllStoredIntervals,
  recordOwnerCustomRulesBatch,
  recordOwnerDeletedRule,
  UnclassifiedItem,
} from "@/lib/db";
import {
  buildGoogleOAuthUrl,
  disconnectDriveByos,
  getDriveByosConfig,
  pullDriveBundlesIntoDexie,
  saveDriveByosConfig,
} from "@/lib/driveByos";
import {
  LOCALE_CATALOG_VERSION,
  SetupLanguageSelector,
  useI18n,
} from "@/lib/i18n";
import { pullRemoteOrgConfig, pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { persistDemoLockHash } from "@/lib/demoSandbox";
import { SetupThemeSelector } from "@/lib/theme";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { useWorkspace } from "@/lib/workspaceContext";

type SettingsTab = "rules" | "policy" | "backup" | "roles";

export default function SettingsPage() {
  const { tx, lang, currentLangMeta } = useI18n();
  const { pushToast } = useToast();
  const {
    session,
    members,
    simulatorActive,
    demoSandbox,
    refreshVault,
    bumpDemoVersion,
  } = useWorkspace();
  const { intervals, appRules: loadedRules } = useTelemetryData();

  const [activeTab, setActiveTab] = useState<SettingsTab>("rules");
  const [search, setSearch] = useState("");
  const [rulesLimit, setRulesLimit] = useState(50);
  const [idleSec, setIdleSec] = useState(300);
  const [shotSec, setShotSec] = useState(900);
  const [blurEnabled, setBlurEnabled] = useState(false);
  const [retentionDays, setRetentionDays] = useState(90);
  const [mode, setMode] = useState<"visible" | "silent">("silent");
  const [lockPasswordInput, setLockPasswordInput] = useState("");
  const [clearLockPassword, setClearLockPassword] = useState(false);
  const [scheduleVal, setScheduleVal] = useState<WorkingHoursScheduleValue>(() => ({
    timezone: detectLocalTimeZone(),
    workStart: "09:00",
    workEnd: "18:00",
    workDays: [1, 2, 3, 4, 5],
    applyWorkingHoursToCalculations: true,
    breakEnabled: false,
    breakStart: "12:00",
    breakEnd: "13:00",
  }));

  // Custom Rule Creator
  const [newPattern, setNewPattern] = useState("");
  const [newDisplay, setNewDisplay] = useState("");
  const [newCat, setNewCat] = useState("Operations");
  const [newScore, setNewScore] = useState<ProductivityScore>(1);

  // AI Batch Classification
  const [aiJsonInput, setAiJsonInput] = useState("");
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [driveClientId, setDriveClientId] = useState("");
  const [driveFolderId, setDriveFolderId] = useState("");
  const [driveToken, setDriveToken] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    if (session?.policy) {
      setIdleSec(session.policy.idleThresholdSec);
      setShotSec(session.policy.screenshotIntervalSec);
      setBlurEnabled(session.policy.blurEnabled);
      setRetentionDays(session.policy.retentionDays);
      setMode(session.policy.mode);
      setScheduleVal({
        timezone: session.policy.timezone || detectLocalTimeZone(),
        workStart: session.policy.workStart || "09:00",
        workEnd: session.policy.workEnd || "18:00",
        workDays:
          Array.isArray(session.policy.workDays) && session.policy.workDays.length > 0
            ? session.policy.workDays
            : [1, 2, 3, 4, 5],
        applyWorkingHoursToCalculations:
          session.policy.applyWorkingHoursToCalculations ?? true,
        breakEnabled: Boolean(session.policy.breakEnabled),
        breakStart: session.policy.breakStart || "12:00",
        breakEnd: session.policy.breakEnd || "13:00",
      });
    }
    const d = getDriveByosConfig();
    if (d) {
      setDriveClientId(d.clientId);
      setDriveFolderId(d.folderId);
      setDriveToken(d.accessToken);
    }
  }, [session]);

  // Reconcile durable remote policy & push any pending local custom rules first so owner labels never revert
  useEffect(() => {
    if (simulatorActive || !session?.token || session.token === "sim-jwt-token") return;
    let cancelled = false;
    void (async () => {
      if (session.orgId && readOwnerCustomRulesJournal(session.orgId).hasPendingCloudSync) {
        await pushCurrentVaultConfigToRemote();
      }
      const remote = await pullRemoteOrgConfig();
      if (!cancelled && remote) await refreshVault();
    })();
    return () => {
      cancelled = true;
    };
  }, [simulatorActive, session?.orgId, session?.token, refreshVault]);

  const lockPasswordActive = Boolean(
    (session?.policy?.hasAgentLockPassword || session?.policy?.agentLockPasswordHash) &&
      !clearLockPassword
  );

  const appRules = loadedRules;
  const unclassified = useMemo(
    () => findUnclassifiedItems(intervals, appRules),
    [intervals, appRules]
  );

  async function bumpRulesVersionAndSync(updatedRules: AppRule[], actionLabel: string) {
    if (simulatorActive && demoSandbox) {
      demoSandbox.appRules = updatedRules;
      demoSandbox.session.rulesVersion = (demoSandbox.session.rulesVersion ?? 1) + 1;
      let updatedCount = 0;
      demoSandbox.intervals = demoSandbox.intervals.map((iv) => {
        const matched = matchAppRule(iv.processName, iv.domain, updatedRules);
        if (matched && matched.productivityScore !== iv.productivityScore) {
          updatedCount += 1;
          return { ...iv, productivityScore: matched.productivityScore };
        }
        return iv;
      });
      bumpDemoVersion();
      const msg = `${actionLabel} (Rules v${demoSandbox.session.rulesVersion} · Reclassified ${updatedCount} intervals in Demo Sandbox).`;
      setStatusMsg(msg);
      pushToast(msg, "success");
      return;
    }

    const curSess = await db.sessions.get("active");
    const nextVer = (curSess?.rulesVersion ?? 1) + 1;
    if (curSess) {
      await db.sessions.update("active", { rulesVersion: nextVer });
    }
    const reclass = await reclassifyAllStoredIntervals(updatedRules);
    const pushRes = await pushCurrentVaultConfigToRemote();
    await refreshVault();
    if (!pushRes.ok) {
      const warnMsg = tx(
        `${actionLabel} — saved in durable local rule vault (Rules v${nextVer}) and will auto-sync to cloud when online.`,
        `${actionLabel} — 已永久锁定在本地规则保护库 (Rules v${nextVer})，网络恢复后将自动同步至云端，版本更新不会丢失。`,
        `${actionLabel} — 已永久鎖定於本地規則保護庫 (Rules v${nextVer})，網路恢復後將自動同步至雲端，版本更新不會遺失。`
      );
      setStatusMsg(warnMsg);
      pushToast(warnMsg, "warning");
      return;
    }
    const msg = `${actionLabel} (Rules v${nextVer} · Reclassified ${reclass.updatedCount} intervals & synced to cloud).`;
    setStatusMsg(msg);
    pushToast(msg, "success");
  }

  async function savePolicy() {
    if (!session) return;
    const plainLock = lockPasswordInput.trim();
    if (plainLock.length > 256) {
      const msg = tx(
        "Manager password must be 256 characters or fewer.",
        "管理密码不能超过 256 个字符。",
        "管理密碼不得超過 256 個字元。"
      );
      setStatusMsg(msg);
      pushToast(msg, "warning");
      return;
    }
    let nextLockHash = session.policy.agentLockPasswordHash ?? null;
    if (clearLockPassword) {
      nextLockHash = null;
    } else if (plainLock) {
      nextLockHash = await hashAgentLockPassword(plainLock);
    }
    const nextPolicy = normalizeTrackingPolicy({
      ...session.policy,
      mode,
      idleThresholdSec: idleSec,
      screenshotIntervalSec: shotSec,
      blurEnabled,
      retentionDays,
      timezone: scheduleVal.timezone || detectLocalTimeZone(),
      workStart: scheduleVal.workStart,
      workEnd: scheduleVal.workEnd,
      workDays: scheduleVal.workDays,
      applyWorkingHoursToCalculations: scheduleVal.applyWorkingHoursToCalculations,
      breakEnabled: Boolean(scheduleVal.breakEnabled),
      breakStart: scheduleVal.breakStart || "12:00",
      breakEnd: scheduleVal.breakEnd || "13:00",
      agentLockPasswordHash: nextLockHash,
      hasAgentLockPassword: Boolean(nextLockHash),
    });
    if (simulatorActive && demoSandbox) {
      demoSandbox.session.policy = nextPolicy;
      persistDemoLockHash(nextLockHash);
      setLockPasswordInput("");
      setClearLockPassword(false);
      bumpDemoVersion();
      const msg = tx("Tracking rules saved (Demo Sandbox).", "追踪策略已保存（演示模式）。", "追蹤策略已儲存（展示模式）。");
      setStatusMsg(msg);
      pushToast(msg, "success");
      return;
    }
    const shouldClearLock = clearLockPassword;
    await db.sessions.put({ ...session, policy: nextPolicy });
    setLockPasswordInput("");
    setClearLockPassword(false);
    const pushRes = await pushCurrentVaultConfigToRemote({
      agentLockPassword: plainLock && !shouldClearLock ? plainLock : undefined,
      clearAgentLockPassword: shouldClearLock || undefined,
    });
    if (!pushRes.ok) {
      const remote = await pullRemoteOrgConfig();
      if (!remote) {
        await db.sessions.put({ ...session, policy: session.policy });
      }
      await refreshVault();
      const msg = tx(
        `Saved locally, but cloud sync failed: ${pushRes.error || "unknown error"}`,
        `已保存到本地，但云端同步失败：${pushRes.error || "未知错误"}`,
        `已儲存到本地，但雲端同步失敗：${pushRes.error || "未知錯誤"}`
      );
      setStatusMsg(msg);
      pushToast(msg, "warning");
      return;
    }
    await refreshVault();
    const agentsNotConfirmed = (pushRes.agentPush?.failed ?? 0) > 0;
    const msg = agentsNotConfirmed
      ? tx(
          "Policy saved to the cloud, but one or more connected computers did not confirm it. They will retry on the next sync.",
          "策略已保存到云端，但部分已连接电脑未确认接收，将在下次同步时重试。",
          "策略已儲存至雲端，但部分已連線電腦未確認接收，將於下次同步時重試。"
        )
      : tx(
          "Tracking rules saved and pushed to connected computers.",
          "追踪策略已保存并同步至所有已连接员工电脑。",
          "追蹤策略已儲存並同步至所有已連線員工電腦。"
        );
    setStatusMsg(msg);
    pushToast(msg, agentsNotConfirmed ? "warning" : "success");
  }

  async function updateMemberRole(member: OrgMember, role: Role) {
    if (simulatorActive && demoSandbox) {
      const idx = demoSandbox.members.findIndex((m) => m.id === member.id);
      if (idx >= 0) demoSandbox.members[idx] = { ...member, role };
      bumpDemoVersion();
      pushToast(tx(`Updated ${member.displayName} role to ${role} (Demo).`, `已更新 ${member.displayName} 权限（演示）。`, `已更新 ${member.displayName} 權限（展示）。`), "success");
      return;
    }
    await db.members.put({ ...member, role });
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
    const msg = `Updated ${member.displayName} role to ${role}.`;
    setStatusMsg(msg);
    pushToast(msg, "success");
  }

  async function updateRuleScore(rule: AppRule, score: ProductivityScore) {
    const next = { ...rule, productivityScore: score };
    const nextList = appRules.map((r) => (r.pattern === rule.pattern ? next : r));
    if (!simulatorActive) {
      await db.appRules.put(next);
      if (session?.orgId) {
        recordOwnerCustomRulesBatch(session.orgId, [next]);
      }
    }
    await bumpRulesVersionAndSync(nextList, `Updated "${rule.pattern}"`);
  }

  async function addCustomRule(e: React.FormEvent) {
    e.preventDefault();
    const pat = normalizeAppRulePattern(newPattern);
    const disp = newDisplay.trim() || pat;
    const cat = newCat.trim() || "Custom";
    if (!pat) return;

    const rule: AppRule = {
      pattern: pat,
      displayName: disp,
      category: cat,
      productivityScore: newScore,
    };
    if (!simulatorActive) {
      await db.appRules.put(rule);
      if (session?.orgId) {
        recordOwnerCustomRulesBatch(session.orgId, [rule]);
      }
    }
    const nextList = [rule, ...appRules.filter((r) => r.pattern.toLowerCase() !== pat)];
    setNewPattern("");
    setNewDisplay("");
    await bumpRulesVersionAndSync(nextList, `Saved rule "${pat}"`);
  }

  async function deleteCustomRule(rule: AppRule) {
    const key = rule.pattern.toLowerCase();
    const nextList = appRules.filter((r) => r.pattern.toLowerCase() !== key);
    if (!simulatorActive) {
      await db.appRules.delete(rule.pattern);
      if (session?.orgId) {
        recordOwnerDeletedRule(session.orgId, rule.pattern);
      }
    }
    await bumpRulesVersionAndSync(nextList, `Removed custom rule "${rule.pattern}"`);
  }

  function prefillFromUnclassified(item: UnclassifiedItem) {
    setNewPattern(item.identifier);
    setNewDisplay(item.identifier);
    setNewCat(item.kind === "domain" ? "Web Tool" : "Desktop App");
  }

  function buildAiClassifierPrompt(): string {
    const items = unclassified.slice(0, 80);
    const listText = items
      .map((u) => `- ${u.identifier} (${u.kind}, logged ${formatHms(u.totalSec)})`)
      .join("\n");
    const langDirective =
      lang === "zh-CN"
        ? "请将 displayName 和 category 字段使用简体中文命名，但只输出合法的 JSON 数组（不要包裹 Markdown 代码块）："
        : lang === "zh-TW"
          ? "請將 displayName 與 category 欄位使用繁體中文命名，但只輸出合法的 JSON 陣列（不要包裹 Markdown 程式碼區塊）："
          : `Name "displayName" and "category" in ${currentLangMeta.nativeName}, and respond ONLY with a valid JSON array (no markdown fences):`;
    return [
      `You are a business workforce productivity analyst (Active UI Language: ${currentLangMeta.nativeName}).`,
      `Classify each unclassified employee software executable or website domain below into a clean JSON array.`,
      `Rules for "productivityScore":`,
      `- 1  = Productive (work tools, CRM, ERP, email, office docs, design, engineering, client comms)`,
      `- 0  = Neutral (OS utilities, login pages, neutral search, banking/admin unless clearly work)`,
      `- -1 = Unproductive (gaming, video streaming, shopping, personal social media distractions)`,
      ``,
      langDirective,
      `[{"pattern":"exact_pattern_below","displayName":"Clean Name","category":"Category","productivityScore":1}]`,
      ``,
      `Unclassified items from ${session?.orgName || "company"} logs:`,
      listText || "- (no unclassified items yet — add your own patterns)",
    ].join("\n");
  }

  function copyAiPrompt() {
    void navigator.clipboard.writeText(buildAiClassifierPrompt());
    setCopiedPrompt(true);
    pushToast(tx("Copied AI classification prompt & unclassified items.", "已复制 AI 分类提示词与待分类清单。", "已複製 AI 分類提示詞與待分類清單。"), "success");
    setTimeout(() => setCopiedPrompt(false), 2500);
  }

  async function applyAiClassificationJson() {
    const raw = aiJsonInput.trim();
    if (!raw) return;
    try {
      const cleaned = raw
        .replace(/^```(?:json)?/i, "")
        .replace(/```$/i, "")
        .trim();
      const parsed = JSON.parse(cleaned) as Array<{
        pattern?: string;
        displayName?: string;
        category?: string;
        productivityScore?: number;
      }>;
      if (!Array.isArray(parsed)) {
        const msg = "AI JSON must be an array of rule objects.";
        setStatusMsg(msg);
        pushToast(msg, "error");
        return;
      }
      const imported: AppRule[] = [];
      for (const item of parsed) {
        const pat = normalizeAppRulePattern(String(item.pattern || ""));
        if (!pat) continue;
        const sc = Number(item.productivityScore);
        const score: ProductivityScore = sc > 0 ? 1 : sc < 0 ? -1 : 0;
        imported.push({
          pattern: pat,
          displayName: String(item.displayName || pat).trim(),
          category: String(item.category || "AI Classified").trim(),
          productivityScore: score,
        });
      }
      if (!imported.length) {
        const msg = "No valid rule entries found in pasted JSON.";
        setStatusMsg(msg);
        pushToast(msg, "warning");
        return;
      }
      if (!simulatorActive) {
        await db.appRules.bulkPut(imported);
        if (session?.orgId) {
          recordOwnerCustomRulesBatch(session.orgId, imported);
        }
      }
      const mergedMap = new Map(appRules.map((r) => [r.pattern.toLowerCase(), r]));
      for (const r of imported) mergedMap.set(r.pattern.toLowerCase(), r);
      const nextList = Array.from(mergedMap.values());
      setAiJsonInput("");
      await bumpRulesVersionAndSync(nextList, `AI-classified ${imported.length} items`);
    } catch (err) {
      const msg = err instanceof Error ? `Invalid JSON: ${err.message}` : "Failed to parse JSON";
      setStatusMsg(msg);
      pushToast(msg, "error");
    }
  }

  async function handleExportBackup() {
    const blob = await exportWorkspaceBackupZip();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BOOMTEAM_Backup_${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    const msg = tx("Exported full workspace backup (.zip).", "已导出完整工作区本地备份 (.zip)。", "已匯出完整工作區本地備份 (.zip)。");
    setStatusMsg(msg);
    pushToast(msg, "success");
  }

  async function handleRestoreBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (simulatorActive) {
      pushToast(tx("Exit Demo Mode before restoring a production backup.", "请先退出演示模式再恢复公司数据备份。", "請先退出展示模式再還原公司資料備份。"), "warning");
      return;
    }
    const res = await restoreWorkspaceBackupZip(file);
    await refreshVault();
    const msg = `Restored ${res.intervalsRestored} intervals & ${res.screenshotsRestored} screenshots.`;
    setStatusMsg(msg);
    pushToast(msg, "success");
  }

  async function handleDrivePull() {
    saveDriveByosConfig({
      clientId: driveClientId,
      folderId: driveFolderId,
      accessToken: driveToken,
      connectedEmail: session?.currentUser.email ?? "",
      lastPulledAt: 0,
    });
    try {
      const res = await pullDriveBundlesIntoDexie({
        clientId: driveClientId,
        folderId: driveFolderId,
        accessToken: driveToken,
        connectedEmail: "",
        lastPulledAt: 0,
      });
      await refreshVault();
      const msg = `Google Drive: pulled ${res.filesPulled} files (${res.intervalsImported} intervals).`;
      setStatusMsg(msg);
      pushToast(msg, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Drive pull error";
      setStatusMsg(msg);
      pushToast(msg, "error");
    }
  }

  const defaultPatternSet = useMemo(
    () => new Set(DEFAULT_APP_CATALOG.map((r) => r.pattern.toLowerCase())),
    []
  );
  const customRuleCount = useMemo(
    () => appRules.filter((r) => isCustomOrModifiedAppRule(r)).length,
    [appRules]
  );

  const filteredRules = useMemo(
    () =>
      appRules.filter(
        (r) =>
          r.pattern.toLowerCase().includes(search.toLowerCase()) ||
          r.displayName.toLowerCase().includes(search.toLowerCase()) ||
          r.category.toLowerCase().includes(search.toLowerCase())
      ),
    [appRules, search]
  );

  const hubTabs: Array<{
    id: SettingsTab;
    label: string;
    badge?: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: "rules",
      label: tx("AI Rules & Matrix", "AI 分类与软件库", "AI 分類與軟體庫"),
      badge: unclassified.length > 0 ? `${unclassified.length} new` : `${appRules.length}`,
      icon: Sparkles,
    },
    {
      id: "policy",
      label: tx("Tracking Policy", "追踪策略参数", "追蹤策略參數"),
      icon: Sliders,
    },
    {
      id: "backup",
      label: tx("Backup & Cloud Sync", "数据备份与云盘", "資料備份與雲端"),
      icon: HardDrive,
    },
    {
      id: "roles",
      label: tx("Roles & Access", "成员角色权限", "成員角色權限"),
      badge: String(members.length),
      icon: Shield,
    },
  ];

  return (
    <AppShell>
      <AnalyticsGate requireSetup={false}>
        <div className="space-y-6">
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div>
              <h1 className="text-xl font-bold text-[#09090B]">
                {tx("Settings Hub & AI Rule Classifier", "系统设置中心与 AI 智能分类库", "系統設定中心與 AI 智能分類庫")}
              </h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                {tx(
                  "Configure productivity rules, desktop tracking policies, local backups, and role permissions.",
                  "集中管理软件效率分类、员工电脑追踪策略、本地快照备份与成员访问权限。",
                  "集中管理軟體效率分類、員工電腦追蹤策略、本地快照備份與成員存取權限。"
                )}
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-[#09090B] text-white font-mono text-xs font-bold tabular-nums">
              Rules v{session?.rulesVersion ?? 1} · {appRules.length} rules
            </span>
          </div>

          {/* Global Language & Light/Dark Appearance Card (Editable Anytime) */}
          <div className="bg-white border border-[#E5E7EB] rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-bold text-sm text-[#09090B]">
                    {tx("Language & Appearance", "显示语言与亮/暗外观模式", "顯示語言與淺/深色外觀模式")}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#FFF3EB] text-[#FF6600]">
                    Locale v{LOCALE_CATALOG_VERSION}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {tx(
                    "Choose your workspace display language and Light/Dark theme. You can switch anytime from the top bar.",
                    "随时调整您的工作台显示语言（全球 8 大常用语种）以及亮色 / 暗黑模式。",
                    "隨時調整您的工作台顯示語言（全球 8 大常用語種）以及淺色 / 深色模式。"
                  )}
                </p>
              </div>
              <SetupThemeSelector />
            </div>
            <SetupLanguageSelector compact />
          </div>

          {/* Modular 4-Section Settings Navigation Hub */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5" role="tablist">
            {hubTabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`settings-tab-${t.id}`}
                  onClick={() => setActiveTab(t.id)}
                  className={`min-h-[48px] flex items-center justify-between gap-2 px-3.5 sm:px-4 py-3 rounded-xl border text-left transition-all ${
                    active
                      ? "bg-[#09090B] text-white border-[#09090B] shadow-sm"
                      : "bg-white text-zinc-700 border-[#E5E7EB] hover:border-[#FF6600]"
                  }`}
                >
                  <span className="flex items-center gap-2 text-xs font-bold min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#FF6600]" : "text-zinc-500"}`} />
                    <span className="truncate">{t.label}</span>
                  </span>
                  {t.badge && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold shrink-0 ${
                        active ? "bg-[#FF6600] text-white" : "bg-[#FFF3EB] text-[#FF6600]"
                      }`}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {statusMsg && (
            <div className="bg-[#FFF3EB] border border-[#FFD5B8] text-[#09090B] rounded-xl px-4 py-3 text-xs font-semibold">
              {statusMsg}
            </div>
          )}

          {/* TAB 1: AI Rules & Classification Matrix */}
          {activeTab === "rules" && (
            <div className="space-y-6">
              <div className="bg-white border-2 border-[#FF6600]/40 rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between flex-wrap gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#FF6600]" />
                      <h2 className="font-bold text-sm text-[#09090B]">
                        {tx(
                          `New / Unclassified Apps & Websites (${unclassified.length})`,
                          `新发现 / 待分类软件与网站 (${unclassified.length})`,
                          `新發現 / 待分類軟件與網站 (${unclassified.length})`
                        )}
                      </h2>
                      <HelpTip entryId="rules_ai" />
                    </div>
                    <p className="text-xs text-zinc-500 mt-1">
                      {tx(
                        "Items below appeared in employee logs without a Productive/Unproductive rule yet. Copy to AI → Paste JSON → Auto-reclassify past & future data.",
                        "以下软件或网站已出现在员工电脑记录中但尚未在分类库中。一键复制给 AI 生成 JSON 后粘贴导入，系统会自动升级规则版本并重算历史评分。",
                        "以下軟件或網站已出現在員工電腦紀錄中但尚未分類。一鍵複製給 AI 生成 JSON 後貼上匯入，系統會自動升級規則版本並重算歷史評分。"
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={copyAiPrompt}
                    data-testid="copy-ai-classifier-prompt"
                    className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedPrompt
                      ? tx("Copied Prompt + Items!", "已复制未分类清单 + AI 提示词！", "已複製清單與 AI 提示詞！")
                      : tx("Copy Unclassified + AI Prompt", "一键复制待分类项 + AI 提示词", "一鍵複製待分類項 + AI 提示詞")}
                  </button>
                </div>

                {unclassified.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {unclassified.slice(0, 20).map((u) => (
                      <button
                        key={`${u.kind}:${u.identifier}`}
                        type="button"
                        onClick={() => prefillFromUnclassified(u)}
                        className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl sm:rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] hover:border-[#FF6600] text-xs"
                      >
                        <span className="font-mono font-bold text-[#09090B]">{u.identifier}</span>
                        <span className="text-[10px] text-zinc-600 tabular-nums">
                          ({u.kind} · {formatHms(u.totalSec)})
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-emerald-800 bg-[#DCFCE7]/70 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                    {tx(
                      "All currently synced apps and websites are covered by your rule matrix!",
                      "当前已同步的所有软件和网站均已完成分类！",
                      "目前已同步的所有軟件與網站皆已完成分類！"
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#E5E7EB]">
                  <form onSubmit={(e) => void addCustomRule(e)} className="space-y-2.5">
                    <div className="text-xs font-bold text-[#09090B]">
                      {tx("Add / Update Rule Manually", "手动新增或更新分类规则", "手動新增或更新分類規則")}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={newPattern}
                        onChange={(e) => setNewPattern(e.target.value)}
                        placeholder="Pattern (e.g. erp.internal.local)"
                        className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs font-mono"
                        required
                      />
                      <input
                        type="text"
                        value={newDisplay}
                        onChange={(e) => setNewDisplay(e.target.value)}
                        placeholder={tx("Display Name", "显示名称", "顯示名稱")}
                        className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={newCat}
                        onChange={(e) => setNewCat(e.target.value)}
                        placeholder={tx("Category", "类别", "類別")}
                        className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs"
                      />
                      <select
                        aria-label="Productivity Score"
                        value={newScore}
                        onChange={(e) => setNewScore(Number(e.target.value) as ProductivityScore)}
                        className="min-h-[44px] sm:min-h-[38px] px-2.5 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs bg-white"
                      >
                        <option value={1}>Productive (+1)</option>
                        <option value={0}>Neutral (0)</option>
                        <option value={-1}>Unproductive (-1)</option>
                      </select>
                      <button
                        type="submit"
                        data-testid="add-custom-rule-btn"
                        className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl sm:rounded-lg bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800"
                      >
                        <Plus className="w-3.5 h-3.5" /> {tx("Save Rule", "保存规则", "儲存規則")}
                      </button>
                    </div>
                  </form>

                  <div className="space-y-2.5">
                    <div className="text-xs font-bold text-[#09090B]">
                      {tx("Paste AI Classification JSON", "粘贴 AI 生成的分类 JSON 并自动应用", "貼上 AI 生成的分類 JSON 並自動套用")}
                    </div>
                    <textarea
                      rows={3}
                      value={aiJsonInput}
                      onChange={(e) => setAiJsonInput(e.target.value)}
                      data-testid="ai-json-input"
                      placeholder='[{"pattern":"erp.internal.local","displayName":"Company ERP","category":"Operations","productivityScore":1}]'
                      className="w-full p-2.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-[11px] font-mono"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void applyAiClassificationJson()}
                        data-testid="apply-ai-json-btn"
                        className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {tx("Import AI Rules & Reclassify", "导入规则并自动重算历史", "匯入規則並自動重算歷史")}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-bold text-sm text-[#09090B]">
                      {tx(`App & Website Classification Matrix (${appRules.length} rules)`, `软件与网站分类总库 (${appRules.length} 条规则)`, `軟件與網站分類總庫 (${appRules.length} 條規則)`)}
                    </h2>
                    <span
                      data-testid="custom-rules-protected-badge"
                      className="px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-emerald-800 font-mono text-[10px] font-bold"
                    >
                      {tx(
                        `${customRuleCount} Owner Rules Protected Across Updates`,
                        `${customRuleCount} 条企业自定义规则（跨版本永久保留）`,
                        `${customRuleCount} 條企業自訂規則（跨版本永久保留）`
                      )}
                    </span>
                  </div>
                  <div className="relative w-full sm:w-64 min-w-0">
                    <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setRulesLimit(50);
                      }}
                      placeholder={tx("Search app or domain...", "搜索软件或域名...", "搜尋軟件或網域...")}
                      className="w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-3 py-1.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs"
                    />
                  </div>
                </div>
                <div className="max-h-[420px] overflow-x-auto overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8F9FC] uppercase text-zinc-600 sticky top-0 border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-4 sm:px-5 py-2.5">{tx("Pattern", "匹配规则", "匹配規則")}</th>
                        <th className="px-4 sm:px-5 py-2.5">{tx("Display Name", "名称", "名稱")}</th>
                        <th className="px-4 sm:px-5 py-2.5">{tx("Category", "类别", "類別")}</th>
                        <th className="px-4 sm:px-5 py-2.5">{tx("Productivity Label", "效率标签", "效率標籤")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {filteredRules.slice(0, rulesLimit).map((r) => {
                        const isCustom = isCustomOrModifiedAppRule(r);
                        const isAddedNonDefault = !defaultPatternSet.has(r.pattern.toLowerCase());
                        return (
                          <tr key={r.pattern} className="hover:bg-[#F3F4F6]/60">
                            <td className="px-4 sm:px-5 py-2 font-mono text-zinc-700">
                              <div className="inline-flex items-center gap-1.5 flex-wrap">
                                <span>{r.pattern}</span>
                                {isCustom && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#FFF3EB] border border-[#FFD5B8] text-[#FF4D00] font-sans text-[10px] font-bold">
                                    {tx("Custom", "自定义", "自訂")}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 sm:px-5 py-2 font-medium text-[#09090B]">{r.displayName}</td>
                            <td className="px-4 sm:px-5 py-2 text-zinc-600">{r.category}</td>
                            <td className="px-4 sm:px-5 py-2">
                              <div className="flex items-center gap-2">
                                <select
                                  aria-label={`Productivity score for ${r.displayName}`}
                                  value={r.productivityScore}
                                  onChange={(e) => void updateRuleScore(r, Number(e.target.value) as ProductivityScore)}
                                  className={`min-h-[44px] sm:min-h-[32px] px-2.5 py-1 border border-[#E5E7EB] rounded-lg sm:rounded font-semibold ${
                                    r.productivityScore > 0
                                      ? "text-emerald-800 bg-[#DCFCE7]"
                                      : r.productivityScore < 0
                                        ? "text-rose-800 bg-[#FEE2E2]"
                                        : "text-zinc-700 bg-zinc-50"
                                  }`}
                                >
                                  <option value={1}>Productive (+1)</option>
                                  <option value={0}>Neutral (0)</option>
                                  <option value={-1}>Unproductive (-1)</option>
                                </select>
                                {isAddedNonDefault && (
                                  <button
                                    type="button"
                                    onClick={() => void deleteCustomRule(r)}
                                    title={tx("Delete custom rule", "删除此自定义规则", "刪除此自訂規則")}
                                    className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {filteredRules.length > rulesLimit && (
                  <div className="px-4 py-2.5 bg-[#F8F9FC] border-t border-[#E5E7EB] flex items-center justify-between text-xs">
                    <span className="text-zinc-500 font-mono tabular-nums">
                      {tx(
                        `Showing ${rulesLimit} of ${filteredRules.length} rules`,
                        `当前显示前 ${rulesLimit} / ${filteredRules.length} 条规则`,
                        `目前顯示前 ${rulesLimit} / ${filteredRules.length} 條規則`
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRulesLimit((prev) => prev + 100)}
                      className="px-3 py-1 rounded-lg bg-white border border-[#E5E7EB] font-bold text-[#FF4D00] hover:border-[#FF4D00]"
                    >
                      {tx("Show More Rules", "加载更多规则", "載入更多規則")}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Tracking Policy */}
          {activeTab === "policy" && (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6 space-y-5 max-w-3xl">
              <div>
                <h2 className="font-bold text-sm text-[#09090B]">
                  {tx("Desktop Agent & Working Hours Policy", "公司工作时区、标准工时与客户端追踪策略", "公司工作時區、標準工時與客戶端追蹤策略")}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {tx(
                    "Set your company timezone and drag the two-point bar to define working hours. Desktop tracking records 24/7 while analytics adjust accurately to your shift.",
                    "设定公司所在时区并拖动双点滑块配置上下班时段。员工电脑保持 24 小时连续记录，效率统计与预警模块自动按工作时间精准校准。",
                    "設定公司所在時區並拖動雙點滑塊配置上下班時段。員工電腦保持 24 小時連續記錄，效率統計與預警模組自動按工作時間精準校準。"
                  )}
                </p>
              </div>

              <WorkingHoursControl value={scheduleVal} onChange={setScheduleVal} />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Agent Mode", "客户端运行模式", "客戶端執行模式")}
                  </label>
                  <select aria-label="Agent Mode" value={mode} onChange={(e) => setMode(e.target.value as "visible" | "silent")} className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg bg-white">
                    <option value="silent">{tx("Silent Background Mode", "静默后台模式", "靜默背景模式")}</option>
                    <option value="visible">{tx("Visible Mode (Tray UI)", "可见托盘模式", "可見系統匣模式")}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Idle Threshold", "键鼠无操作判定时长", "鍵鼠無操作判定時長")}
                  </label>
                  <select aria-label="Idle Threshold" value={idleSec} onChange={(e) => setIdleSec(Number(e.target.value))} className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg bg-white">
                    <option value={60}>1 min</option>
                    <option value={300}>5 min ({tx("Recommended", "推荐", "推薦")})</option>
                    <option value={600}>10 min</option>
                    <option value={900}>15 min</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Screenshot Interval", "截图频率", "截圖頻率")}
                  </label>
                  <select aria-label="Screenshot Interval" value={shotSec} onChange={(e) => setShotSec(Number(e.target.value))} className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg bg-white">
                    <option value={0}>{tx("Off", "关闭", "關閉")}</option>
                    <option value={300}>Every 5m (Random)</option>
                    <option value={600}>Every 10m (Random)</option>
                    <option value={900}>Every 15m + Distraction Trigger ({tx("Recommended", "推荐", "推薦")})</option>
                    <option value={1800}>Every 30m (Random)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Local PC Retention", "电脑端保留天数", "電腦端保留天數")}
                  </label>
                  <select aria-label="Local PC Retention" value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value))} className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg bg-white">
                    <option value={30}>30 Days</option>
                    <option value={60}>60 Days</option>
                    <option value={90}>90 Days</option>
                  </select>
                </div>
              </div>
              <label className="min-h-[44px] flex items-center gap-2.5 text-xs font-medium text-zinc-700 cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-[#FF6600]" checked={blurEnabled} onChange={(e) => setBlurEnabled(e.target.checked)} />
                {tx(
                  "Optional: apply 6px privacy blur locally before saving screenshots",
                  "可选：截图保存前在本地进行 6px 隐私模糊处理（默认关闭）",
                  "選用：截圖儲存前在本地進行 6px 隱私模糊處理（預設關閉）"
                )}
              </label>

              <div className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-bold text-[#09090B]">
                    {tx(
                      "Employee PC Anti-Uninstall & Anti-Stop Password",
                      "员工电脑防卸载 / 防关闭管理密码",
                      "員工電腦防解除安裝 / 防關閉管理密碼"
                    )}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      lockPasswordActive
                        ? "bg-[#DCFCE7] text-emerald-800"
                        : "bg-zinc-200 text-zinc-700"
                    }`}
                  >
                    {lockPasswordActive
                      ? tx("Password Lock Active", "已设置", "已設定")
                      : tx("Not Set", "未设置", "未設定")}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-600 leading-relaxed">
                  {tx(
                    "When set, employees cannot pause, quit, or uninstall BOOM TEAM from their computer without entering this manager password.",
                    "设置后，员工无法在电脑上暂停追踪、退出后台或卸载 BOOM TEAM，必须输入此管理密码方可操作。",
                    "設定後，員工無法在電腦上暫停追蹤、退出背景或解除安裝 BOOM TEAM，必須輸入此管理密碼方可操作。"
                  )}
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    autoComplete="new-password"
                    maxLength={256}
                    value={lockPasswordInput}
                    onChange={(e) => {
                      setLockPasswordInput(e.target.value);
                      if (e.target.value) setClearLockPassword(false);
                    }}
                    data-testid="policy-lock-password-input"
                    placeholder={
                      lockPasswordActive || session?.policy?.agentLockPasswordHash
                        ? tx("Enter new password to change...", "输入新密码以修改...", "輸入新密碼以修改...")
                        : tx("Set manager lock password (e.g. 6+ chars)...", "设置管理密码（建议 6 位以上）...", "設定管理密碼（建議 6 位以上）...")
                    }
                    className="flex-1 min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg bg-white text-base sm:text-xs"
                  />
                  {(lockPasswordActive || session?.policy?.agentLockPasswordHash) && (
                    <button
                      type="button"
                      onClick={() => {
                        setClearLockPassword((v) => !v);
                        setLockPasswordInput("");
                      }}
                      className={`min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl sm:rounded-lg border text-xs font-semibold ${
                        clearLockPassword
                          ? "bg-rose-50 border-rose-300 text-rose-700"
                          : "bg-white border-[#E5E7EB] text-zinc-700 hover:border-rose-300"
                      }`}
                    >
                      {clearLockPassword
                        ? tx("Will Remove on Save", "保存后将移除密码", "儲存後將移除密碼")
                        : tx("Remove Password", "移除密码", "移除密碼")}
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                data-testid="save-policy-btn"
                onClick={() => void savePolicy()}
                className="min-h-[44px] px-5 py-2 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
              >
                {tx("Save & Push Policy", "保存并下发策略", "儲存並下發策略")}
              </button>
            </div>
          )}

          {/* TAB 3: Backup & Cloud Sync */}
          {activeTab === "backup" && (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6 space-y-5 max-w-2xl">
              <div>
                <h2 className="font-bold text-sm text-[#09090B]">
                  {tx("Workspace Backup & Google Drive Sync (Zero Cloud Cost)", "本地数据快照备份与 Google Drive 异步同步", "本地資料快照備份與 Google Drive 非同步同步")}
                </h2>
                <p className="text-xs text-zinc-500 mt-1">
                  {tx(
                    "Export your browser dashboard history as a .zip file or pull delta bundles directly from your own Google Drive folder.",
                    "可随时导出浏览器端工作记录快照 (.zip)，或连接您自己的 Google Drive 文件夹进行离线异步同步。",
                    "可隨時匯出瀏覽器端工作紀錄快照 (.zip)，或連接您自己的 Google Drive 資料夾進行非同步備份。"
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handleExportBackup()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800"
                >
                  <Download className="w-3.5 h-3.5" /> {tx("Export Backup (.zip)", "导出完整备份 (.zip)", "匯出完整備份 (.zip)")}
                </button>
                <label className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold hover:bg-[#F3F4F6] cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> {tx("Restore Backup (.zip)", "导入恢复备份 (.zip)", "匯入還原備份 (.zip)")}
                  <input type="file" accept=".zip" className="hidden" onChange={(e) => void handleRestoreBackup(e)} />
                </label>
              </div>

              <div className="pt-4 border-t border-[#E5E7EB] space-y-3 text-xs">
                <div className="font-bold text-[#09090B] flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-[#FF6600]" />
                  {tx("Optional Google Drive BYOS Folder Sync", "可选 Google Drive 自有网盘同步", "選用 Google Drive 自有雲端同步")}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={driveClientId}
                    onChange={(e) => setDriveClientId(e.target.value)}
                    placeholder="Google OAuth Client ID"
                    className="px-3 py-2 border border-[#E5E7EB] rounded-lg font-mono"
                  />
                  <input
                    type="text"
                    value={driveFolderId}
                    onChange={(e) => setDriveFolderId(e.target.value)}
                    placeholder="Shared Drive Folder ID"
                    className="px-3 py-2 border border-[#E5E7EB] rounded-lg font-mono"
                  />
                </div>
                <input
                  type="password"
                  value={driveToken}
                  onChange={(e) => setDriveToken(e.target.value)}
                  placeholder="OAuth Access Token"
                  className="w-full px-3 py-2 border border-[#E5E7EB] rounded-lg font-mono"
                />
                <div className="flex gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      if (!driveClientId.trim()) {
                        pushToast(tx("Enter your Google OAuth Client ID first.", "请先填写 Google OAuth Client ID。", "請先填寫 Google OAuth Client ID。"), "warning");
                        return;
                      }
                      window.open(buildGoogleOAuthUrl(driveClientId, window.location.href), "_blank");
                    }}
                    className="px-3.5 py-2 rounded-lg border border-[#E5E7EB] font-semibold hover:bg-[#F3F4F6]"
                  >
                    {tx("Authorize Drive", "授权 Google Drive", "授權 Google Drive")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDrivePull()}
                    className="px-3.5 py-2 rounded-lg bg-[#FF6600] text-white font-bold hover:bg-[#E55A00]"
                  >
                    {tx("Pull Sync Bundles", "拉取网盘增量数据", "拉取雲端增量資料")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      disconnectDriveByos();
                      setDriveToken("");
                      pushToast(tx("Disconnected Google Drive BYOS.", "已断开 Google Drive 连接。", "已中斷 Google Drive 連線。"), "info");
                    }}
                    className="px-3.5 py-2 rounded-lg border border-[#E5E7EB] text-zinc-500 hover:text-[#09090B]"
                  >
                    {tx("Disconnect", "断开连接", "中斷連線")}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Roles & Access */}
          {activeTab === "roles" && (
            <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
                <h2 className="font-bold text-sm text-[#09090B]">
                  {tx(`Team Role Permissions (${members.length})`, `成员角色权限管理 (${members.length})`, `成員角色權限管理 (${members.length})`)}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8F9FC] uppercase text-zinc-500 border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-5 py-2.5">{tx("Employee ID", "员工编号", "員工編號")}</th>
                      <th className="px-5 py-2.5">{tx("Member", "成员", "成員")}</th>
                      <th className="px-5 py-2.5">{tx("Department", "部门", "部門")}</th>
                      <th className="px-5 py-2.5">{tx("Role", "角色", "角色")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {members.map((m) => (
                      <tr key={m.id} className="hover:bg-[#F3F4F6]/60">
                        <td className="px-5 py-2.5 font-mono text-zinc-700">{m.employeeCode || m.id}</td>
                        <td className="px-5 py-2.5 font-semibold text-[#09090B]">{m.displayName}</td>
                        <td className="px-5 py-2.5 font-mono text-zinc-500">{m.teamId}</td>
                        <td className="px-5 py-2.5">
                          <select
                            aria-label={`Role for ${m.displayName}`}
                            disabled={m.id === session?.currentUser.id}
                            value={m.role}
                            onChange={(e) => void updateMemberRole(m, e.target.value as Role)}
                            className="min-h-[44px] sm:min-h-[32px] px-2.5 py-1 border border-[#E5E7EB] rounded-lg sm:rounded bg-white"
                          >
                            <option value="owner">owner</option>
                            <option value="admin">admin</option>
                            <option value="team_manager">team_manager</option>
                            <option value="employee">employee</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </AnalyticsGate>
    </AppShell>
  );
}
