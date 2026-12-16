"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  LogOut,
  Pencil,
  RefreshCw,
  Rocket,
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
import { db } from "@/lib/db";
import { pullRemoteOrgConfig, pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { useI18n } from "@/lib/i18n";
import { useWorkspace } from "@/lib/workspaceContext";

export default function TeamAndAccountPage() {
  const router = useRouter();
  const { tx } = useI18n();
  const { session, members, livePeers, signOutWorkspace, refreshVault } = useWorkspace();
  const [addOpen, setAddOpen] = useState(false);
  const [newTeamName, setNewTeamName] = useState("");
  const [licenseKeyInput, setLicenseKeyInput] = useState("");
  const [activatingKey, setActivatingKey] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [editingMember, setEditingMember] = useState<OrgMember | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editCode, setEditCode] = useState("");
  const [editTeamId, setEditTeamId] = useState("");
  const [editRole, setEditRole] = useState<Role>("employee");
  const [savingEdit, setSavingEdit] = useState(false);

  const companyId = session?.inviteCode ?? "";
  const onlineIds = new Set(livePeers.map((p) => p.employeeId));
  const teams = session?.teams ?? [{ id: "default", name: "Core Team" }];
  const canManage =
    !session || session.currentUser.role === "owner" || session.currentUser.role === "admin";

  async function handleRoleChange(member: OrgMember, role: Role) {
    await db.members.put({ ...member, role });
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
    setStatusMsg(`Updated ${member.displayName}'s role to ${role}.`);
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
      await db.members.put(updated);
      if (session && updated.id === session.currentUser.id) {
        await db.sessions.update("active", { currentUser: updated });
      }
      await pushCurrentVaultConfigToRemote();
      await refreshVault();
      setStatusMsg(
        tx(
          `Updated details for ${updated.displayName}.`,
          `已更新 ${updated.displayName} 的员工资料。`,
          `已更新 ${updated.displayName} 的員工資料。`
        )
      );
      setEditingMember(null);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleRemoveMember(member: OrgMember) {
    if (member.id === session?.currentUser.id) return;
    await db.members.delete(member.id);
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
    setStatusMsg(`Removed ${member.displayName} from workspace.`);
  }

  async function handleAddTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !newTeamName.trim()) return;
    const id = newTeamName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const nextTeams = [...teams.filter((t) => t.id !== id), { id, name: newTeamName.trim() }];
    await db.sessions.update("active", { teams: nextTeams });
    setNewTeamName("");
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
    setStatusMsg(`Added department "${newTeamName.trim()}".`);
  }

  async function handleRefreshStatus() {
    await pullRemoteOrgConfig();
    await refreshVault();
    setStatusMsg("Synced latest employee pairing status from server.");
  }

  function copyInstallMessage(m: OrgMember) {
    const winUrl =
      "https://github.com/Booming888/boom-team/releases/download/agent-v1.1.4/BOOM-TEAM_1.1.4_x64-setup.exe";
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
    setTimeout(() => setCopiedId(""), 2000);
  }

  async function handleSignOut() {
    await signOutWorkspace();
    router.push("/login?mode=login");
  }

  async function handleActivateLicense(e: React.FormEvent) {
    e.preventDefault();
    if (!session || !licenseKeyInput.trim()) return;
    setActivatingKey(true);
    setStatusMsg("");
    try {
      const base = (session.signalingUrl?.includes(".workers.dev") ? "https://pulselite-web.pages.dev" : session.signalingUrl || "https://pulselite-web.pages.dev").replace(/\/$/, "");
      const res = await fetch(`${base}/api/org/activate-license`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ keyId: licenseKeyInput.trim().toUpperCase() }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; license?: { keyId: string; plan: string } };
      if (!res.ok || !json.ok || !json.license) {
        setStatusMsg(json.error || "License activation failed.");
        return;
      }
      await db.sessions.update("active", { license: json.license as never });
      await refreshVault();
      setLicenseKeyInput("");
      setStatusMsg(`Activated ${json.license.plan.toUpperCase()} subscription (${json.license.keyId}).`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Network error");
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
              <h1 className="text-xl font-bold text-[#09090B]">Team &amp; Employees</h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                Manage your Company Account ID, assign Employee IDs (email optional), and send computer pairing links.
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <Link
                href="/onboarding"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-semibold hover:bg-zinc-50"
              >
                <Rocket className="w-3.5 h-3.5 text-[#FF6600]" /> Setup Checklist
              </Link>
              {canManage && session && (
                <button
                  type="button"
                  onClick={() => setAddOpen(true)}
                  data-testid="team-add-employee-btn"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Add Employee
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
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6">
              <div className="flex items-center justify-between flex-wrap gap-4 pb-4 border-b border-[#E4E4E7]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#09090B] text-[#FF6600] grid place-items-center font-black">
                    {session.orgName.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <h2 className="font-bold text-base text-[#09090B]">{session.orgName}</h2>
                    <div className="text-xs text-zinc-500">
                      Signed in as <strong>{session.currentUser.displayName}</strong> ({session.currentUser.email || session.currentUser.employeeCode}) ·{" "}
                      <span className="uppercase font-semibold text-[#FF6600]">{session.currentUser.role}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E4E4E7] text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
                <div className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7]">
                  <div className="text-[11px] font-bold uppercase text-zinc-500">Company Account ID</div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-xl font-black font-mono text-[#FF6600] tracking-wider">
                      {session.inviteCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(session.inviteCode);
                        setStatusMsg("Copied Company Account ID.");
                      }}
                      className="p-1.5 rounded bg-white border border-[#E4E4E7] hover:border-[#FF6600]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-[11px] font-bold uppercase text-zinc-500 inline-flex items-center gap-1">
                      {tx("Subscription & License Key (金鑰ID)", "订阅状态与授权密钥 (金鑰ID)", "訂閱狀態與授權金鑰 (金鑰ID)")}
                      <HelpTip entryId="license_key" />
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold uppercase">
                      {session.license?.keyId ? `${session.license.plan} Active` : tx("Free Access", "当前全功能免费", "目前全功能免費")}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {session.license?.keyId
                      ? `Key: ${session.license.keyId} · Max ${session.license.maxSeats} seats`
                      : tx(
                          "All features are currently Free. When paid plans open via Gumroad, enter your 金鑰ID below:",
                          "现阶段全功能免费开放。后续购买 Gumroad 订阅后可在此输入金鑰ID 激活：",
                          "現階段全功能免費開放。日後購買 Gumroad 訂閱後可在此輸入金鑰ID 啟用："
                        )}
                  </div>
                  <form onSubmit={(e) => void handleActivateLicense(e)} className="flex gap-1.5">
                    <input
                      type="text"
                      value={licenseKeyInput}
                      onChange={(e) => setLicenseKeyInput(e.target.value.toUpperCase())}
                      placeholder="BOOM-XXXX-XXXX-XXXX"
                      className="flex-1 px-2.5 py-1.5 border border-[#E4E4E7] rounded-lg text-xs font-mono bg-white uppercase"
                    />
                    <button
                      type="submit"
                      disabled={activatingKey}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800"
                    >
                      <KeyRound className="w-3 h-3 text-[#FF6600]" />
                      {activatingKey ? "..." : tx("Activate", "激活", "啟用")}
                    </button>
                  </form>
                </div>

                <form onSubmit={(e) => void handleAddTeam(e)} className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7]">
                  <div className="text-[11px] font-bold uppercase text-zinc-500 mb-1.5">Create Department / Team</div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      placeholder="e.g. Sales"
                      className="flex-1 px-2.5 py-1.5 border border-[#E4E4E7] rounded-lg text-xs bg-white"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#09090B] text-white text-xs font-semibold">
                      Add
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Employees Table */}
          <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#FF6600]" />
                <h2 className="font-bold text-sm text-[#09090B]">
                  Company Roster ({members.length} members)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshStatus()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] text-xs font-semibold hover:bg-zinc-50"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh Status
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFAFA] uppercase text-zinc-500 border-b border-[#E4E4E7]">
                  <tr>
                    <th className="px-5 py-3">Employee ID</th>
                    <th className="px-5 py-3">Name</th>
                    <th className="px-5 py-3">Email (Optional)</th>
                    <th className="px-5 py-3">Department</th>
                    <th className="px-5 py-3">Role</th>
                    <th className="px-5 py-3">Device Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {members.map((m) => {
                    const peer = livePeers.find((lp) => lp.employeeId === m.id);
                    const isLive = onlineIds.has(m.id);
                    const isPaired = Boolean(m.deviceId) || isLive;
                    return (
                      <tr key={m.id} className="hover:bg-[#FAFAFA]">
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
                        <td className="px-5 py-3 font-mono text-zinc-500">{m.email || "--"}</td>
                        <td className="px-5 py-3 text-zinc-600">{m.teamId}</td>
                        <td className="px-5 py-3">
                          <select
                            disabled={!canManage || m.id === session?.currentUser.id}
                            value={m.role}
                            onChange={(e) => void handleRoleChange(m, e.target.value as Role)}
                            className="px-2 py-1 border border-[#E4E4E7] rounded bg-white text-xs"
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
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3 h-3" /> Live
                              </span>
                            ) : isPaired ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-100 text-zinc-700 font-semibold">
                                Connected (Offline)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] font-semibold">
                                Pending Install
                              </span>
                            )}
                            {peer?.agentVersion && (
                              <span
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                                  peer.agentVersion >= "1.0.9"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-amber-50 text-amber-700"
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
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] bg-white hover:border-[#09090B] font-semibold"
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
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] bg-white hover:border-[#FF6600] font-semibold"
                              >
                                <Copy className="w-3 h-3" />
                                {copiedId === m.id ? "Copied!" : "Copy Setup Link"}
                              </button>
                            )}
                            {canManage && m.id !== session?.currentUser.id && (
                              <button
                                type="button"
                                onClick={() => void handleRemoveMember(m)}
                                className="p-1 text-zinc-400 hover:text-rose-600"
                                title="Remove employee"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {members.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-zinc-400">
                        No members yet. Click &ldquo;Add Employee&rdquo; to assign Employee IDs and pair computers.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </AnalyticsGate>

      {editingMember && (
        <div className="fixed inset-0 z-50 bg-black/50 grid place-items-center p-4">
          <form
            onSubmit={(e) => void handleSaveEdit(e)}
            data-testid="edit-employee-modal"
            className="w-full max-w-md bg-white rounded-2xl border border-[#E4E4E7] shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#09090B]">
                {tx("Edit Employee Details", "编辑员工资料", "編輯員工資料")}
              </h3>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="p-1 text-zinc-400 hover:text-[#09090B]"
              >
                <X className="w-4 h-4" />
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
                  data-testid="edit-member-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg bg-white text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-zinc-700 mb-1">
                  {tx("Email (Optional)", "邮箱（可选）", "電子郵件（選填）")}
                </label>
                <input
                  type="email"
                  data-testid="edit-member-email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg bg-white text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Employee ID", "员工编号", "員工編號")}
                  </label>
                  <input
                    type="text"
                    data-testid="edit-member-code"
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    placeholder="EMP-01"
                    className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg bg-white text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    {tx("Department", "所属部门", "所屬部門")}
                  </label>
                  <select
                    value={editTeamId}
                    onChange={(e) => setEditTeamId(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg bg-white text-sm"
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
                    className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg bg-white text-sm"
                  >
                    <option value="owner">owner</option>
                    <option value="admin">admin</option>
                    <option value="team_manager">team_manager</option>
                    <option value="employee">employee</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="px-4 py-2 rounded-lg border border-[#E4E4E7] text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
              >
                {tx("Cancel", "取消", "取消")}
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                data-testid="save-member-edit-btn"
                className="px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#e55b00] disabled:opacity-60"
              >
                {savingEdit ? "..." : tx("Save Changes", "保存修改", "儲存變更")}
              </button>
            </div>
          </form>
        </div>
      )}

      {session && (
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
