"use client";

import React, { useEffect, useState } from "react";
import { Download, Upload, Search, Cloud, Sparkles, Copy, Plus, RefreshCw } from "lucide-react";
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
import { exportWorkspaceBackupZip, restoreWorkspaceBackupZip } from "@/lib/backupZip";
import {
  db,
  findUnclassifiedItems,
  formatHms,
  reclassifyAllStoredIntervals,
  StoredInterval,
  UnclassifiedItem,
} from "@/lib/db";
import {
  buildGoogleOAuthUrl,
  disconnectDriveByos,
  getDriveByosConfig,
  pullDriveBundlesIntoDexie,
  saveDriveByosConfig,
} from "@/lib/driveByos";
import { useI18n } from "@/lib/i18n";
import { pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { webrtcSync } from "@/lib/webrtcSync";
import { useWorkspace } from "@/lib/workspaceContext";

export default function SettingsPage() {
  const { tx } = useI18n();
  const { session, members, refreshVault, vaultVersion } = useWorkspace();
  const [appRules, setAppRules] = useState<AppRule[]>([]);
  const [unclassified, setUnclassified] = useState<UnclassifiedItem[]>([]);
  const [search, setSearch] = useState("");
  const [idleSec, setIdleSec] = useState(300);
  const [shotSec, setShotSec] = useState(900);
  const [blurEnabled, setBlurEnabled] = useState(false);
  const [retentionDays, setRetentionDays] = useState(90);
  const [mode, setMode] = useState<"visible" | "silent">("visible");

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
    void (async () => {
      const [rules, ivs] = await Promise.all([
        db.appRules.toArray(),
        db.intervals.toArray(),
      ]);
      const activeRules = rules.length ? rules : DEFAULT_APP_CATALOG;
      setAppRules(activeRules);
      setUnclassified(findUnclassifiedItems(ivs as StoredInterval[], activeRules));
      if (session?.policy) {
        setIdleSec(session.policy.idleThresholdSec);
        setShotSec(session.policy.screenshotIntervalSec);
        setBlurEnabled(session.policy.blurEnabled);
        setRetentionDays(session.policy.retentionDays);
        setMode(session.policy.mode);
      }
      const d = getDriveByosConfig();
      if (d) {
        setDriveClientId(d.clientId);
        setDriveFolderId(d.folderId);
        setDriveToken(d.accessToken);
      }
    })();
  }, [session, vaultVersion]);

  async function bumpRulesVersionAndSync(updatedRules: AppRule[], actionLabel: string) {
    const curSess = await db.sessions.get("active");
    const nextVer = (curSess?.rulesVersion ?? 1) + 1;
    if (curSess) {
      await db.sessions.update("active", { rulesVersion: nextVer });
    }
    const reclass = await reclassifyAllStoredIntervals(updatedRules);
    await pushCurrentVaultConfigToRemote();
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
    setStatusMsg(
      `${actionLabel} (Rules v${nextVer} · Reclassified ${reclass.updatedCount} intervals automatically).`
    );
  }

  async function savePolicy() {
    if (!session) return;
    await db.sessions.update("active", {
      policy: {
        ...session.policy,
        mode,
        idleThresholdSec: idleSec,
        screenshotIntervalSec: shotSec,
        blurEnabled,
        retentionDays,
      },
    });
    await pushCurrentVaultConfigToRemote();
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
    setStatusMsg(
      tx(
        "Tracking rules saved and pushed to connected computers.",
        "追踪策略已保存并同步至所有已连接员工电脑。",
        "追蹤策略已儲存並同步至所有已連線員工電腦。"
      )
    );
  }

  async function updateMemberRole(member: OrgMember, role: Role) {
    await db.members.put({ ...member, role });
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
    setStatusMsg(`Updated ${member.displayName} role to ${role}.`);
  }

  async function updateRuleScore(rule: AppRule, score: ProductivityScore) {
    const next = { ...rule, productivityScore: score };
    await db.appRules.put(next);
    const nextList = appRules.map((r) => (r.pattern === rule.pattern ? next : r));
    setAppRules(nextList);
    await bumpRulesVersionAndSync(nextList, `Updated "${rule.pattern}"`);
  }

  async function addCustomRule(e: React.FormEvent) {
    e.preventDefault();
    const pat = newPattern.trim().toLowerCase();
    const disp = newDisplay.trim() || pat;
    const cat = newCat.trim() || "Custom";
    if (!pat) return;

    const rule: AppRule = {
      pattern: pat,
      displayName: disp,
      category: cat,
      productivityScore: newScore,
    };
    await db.appRules.put(rule);
    const nextList = [rule, ...appRules.filter((r) => r.pattern.toLowerCase() !== pat)];
    setAppRules(nextList);
    setNewPattern("");
    setNewDisplay("");
    await bumpRulesVersionAndSync(nextList, `Added rule "${pat}"`);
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
    return [
      `You are a business workforce productivity analyst.`,
      `Classify each unclassified employee software executable or website domain below into a clean JSON array.`,
      `Rules for "productivityScore":`,
      `- 1  = Productive (work tools, CRM, ERP, email, office docs, design, engineering, client comms)`,
      `- 0  = Neutral (OS utilities, login pages, neutral search, banking/admin unless clearly work)`,
      `- -1 = Unproductive (gaming, video streaming, shopping, personal social media distractions)`,
      ``,
      `Respond ONLY with valid JSON matching this schema (no markdown fences):`,
      `[{"pattern":"exact_pattern_below","displayName":"Clean Name","category":"Category","productivityScore":1}]`,
      ``,
      `Unclassified items from ${session?.orgName || "company"} logs:`,
      listText || "- (no unclassified items yet — add your own patterns)",
    ].join("\n");
  }

  function copyAiPrompt() {
    void navigator.clipboard.writeText(buildAiClassifierPrompt());
    setCopiedPrompt(true);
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
        setStatusMsg("AI JSON must be an array of rule objects.");
        return;
      }
      const imported: AppRule[] = [];
      for (const item of parsed) {
        const pat = String(item.pattern || "").trim().toLowerCase();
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
        setStatusMsg("No valid rule entries found in pasted JSON.");
        return;
      }
      await db.appRules.bulkPut(imported);
      const mergedMap = new Map(appRules.map((r) => [r.pattern.toLowerCase(), r]));
      for (const r of imported) mergedMap.set(r.pattern.toLowerCase(), r);
      const nextList = Array.from(mergedMap.values());
      setAppRules(nextList);
      setAiJsonInput("");
      await bumpRulesVersionAndSync(nextList, `AI-classified ${imported.length} items`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? `Invalid JSON: ${err.message}` : "Failed to parse JSON");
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
    setStatusMsg("Exported full workspace backup (.zip).");
  }

  async function handleRestoreBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await restoreWorkspaceBackupZip(file);
    await refreshVault();
    setStatusMsg(`Restored ${res.intervalsRestored} intervals & ${res.screenshotsRestored} screenshots.`);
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
      setStatusMsg(`Google Drive: pulled ${res.filesPulled} files (${res.intervalsImported} intervals).`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Drive pull error");
    }
  }

  const filteredRules = appRules.filter(
    (r) =>
      r.pattern.toLowerCase().includes(search.toLowerCase()) ||
      r.displayName.toLowerCase().includes(search.toLowerCase()) ||
      r.category.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <AppShell>
      <AnalyticsGate requireSetup={false}>
        <div className="space-y-6">
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div>
              <h1 className="text-xl font-bold text-[#09090B]">
                {tx("Settings, Tracking & AI Rule Classifier", "追踪设置、软件分类库与 AI 智能归类", "追蹤設定、軟件分類庫與 AI 智能歸類")}
              </h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                {tx(
                  "Manage tracking thresholds, discover unclassified apps/websites, and classify them in 1 click using AI.",
                  "配置空闲阈值与截图规则，自动发现员工新打开的软件和网站，并一键导出给 AI 批量分类。",
                  "設定閒置閾值與截圖規則，自動發現員工新開啟的軟件與網站，並一鍵匯出給 AI 批次分類。"
                )}
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-[#09090B] text-white font-mono text-xs font-bold">
              Rules Version v{session?.rulesVersion ?? 1} · {appRules.length} rules
            </span>
          </div>

          {statusMsg && (
            <div className="bg-[#FFF3EB] border border-[#FFD5B8] text-[#09090B] rounded-xl px-4 py-3 text-xs font-semibold">
              {statusMsg}
            </div>
          )}

          {/* Unclassified Apps & Websites Discovery + 1-Click AI Prompt */}
          <div className="bg-white border-2 border-[#FF6600]/40 rounded-xl p-5 space-y-4">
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
                    "Items below appeared in employee activity logs without a Productive/Unproductive rule yet. Copy to AI -> Paste JSON -> Auto-reclassify past & future data.",
                    "以下软件或网站已出现在员工电脑记录中但尚未在分类库中。一键复制给 AI 生成 JSON 后粘贴导入，系统会自动升级规则版本并重算历史评分。",
                    "以下軟件或網站已出現在員工電腦紀錄中但尚未分類。一鍵複製給 AI 生成 JSON 後貼上匯入，系統會自動升級規則版本並重算歷史評分。"
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={copyAiPrompt}
                data-testid="copy-ai-classifier-prompt"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedPrompt
                  ? tx("Copied Prompt + Items!", "已复制未分类清单 + AI提示词！", "已複製清單與 AI 提示詞！")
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FAFAFA] border border-[#E4E4E7] hover:border-[#FF6600] text-xs"
                  >
                    <span className="font-mono font-bold text-[#09090B]">{u.identifier}</span>
                    <span className="text-[10px] text-zinc-500">
                      ({u.kind} · {formatHms(u.totalSec)})
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                {tx(
                  "All currently synced apps and websites are covered by your rule matrix!",
                  "当前已同步的所有软件和网站均已完成分类！",
                  "目前已同步的所有軟件與網站皆已完成分類！"
                )}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-[#E4E4E7]">
              {/* Manual Add Rule */}
              <form onSubmit={(e) => void addCustomRule(e)} className="space-y-2.5">
                <div className="text-xs font-bold text-[#09090B]">
                  {tx("Add / Update Rule Manually", "手动新增或更新分类规则", "手動新增或更新分類規則")}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newPattern}
                    onChange={(e) => setNewPattern(e.target.value)}
                    placeholder="Pattern (e.g. erp.internal.local)"
                    className="px-3 py-2 border border-[#E4E4E7] rounded-lg text-xs font-mono"
                    required
                  />
                  <input
                    type="text"
                    value={newDisplay}
                    onChange={(e) => setNewDisplay(e.target.value)}
                    placeholder={tx("Display Name", "显示名称", "顯示名稱")}
                    className="px-3 py-2 border border-[#E4E4E7] rounded-lg text-xs"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value)}
                    placeholder={tx("Category", "类别", "類別")}
                    className="px-3 py-2 border border-[#E4E4E7] rounded-lg text-xs"
                  />
                  <select
                    value={newScore}
                    onChange={(e) => setNewScore(Number(e.target.value) as ProductivityScore)}
                    className="px-2 py-2 border border-[#E4E4E7] rounded-lg text-xs"
                  >
                    <option value={1}>Productive (+1)</option>
                    <option value={0}>Neutral (0)</option>
                    <option value={-1}>Unproductive (-1)</option>
                  </select>
                  <button
                    type="submit"
                    data-testid="add-custom-rule-btn"
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800"
                  >
                    <Plus className="w-3.5 h-3.5" /> {tx("Save Rule", "保存规则", "儲存規則")}
                  </button>
                </div>
              </form>

              {/* Paste AI JSON */}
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
                  className="w-full p-2.5 border border-[#E4E4E7] rounded-lg text-[11px] font-mono"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void applyAiClassificationJson()}
                    data-testid="apply-ai-json-btn"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {tx("Import AI Rules & Reclassify", "导入规则并自动重算历史", "匯入規則並自動重算歷史")}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Tracking Policies */}
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-5 space-y-4">
              <h2 className="font-semibold text-sm text-[#09090B]">
                {tx("Tracking Policies", "追踪规则参数", "追蹤規則參數")}
              </h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">Agent Mode</label>
                  <select value={mode} onChange={(e) => setMode(e.target.value as "visible" | "silent")} className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg">
                    <option value="visible">Visible Mode (Tray UI)</option>
                    <option value="silent">Silent Mode</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Idle Threshold", "键鼠无操作判定时长", "鍵鼠無操作判定時長")}
                  </label>
                  <select value={idleSec} onChange={(e) => setIdleSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg">
                    <option value={60}>1 min</option>
                    <option value={300}>5 min</option>
                    <option value={600}>10 min</option>
                    <option value={900}>15 min</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Screenshot Interval", "截图频率", "截圖頻率")}
                  </label>
                  <select value={shotSec} onChange={(e) => setShotSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg">
                    <option value={0}>Off</option>
                    <option value={300}>Every 5m (Random)</option>
                    <option value={600}>Every 10m (Random)</option>
                    <option value={900}>Every 15m (Random)</option>
                    <option value={1800}>Every 30m (Random)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Local Retention", "电脑端保留天数", "電腦端保留天數")}
                  </label>
                  <select value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg">
                    <option value={30}>30 Days</option>
                    <option value={60}>60 Days</option>
                    <option value={90}>90 Days</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-zinc-700">
                <input type="checkbox" checked={blurEnabled} onChange={(e) => setBlurEnabled(e.target.checked)} />
                {tx(
                  "Apply 6px privacy blur locally before saving screenshots",
                  "截图保存前在本地自动进行 6px 隐私模糊处理",
                  "截圖儲存前在本地自動進行 6px 隱私模糊處理"
                )}
              </label>
              <button type="button" onClick={() => void savePolicy()} className="px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]">
                {tx("Save & Push Policy", "保存并下发策略", "儲存並下發策略")}
              </button>
            </div>

            {/* Workspace Backup & BYOS Drive */}
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-5 space-y-4">
              <h2 className="font-semibold text-sm text-[#09090B]">
                {tx("Workspace Backup & Google Drive Sync", "本地数据备份与 Google Drive 同步", "本地資料備份與 Google Drive 同步")}
              </h2>
              <p className="text-xs text-zinc-500">
                {tx(
                  "Export your browser dashboard history as a .zip file or pull bundles from your own Google Drive folder.",
                  "可随时导出浏览器端工作记录快照 (.zip)，或连接您自己的 Google Drive 文件夹进行离线异步同步。",
                  "可隨時匯出瀏覽器端工作紀錄快照 (.zip)，或連接您自己的 Google Drive 資料夾進行非同步備份。"
                )}
              </p>
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handleExportBackup()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800"
                >
                  <Download className="w-3.5 h-3.5" /> Export Backup (.zip)
                </button>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-semibold hover:bg-zinc-50 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> Restore Backup (.zip)
                  <input type="file" accept=".zip" className="hidden" onChange={(e) => void handleRestoreBackup(e)} />
                </label>
              </div>

              <div className="pt-3 border-t border-[#E4E4E7] space-y-2.5 text-xs">
                <div className="font-semibold text-zinc-700 flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-[#FF6600]" /> Optional Google Drive Folder Sync
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={driveClientId}
                    onChange={(e) => setDriveClientId(e.target.value)}
                    placeholder="Google OAuth Client ID"
                    className="px-2.5 py-1.5 border border-[#E4E4E7] rounded-lg font-mono"
                  />
                  <input
                    type="text"
                    value={driveFolderId}
                    onChange={(e) => setDriveFolderId(e.target.value)}
                    placeholder="Shared Drive Folder ID"
                    className="px-2.5 py-1.5 border border-[#E4E4E7] rounded-lg font-mono"
                  />
                </div>
                <input
                  type="password"
                  value={driveToken}
                  onChange={(e) => setDriveToken(e.target.value)}
                  placeholder="OAuth Access Token"
                  className="w-full px-2.5 py-1.5 border border-[#E4E4E7] rounded-lg font-mono"
                />
                <div className="flex gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      if (driveClientId) window.open(buildGoogleOAuthUrl(driveClientId, window.location.href), "_blank");
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#E4E4E7] font-semibold hover:bg-zinc-50"
                  >
                    Authorize Drive
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDrivePull()}
                    className="px-3 py-1.5 rounded-lg bg-[#FF6600] text-white font-bold hover:bg-[#E55A00]"
                  >
                    Pull Sync Bundles
                  </button>
                  <button
                    type="button"
                    onClick={() => { disconnectDriveByos(); setDriveToken(""); }}
                    className="px-3 py-1.5 rounded-lg border border-[#E4E4E7] text-zinc-500"
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Classification Matrix Table */}
          <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between flex-wrap gap-3">
              <h2 className="font-semibold text-sm text-[#09090B]">
                App &amp; Website Classification Matrix ({appRules.length} rules)
              </h2>
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tx("Search app or domain...", "搜索软件或域名...", "搜尋軟件或網域...")}
                  className="w-full pl-8 pr-3 py-1.5 border border-[#E4E4E7] rounded-lg text-xs"
                />
              </div>
            </div>
            <div className="max-h-[380px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFAFA] uppercase text-zinc-500 sticky top-0 border-b border-[#E4E4E7]">
                  <tr>
                    <th className="px-5 py-2.5">Pattern</th>
                    <th className="px-5 py-2.5">Display Name</th>
                    <th className="px-5 py-2.5">Category</th>
                    <th className="px-5 py-2.5">Productivity Label</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {filteredRules.slice(0, 80).map((r) => (
                    <tr key={r.pattern} className="hover:bg-[#FAFAFA]">
                      <td className="px-5 py-2 font-mono text-zinc-700">{r.pattern}</td>
                      <td className="px-5 py-2 font-medium text-[#09090B]">{r.displayName}</td>
                      <td className="px-5 py-2 text-zinc-500">{r.category}</td>
                      <td className="px-5 py-2">
                        <select
                          value={r.productivityScore}
                          onChange={(e) => void updateRuleScore(r, Number(e.target.value) as ProductivityScore)}
                          className={`px-2 py-1 border border-[#E4E4E7] rounded font-semibold ${
                            r.productivityScore > 0
                              ? "text-emerald-700 bg-emerald-50"
                              : r.productivityScore < 0
                                ? "text-rose-700 bg-rose-50"
                                : "text-zinc-600 bg-zinc-50"
                          }`}
                        >
                          <option value={1}>Productive (+1)</option>
                          <option value={0}>Neutral (0)</option>
                          <option value={-1}>Unproductive (-1)</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Members & Role Permissions */}
          <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between">
              <h2 className="font-semibold text-sm text-[#09090B]">
                {tx(`Team Role Permissions (${members.length})`, `成员权限管理 (${members.length})`, `成員權限管理 (${members.length})`)}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFAFA] uppercase text-zinc-500 border-b border-[#E4E4E7]">
                  <tr>
                    <th className="px-5 py-2.5">ID</th>
                    <th className="px-5 py-2.5">Member</th>
                    <th className="px-5 py-2.5">Department</th>
                    <th className="px-5 py-2.5">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {members.map((m) => (
                    <tr key={m.id}>
                      <td className="px-5 py-2.5 font-mono text-zinc-700">{m.employeeCode || m.id}</td>
                      <td className="px-5 py-2.5 font-semibold text-[#09090B]">{m.displayName}</td>
                      <td className="px-5 py-2.5 font-mono text-zinc-500">{m.teamId}</td>
                      <td className="px-5 py-2.5">
                        <select
                          value={m.role}
                          onChange={(e) => void updateMemberRole(m, e.target.value as Role)}
                          className="px-2 py-1 border border-[#E4E4E7] rounded"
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
        </div>
      </AnalyticsGate>
    </AppShell>
  );
}
