"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpDown,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  LogOut,
  Pencil,
  RefreshCw,
  Rocket,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { OrgMember, Role } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { AddEmployeeModal } from "@/components/AddEmployeeModal";
import { HelpTip } from "@/components/HelpTip";
import { SectionTabs } from "@/components/SectionTabs";
import { EmptyStateCard } from "@/components/StatePrimitives";
import { useToast } from "@/components/ToastProvider";
import { compareSemver, db, escapeCsvCell } from "@/lib/db";
import { LATEST_AGENT_VERSION, useLatestAgentRelease } from "@/lib/agentRelease";
import { pullRemoteOrgConfig, pushCurrentVaultConfigToRemote, smartEdgeFetch } from "@/lib/orgApi";
import { useI18n } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspaceContext";

type SortKey = "code" | "name" | "team" | "status";

export default function TeamAndAccountPage() {
  const router = useRouter();
  const { tx } = useI18n();
  const { pushToast } = useToast();
  const agentRelease = useLatestAgentRelease();
  const {
    session,
    members,
    livePeers,
    simulatorActive,
    demoSandbox,
    signOutWorkspace,
    refreshVault,
    bumpDemoVersion,
  } = useWorkspace();

  const [addOpen, setAddOpen] = useState(false);
  const [newTeamName, setNewTeamName] = useState("");
  const [licenseKeyInput, setLicenseKeyInput] = useState("");
  const [activatingKey, setActivatingKey] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const [rosterSearch, setRosterSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("code");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const [editingMember, setEditingMember] = useState<OrgMember | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editCode, setEditCode] = useState("");
  const [editTeamId, setEditTeamId] = useState("");
  const [editRole, setEditRole] = useState<Role>("employee");
  const [savingEdit, setSavingEdit] = useState(false);

  const companyId = session?.inviteCode ?? "";
  const onlineIds = useMemo(() => new Set(livePeers.map((p) => p.employeeId)), [livePeers]);
  const teams = session?.teams ?? [{ id: "default", name: "Core Team" }];
  const canManage =
    !session || session.currentUser.role === "owner" || session.currentUser.role === "admin";

  const filteredMembers = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    const list = q
      ? members.filter((m) =>
          [m.employeeCode, m.displayName, m.email, m.teamId, m.role]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(q)
        )
      : members;

    const dir = sortDir === "asc" ? 1 : -1;
    const statusScore = (m: OrgMember) =>
      onlineIds.has(m.id) ? 3 : m.deviceId ? 2 : 1;

    return [...list].sort((a, b) => {
      if (sortKey === "name") return a.displayName.localeCompare(b.displayName) * dir;
      if (sortKey === "team") return a.teamId.localeCompare(b.teamId) * dir;
      if (sortKey === "status") return (statusScore(a) - statusScore(b)) * dir;
      return (a.employeeCode || a.id).localeCompare(b.employeeCode || b.id) * dir;
    });
  }, [members, rosterSearch, sortKey, sortDir, onlineIds]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir(key === "status" ? "desc" : "asc");
    }
  }

  function handleExportRosterCsv() {
    const header = ["Employee ID", "Name", "Email", "Department", "Role", "Device Status"].join(",");
    const lines = filteredMembers.map((m) => {
      const isLive = onlineIds.has(m.id);
      const st = isLive ? "Live" : m.deviceId ? "Connected (Offline)" : "Pending Install";
      return [
        escapeCsvCell(m.employeeCode || m.id),
        escapeCsvCell(m.displayName),
        escapeCsvCell(m.email || ""),
        escapeCsvCell(m.teamId),
        escapeCsvCell(m.role),
        escapeCsvCell(st),
      ].join(",");
    });
    const csv = "\uFEFF" + [header, ...lines].join("\r\n") + "\r\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `BOOMTEAM_Roster_${companyId || "team"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      tx(`Exported ${filteredMembers.length} employees to CSV.`, `已导出 ${filteredMembers.length} 名员工清单 CSV。`, `已匯出 ${filteredMembers.length} 位員工清單 CSV。`),
      "success"
    );
  }

  async function handleRoleChange(member: OrgMember, role: Role) {
    if (simulatorActive && demoSandbox) {
      const idx = demoSandbox.members.findIndex((m) => m.id === member.id);
      if (idx >= 0) demoSandbox.members[idx] = { ...member, role };
      bumpDemoVersion();
      pushToast(tx(`Updated ${member.displayName}'s role (Demo Sandbox).`, `已修改 ${member.displayName} 权限（演示模式）。`, `已修改 ${member.displayName} 權限（展示模式）。`), "success");
      return;
    }
    await db.members.put({ ...member, role });
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
    const msg = tx(`Updated ${member.displayName}'s role to ${role}.`, `已将 ${member.displayName} 角色修改为 ${role}。`, `已將 ${member.displayName} 角色修改為 ${role}。`);
    setStatusMsg(msg);
    pushToast(msg, "success");
  }

  function openEditModal(member: OrgMember) {
    setEditingMember(member);
    setEditName(member.displayName);
    setEditEmail(member.email ?? "");
    setEditCode(member.employeeCode ?? "");
    setEditTeamId(member.teamId || teams[0]?.id || "default");
    setEditRole(member.role);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMember || !editName.trim()) return;
    setSavingEdit(true);
    try {
      const updated: OrgMember = {
        ...editingMember,
        displayName: editName.trim(),
        email: editEmail.trim(),
        employeeCode: editCode.trim() ? editCode.trim().toUpperCase() : editingMember.employeeCode,
        teamId: editTeamId || editingMember.teamId,
        role: editingMember.id === session?.currentUser.id ? editingMember.role : editRole,
      };
      if (simulatorActive && demoSandbox) {
        const idx = demoSandbox.members.findIndex((m) => m.id === updated.id);
        if (idx >= 0) demoSandbox.members[idx] = updated;
        bumpDemoVersion();
        setEditingMember(null);
        pushToast(tx(`Updated ${updated.displayName} (Demo Sandbox).`, `已更新 ${updated.displayName}（演示模式）。`, `已更新 ${updated.displayName}（展示模式）。`), "success");
        return;
      }
      await db.members.put(updated);
      if (session && updated.id === session.currentUser.id) {
        await db.sessions.update("active", { currentUser: updated });
      }
      await pushCurrentVaultConfigToRemote();
      await refreshVault();
      const msg = tx(
        `Updated details for ${updated.displayName}.`,
        `已更新 ${updated.displayName} 的员工资料。`,
        `已更新 ${updated.displayName} 的員工資料。`
      );
      setStatusMsg(msg);
      pushToast(msg, "success");
      setEditingMember(null);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleRemoveMember(member: OrgMember) {
    if (member.id === session?.currentUser.id) return;
    if (simulatorActive && demoSandbox) {
      demoSandbox.members = demoSandbox.members.filter((m) => m.id !== member.id);
      bumpDemoVersion();
      pushToast(tx(`Removed ${member.displayName} (Demo Sandbox).`, `已移除 ${member.displayName}（演示模式）。`, `已移除 ${member.displayName}（展示模式）。`), "info");
      return;
    }
    await db.members.delete(member.id);
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
    const msg = tx(`Removed ${member.displayName} from workspace.`, `已从公司名单中移除 ${member.displayName}。`, `已從公司名單中移除 ${member.displayName}。`);
    setStatusMsg(msg);
    pushToast(msg, "info");
  }

  async function handleAddTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !newTeamName.trim()) return;
    const id = newTeamName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_") || `dept_${Date.now()}`;
    const nextTeams = [...teams.filter((t) => t.id !== id), { id, name: newTeamName.trim() }];
    if (simulatorActive && demoSandbox) {
      demoSandbox.session.teams = nextTeams;
      setNewTeamName("");
      bumpDemoVersion();
      pushToast(tx(`Added department "${newTeamName.trim()}" (Demo).`, `已新增部门「${newTeamName.trim()}」（演示）。`, `已新增部門「${newTeamName.trim()}」（展示）。`), "success");
      return;
    }
    await db.sessions.update("active", { teams: nextTeams });
    setNewTeamName("");
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
    const msg = tx(`Added department "${newTeamName.trim()}".`, `已新增部门「${newTeamName.trim()}」。`, `已新增部門「${newTeamName.trim()}」。`);
    setStatusMsg(msg);
    pushToast(msg, "success");
  }

  async function handleRefreshStatus() {
    if (simulatorActive) {
      pushToast(tx("Sample Demo peer statuses are live.", "演示示例在线状态已为最新。", "展示範例在線狀態已為最新。"), "info");
      return;
    }
    setRefreshing(true);
    try {
      await pullRemoteOrgConfig();
      await refreshVault();
      const msg = tx("Synced latest employee pairing status from server.", "已从服务器同步最新员工电脑配对状态。", "已從伺服器同步最新員工電腦配對狀態。");
      setStatusMsg(msg);
      pushToast(msg, "success");
    } finally {
      setRefreshing(false);
    }
  }

  function copyInstallMessage(m: OrgMember) {
    const winUrl = agentRelease.windowsUrl;
    const empCode = m.employeeCode || m.email || m.id;
    const deepLink = `boomteam://pair?company=${encodeURIComponent(companyId)}&emp=${encodeURIComponent(empCode)}`;
    const txt = [
      `Hi ${m.displayName}, please connect your work computer to ${session?.orgName || "our company"} on BOOM TEAM:`,
      `1. Download & install: ${winUrl}`,
      `2. Open BOOM TEAM from your system tray and enter:`,
      `   - Company Account ID: ${companyId}`,
      `   - Employee ID: ${empCode}`,
      `Or click 1-Click Connect after installing: ${deepLink}`,
    ].join("\n");
    void navigator.clipboard.writeText(txt);
    setCopiedId(m.id);
    pushToast(tx(`Copied setup instructions for ${m.displayName}.`, `已复制 ${m.displayName} 的安装配对消息。`, `已複製 ${m.displayName} 的安裝配對訊息。`), "success");
    setTimeout(() => setCopiedId(""), 2000);
  }

  async function handleSignOut() {
    await signOutWorkspace();
    router.push("/login?mode=login");
  }

  async function handleActivateLicense(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !licenseKeyInput.trim()) return;
    if (simulatorActive) {
      pushToast(tx("Exit Demo Mode to activate a live company license key.", "请先退出演示模式，再为真实公司账号激活密钥。", "請先退出展示模式，再為真實公司帳號啟用金鑰。"), "warning");
      return;
    }
    setActivatingKey(true);
    setStatusMsg("");
    try {
      const { res } = await smartEdgeFetch(
        "/api/org/activate-license",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.token}`,
          },
          body: JSON.stringify({ keyId: licenseKeyInput.trim().toUpperCase() }),
        },
        session.signalingUrl
      );
      const json = (await res.json()) as { ok?: boolean; error?: string; license?: { keyId: string; plan: string } };
      if (!res.ok || !json.ok || !json.license) {
        const errText = json.error || tx("License activation failed.", "密钥激活失败。", "金鑰啟用失敗。");
        setStatusMsg(errText);
        pushToast(errText, "error");
        return;
      }
      await db.sessions.update("active", { license: json.license as never });
      await refreshVault();
      setLicenseKeyInput("");
      const okMsg = tx(
        `Activated ${json.license.plan.toUpperCase()} subscription (${json.license.keyId}).`,
        `已激活 ${json.license.plan.toUpperCase()} 订阅（${json.license.keyId}）。`,
        `已啟用 ${json.license.plan.toUpperCase()} 訂閱（${json.license.keyId}）。`
      );
      setStatusMsg(okMsg);
      pushToast(okMsg, "success");
    } catch (err) {
      const errText = err instanceof Error ? err.message : "Network error";
      setStatusMsg(errText);
      pushToast(errText, "error");
    } finally {
      setActivatingKey(false);
    }
  }

  return (
    <AppShell>
      <AnalyticsGate requireSetup={false}>
        <div className="space-y-5">
          <SectionTabs group="workspace" />
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h1 className="text-xl font-bold text-[#09090B]">
                {tx("Team & Employees", "员工与设备管理", "員工與裝置管理")}
              </h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                {tx(
                  "Manage your Company Account ID, assign Employee IDs (email optional), and send computer pairing links.",
                  "管理公司账号 ID、分配员工编号（邮箱可选）并一键复制电脑配对安装指引。",
                  "管理公司帳號 ID、分配員工編號（信箱選填）並一鍵複製電腦配對安裝指引。"
                )}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleExportRosterCsv}
                data-testid="export-roster-csv"
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold hover:border-[#FF6600]"
              >
                <Download className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#FF6600]" />
                {tx("Export CSV", "导出名单", "匯出名單")}
              </button>
              <Link
                href="/onboarding"
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold hover:bg-[#F3F4F6]"
              >
                <Rocket className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#FF6600]" /> {tx("Setup Checklist", "安装设置向导", "安裝設定精靈")}
              </Link>
              {canManage && session && !simulatorActive && (
                <button
                  type="button"
                  onClick={() => setAddOpen(true)}
                  data-testid="team-add-employee-btn"
                  className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl sm:rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  <UserPlus className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> {tx("Add Employee", "添加员工", "新增員工")}
                </button>
              )}
            </div>
          </div>

          {statusMsg && (
            <div className="bg-[#FFF3EB] border border-[#FFD5B8] text-[#09090B] rounded-xl px-4 py-2.5 text-xs font-semibold">
              {statusMsg}
            </div>
          )}

          {/* Account Summary Card */}
          {session && (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6">
              <div className="flex items-center justify-between flex-wrap gap-4 pb-4 border-b border-[#E5E7EB]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#09090B] text-[#FF6600] grid place-items-center font-black">
                    {session.orgName.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <h2 className="font-bold text-base text-[#09090B]">{session.orgName}</h2>
                    <div className="text-xs text-zinc-500">
                      {tx("Signed in as", "当前登录：", "目前登入：")}{" "}
                      <strong>{session.currentUser.displayName}</strong> ({session.currentUser.email || session.currentUser.employeeCode}) ·{" "}
                      <span className="uppercase font-semibold text-[#FF6600]">{session.currentUser.role}</span>
                    </div>
                  </div>
                </div>
                {!simulatorActive && (
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] text-xs font-semibold text-zinc-700 hover:bg-[#F3F4F6]"
                  >
                    <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> {tx("Sign Out", "退出登录", "登出")}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
                <div className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
                  <div className="text-[11px] font-bold uppercase text-zinc-600">
                    {tx("Company Account ID", "公司账号 ID", "公司帳號 ID")}
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-xl font-black font-mono text-[#FF6600] tracking-wider tabular-nums">
                      {session.inviteCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(session.inviteCode);
                        pushToast(tx("Copied Company Account ID.", "已复制公司账号 ID。", "已複製公司帳號 ID。"), "success");
                      }}
                      aria-label="Copy Company Account ID"
                      className="w-11 h-11 sm:w-9 sm:h-9 grid place-items-center rounded-xl sm:rounded-lg bg-white border border-[#E5E7EB] hover:border-[#FF6600]"
                    >
                      <Copy className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] font-bold uppercase text-zinc-600 inline-flex items-center gap-1">
                      {tx("License Key (金鑰ID)", "授权密钥 (金鑰ID)", "授權金鑰 (金鑰ID)")}
                      <HelpTip entryId="license_key" />
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#DCFCE7] text-emerald-800 text-[10px] font-bold uppercase">
                      {session.license?.keyId ? `${session.license.plan} Active` : tx("7-Day Trial", "7 天试用", "7 天試用")}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-600">
                    {session.license?.keyId
                      ? `Key: ${session.license.keyId} · Max ${session.license.maxSeats} seats`
                      : tx(
                          "Paste your Gumroad License Key below or visit Plan & Billing:",
                          "购买 Gumroad 订阅后可在此粘贴金鑰ID，或前往订阅页管理：",
                          "購買 Gumroad 訂閱後可在此貼上金鑰ID，或前往訂閱頁管理："
                        )}
                  </div>
                  <form onSubmit={(e) => void handleActivateLicense(e)} className="flex gap-2">
                    <input
                      type="text"
                      autoCapitalize="characters"
                      value={licenseKeyInput}
                      onChange={(e) => setLicenseKeyInput(e.target.value.toUpperCase())}
                      placeholder="BOOM-XXXX-XXXX-XXXX"
                      aria-label="License Key"
                      className="flex-1 min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs font-mono bg-white uppercase"
                    />
                    <button
                      type="submit"
                      disabled={activatingKey}
                      className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl sm:rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 shrink-0"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#FF6600]" />
                      {activatingKey ? "..." : tx("Activate", "激活", "啟用")}
                    </button>
                  </form>
                </div>

                <form onSubmit={(e) => void handleAddTeam(e)} className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
                  <div className="text-[11px] font-bold uppercase text-zinc-600 mb-1.5">
                    {tx("Create Department / Team", "创建新部门 / 团队", "建立新部門 / 團隊")}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      placeholder={tx("e.g. Sales", "例如：销售部", "例如：業務部")}
                      aria-label="New Department Name"
                      className="flex-1 min-w-0 min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs bg-white"
                    />
                    <button type="submit" className="min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl sm:rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800 shrink-0">
                      {tx("Add", "添加", "新增")}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Employees Roster (Responsive Mobile Cards + Desktop Table) */}
          <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#FF6600]" />
                <h2 className="font-bold text-sm text-[#09090B]">
                  {tx(`Company Roster (${filteredMembers.length})`, `公司员工名单 (${filteredMembers.length})`, `公司員工名單 (${filteredMembers.length})`)}
                </h2>
              </div>
              <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                <div className="relative flex-1 sm:flex-initial sm:w-56 min-w-0">
                  <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={rosterSearch}
                    onChange={(e) => setRosterSearch(e.target.value)}
                    placeholder={tx("Search ID, name, dept...", "搜索编号、姓名或部门...", "搜尋編號、姓名或部門...")}
                    className="w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-3 py-1.5 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs bg-[#F8F9FC] focus:bg-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void handleRefreshStatus()}
                  className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl sm:rounded-lg border border-[#E5E7EB] text-xs font-semibold hover:bg-[#F3F4F6] shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
                  {tx("Refresh Status", "刷新设备状态", "重新整理狀態")}
                </button>
              </div>
            </div>

            {filteredMembers.length === 0 ? (
              <div className="p-6">
                <EmptyStateCard
                  icon={Users}
                  title={tx("No employees found", "未找到员工记录", "未找到員工紀錄")}
                  description={tx(
                    "Adjust your search filter or add a new employee ID to start pairing computers.",
                    "请清空搜索词，或点击“添加员工”分配编号并配对电脑。",
                    "請清空搜尋詞，或點擊「新增員工」分配編號並配對電腦。"
                  )}
                  actionLabel={rosterSearch ? tx("Clear Search", "清除搜索", "清除搜尋") : undefined}
                  onAction={rosterSearch ? () => setRosterSearch("") : undefined}
                />
              </div>
            ) : (
              <>
                {/* Mobile Employee Card Stack (< md) */}
                <div className="md:hidden divide-y divide-[#E5E7EB]">
                  {filteredMembers.map((m) => {
                    const peer = livePeers.find((lp) => lp.employeeId === m.id);
                    const isLive = onlineIds.has(m.id);
                    const isPaired = Boolean(m.deviceId) || isLive;
                    return (
                      <div key={m.id} className="p-4 space-y-3 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              href={`/employee?id=${encodeURIComponent(m.id)}`}
                              className="font-bold text-sm text-[#09090B] hover:text-[#FF6600] truncate block"
                            >
                              {m.displayName}
                            </Link>
                            <div className="flex items-center gap-1.5 mt-0.5 font-mono text-[11px] text-zinc-600 flex-wrap">
                              <span className="font-bold text-[#09090B]">{m.employeeCode || m.id}</span>
                              <span>· {m.teamId}</span>
                              {m.email && <span className="truncate">· {m.email}</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isLive ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-emerald-800 font-semibold">
                                <CheckCircle2 className="w-3 h-3" /> {tx("Live", "在线", "在線")}
                              </span>
                            ) : isPaired ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-100 text-zinc-700 font-semibold">
                                {tx("Paired", "已配对", "已配對")}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-semibold">
                                {tx("Pending", "待绑定", "待綁定")}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <select
                            aria-label={`Role for ${m.displayName}`}
                            disabled={!canManage || m.id === session?.currentUser.id}
                            value={m.role}
                            onChange={(e) => void handleRoleChange(m, e.target.value as Role)}
                            className="min-h-[44px] px-3 py-1.5 border border-[#E5E7EB] rounded-xl bg-white text-base font-medium"
                          >
                            <option value="owner">owner</option>
                            <option value="admin">admin</option>
                            <option value="team_manager">team_manager</option>
                            <option value="employee">employee</option>
                          </select>

                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openEditModal(m)}
                              className="min-h-[44px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white font-semibold"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              {tx("Edit", "编辑", "編輯")}
                            </button>
                          )}

                          {session && m.id !== session.currentUser.id && (
                            <button
                              type="button"
                              onClick={() => copyInstallMessage(m)}
                              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-[#E5E7EB] bg-[#FFF3EB] text-[#FF6600] font-bold"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              {copiedId === m.id ? tx("Copied!", "已复制！", "已複製！") : tx("Copy Setup", "复制配对", "複製配對")}
                            </button>
                          )}

                          {canManage && m.id !== session?.currentUser.id && (
                            <button
                              type="button"
                              onClick={() => void handleRemoveMember(m)}
                              aria-label={`Remove ${m.displayName}`}
                              className="w-11 h-11 grid place-items-center rounded-xl border border-rose-200 text-rose-600 shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        {peer?.agentVersion && (
                          <div className="text-[11px] font-mono text-zinc-600">
                            Agent v{peer.agentVersion}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Roster Table (md+) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8F9FC] uppercase text-zinc-600 border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-5 py-3">
                          <button type="button" onClick={() => toggleSort("code")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                            {tx("Employee ID", "员工编号", "員工編號")} <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-5 py-3">
                          <button type="button" onClick={() => toggleSort("name")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                            {tx("Name", "姓名", "姓名")} <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-5 py-3">{tx("Email (Optional)", "邮箱（选填）", "信箱（選填）")}</th>
                        <th className="px-5 py-3">
                          <button type="button" onClick={() => toggleSort("team")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                            {tx("Department", "部门", "部門")} <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-5 py-3">{tx("Role", "角色权限", "角色權限")}</th>
                        <th className="px-5 py-3">
                          <button type="button" onClick={() => toggleSort("status")} className="inline-flex items-center gap-1 hover:text-[#09090B]">
                            {tx("Device Status", "电脑状态", "電腦狀態")} <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                        <th className="px-5 py-3 text-right">{tx("Actions", "操作", "操作")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {filteredMembers.map((m) => {
                        const peer = livePeers.find((lp) => lp.employeeId === m.id);
                        const isLive = onlineIds.has(m.id);
                        const isPaired = Boolean(m.deviceId) || isLive;
                        return (
                          <tr key={m.id} className="hover:bg-[#F3F4F6]/60">
                            <td className="px-5 py-3 font-mono font-bold text-[#09090B]">
                              {m.employeeCode || m.id}
                            </td>
                            <td className="px-5 py-3 font-bold text-[#09090B]">
                              <Link
                                href={`/employee?id=${encodeURIComponent(m.id)}`}
                                className="hover:text-[#FF6600] hover:underline"
                              >
                                {m.displayName}
                              </Link>
                            </td>
                            <td className="px-5 py-3 font-mono text-zinc-600">{m.email || "--"}</td>
                            <td className="px-5 py-3 text-zinc-600">{m.teamId}</td>
                            <td className="px-5 py-3">
                              <select
                                aria-label={`Role for ${m.displayName}`}
                                disabled={!canManage || m.id === session?.currentUser.id}
                                value={m.role}
                                onChange={(e) => void handleRoleChange(m, e.target.value as Role)}
                                className="px-2 py-1 border border-[#E5E7EB] rounded bg-white text-xs"
                              >
                                <option value="owner">owner</option>
                                <option value="admin">admin</option>
                                <option value="team_manager">team_manager</option>
                                <option value="employee">employee</option>
                              </select>
                            </td>
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isLive ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-emerald-800 font-semibold">
                                    <CheckCircle2 className="w-3 h-3" /> {tx("Live", "在线", "在線")}
                                  </span>
                                ) : isPaired ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-100 text-zinc-700 font-semibold">
                                    {tx("Connected (Offline)", "已配对（离线）", "已配對（離線）")}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-semibold">
                                    {tx("Pending Install", "待安装绑定", "待安裝綁定")}
                                  </span>
                                )}
                                {peer?.agentVersion && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                                      compareSemver(peer.agentVersion, LATEST_AGENT_VERSION) >= 0
                                        ? "bg-[#DCFCE7] text-emerald-800"
                                        : "bg-[#FEF3C7] text-amber-800"
                                    }`}
                                  >
                                    v{peer.agentVersion}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-5 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                {canManage && (
                                  <button
                                    type="button"
                                    data-testid={`edit-member-${m.id}`}
                                    onClick={() => openEditModal(m)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] bg-white hover:border-[#09090B] font-semibold"
                                    title={tx("Edit employee details", "编辑员工资料", "編輯員工資料")}
                                  >
                                    <Pencil className="w-3 h-3" />
                                    {tx("Edit", "编辑", "編輯")}
                                  </button>
                                )}
                                {session && m.id !== session.currentUser.id && (
                                  <button
                                    type="button"
                                    onClick={() => copyInstallMessage(m)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] bg-white hover:border-[#FF6600] font-semibold"
                                  >
                                    <Copy className="w-3 h-3" />
                                    {copiedId === m.id ? tx("Copied!", "已复制！", "已複製！") : tx("Copy Setup Link", "复制配对指引", "複製配對指引")}
                                  </button>
                                )}
                                {canManage && m.id !== session?.currentUser.id && (
                                  <button
                                    type="button"
                                    aria-label={`Remove ${m.displayName}`}
                                    onClick={() => void handleRemoveMember(m)}
                                    className="p-2 rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50"
                                    title={tx("Remove employee", "移除员工", "移除員工")}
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
              </>
            )}
          </div>
        </div>
      </AnalyticsGate>

      {editingMember && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tx("Edit Employee Details", "编辑员工资料", "編輯員工資料")}
          className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditingMember(null)}
        >
          <form
            onSubmit={(e) => void handleSaveEdit(e)}
            onClick={(e) => e.stopPropagation()}
            data-testid="edit-employee-modal"
            className="w-full max-w-md max-h-modal-safe overflow-y-auto overscroll-contain bg-white rounded-t-2xl sm:rounded-2xl border border-[#E5E7EB] shadow-2xl p-5 sm:p-6 pb-safe-sheet sm:pb-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#09090B]">
                {tx("Edit Employee Details", "编辑员工资料", "編輯員工資料")}
              </h3>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                aria-label={tx("Close modal", "关闭弹窗", "關閉視窗")}
                className="w-11 h-11 -mr-2 grid place-items-center rounded-xl text-zinc-500 hover:text-[#09090B] hover:bg-zinc-100 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-zinc-700 mb-1">
                  {tx("Display Name", "员工姓名", "員工姓名")}
                </label>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  data-testid="edit-member-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl bg-white text-base sm:text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 mb-1">
                  {tx("Email (Optional)", "邮箱（可选）", "電子郵件（選填）")}
                </label>
                <input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  data-testid="edit-member-email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl bg-white text-base sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Employee ID", "员工编号", "員工編號")}
                  </label>
                  <input
                    type="text"
                    autoCapitalize="characters"
                    data-testid="edit-member-code"
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    placeholder="EMP-01"
                    className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl bg-white text-base sm:text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Department", "所属部门", "所屬部門")}
                  </label>
                  <select
                    value={editTeamId}
                    onChange={(e) => setEditTeamId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl bg-white text-base sm:text-sm"
                  >
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editingMember.id !== session?.currentUser.id && (
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Role", "权限角色", "權限角色")}
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as Role)}
                    className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl bg-white text-base sm:text-sm"
                  >
                    <option value="owner">owner</option>
                    <option value="admin">admin</option>
                    <option value="team_manager">team_manager</option>
                    <option value="employee">employee</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#E5E7EB] text-xs sm:text-sm font-semibold text-zinc-700 hover:bg-[#F3F4F6]"
              >
                {tx("Cancel", "取消", "取消")}
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                data-testid="save-member-edit-btn"
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FF6600] text-white text-xs sm:text-sm font-bold hover:bg-[#e55b00] disabled:opacity-60"
              >
                {savingEdit ? "..." : tx("Save Changes", "保存修改", "儲存變更")}
              </button>
            </div>
          </form>
        </div>
      )}

      {session && !simulatorActive && (
        <AddEmployeeModal
          open={addOpen}
          orgName={session.orgName}
          inviteCode={session.inviteCode}
          signalingUrl={session.signalingUrl}
          teams={teams}
          onClose={() => setAddOpen(false)}
          onAdded={refreshVault}
        />
      )}
    </AppShell>
  );
}
