"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Copy,
  LogOut,
  RefreshCw,
  Rocket,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { OrgMember, Role } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AddEmployeeModal } from "@/components/AddEmployeeModal";
import { db } from "@/lib/db";
import { pullRemoteOrgConfig, pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { useWorkspace } from "@/lib/workspaceContext";

export default function TeamAndAccountPage() {
  const router = useRouter();
  const { session, members, livePeers, signOutWorkspace, refreshVault } = useWorkspace();
  const [addOpen, setAddOpen] = useState(false);
  const [newTeamName, setNewTeamName] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const inviteCode = session?.inviteCode ?? "";
  const signalingUrl =
    session?.signalingUrl ||
    process.env.NEXT_PUBLIC_SIGNALING_URL ||
    "https://pulselite-signaling.bentleyhsh88.workers.dev";
  const onlineIds = new Set(livePeers.map((p) => p.employeeId));
  const teams = session?.teams ?? [{ id: "default", name: "Core Team" }];
  const canManage = !session || session.currentUser.role === "owner" || session.currentUser.role === "admin";

  async function handleRoleChange(member: OrgMember, role: Role) {
    await db.members.put({ ...member, role });
    await pushCurrentVaultConfigToRemote();
    await refreshVault();
    setStatusMsg(`Updated ${member.displayName}'s role to ${role}.`);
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
    setStatusMsg(`Added team "${newTeamName.trim()}".`);
  }

  async function handleRefreshStatus() {
    await pullRemoteOrgConfig();
    await refreshVault();
    setStatusMsg("Synced latest employee pairing status from server.");
  }

  function copyInstallMessage(m: OrgMember) {
    const winUrl = "https://github.com/Booming888/pulselite/releases/latest/download/PulseLite_1.0.0_x64-setup.exe";
    const deepLink = `pulselite://pair?code=${encodeURIComponent(inviteCode)}&email=${encodeURIComponent(m.email)}&signaling=${encodeURIComponent(signalingUrl)}`;
    const txt = [
      `Hi ${m.displayName}, please set up PulseLite for ${session?.orgName || "our company"}:`,
      `1. Download & install: ${winUrl}`,
      `2. Open the PulseLite tray app and enter:`,
      `   - 6-Digit Company Code: ${inviteCode}`,
      `   - Your Work Email: ${m.email}`,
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

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#09090B]">Team &amp; Account</h1>
            <p className="text-xs text-zinc-500 mt-0.5">
              Manage your company profile, 6-digit invite code, and all employee computers.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/onboarding"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-semibold hover:bg-zinc-50"
            >
              <Rocket className="w-3.5 h-3.5 text-[#FF6600]" /> Setup Guide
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
        {session ? (
          <div className="bg-white border border-[#E4E4E7] rounded-xl p-6">
            <div className="flex items-center justify-between flex-wrap gap-4 pb-4 border-b border-[#E4E4E7]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#09090B] text-[#FF6600] grid place-items-center font-black">
                  {session.orgName.slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <h2 className="font-bold text-base text-[#09090B]">{session.orgName}</h2>
                  <div className="text-xs text-zinc-500">
                    Signed in as <strong>{session.currentUser.displayName}</strong> ({session.currentUser.email}) ·{" "}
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
                <div className="text-[11px] font-bold uppercase text-zinc-500">6-Digit Company Code</div>
                <div className="flex items-center justify-between mt-1">
                  <span className="text-xl font-black font-mono text-[#FF6600] tracking-widest">
                    {session.inviteCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(session.inviteCode);
                      setStatusMsg("Copied 6-digit Company Code.");
                    }}
                    className="p-1.5 rounded bg-white border border-[#E4E4E7] hover:border-[#FF6600]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7]">
                <div className="text-[11px] font-bold uppercase text-zinc-500">Plan Tier</div>
                <div className="text-sm font-bold text-[#09090B] mt-1.5">Free MVP Plan ($0/month)</div>
                <div className="text-[11px] text-zinc-500">No seat limits during MVP</div>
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
        ) : (
          <div className="bg-white border border-[#E4E4E7] rounded-xl p-8 text-center space-y-3">
            <Shield className="w-8 h-8 text-[#FF6600] mx-auto" />
            <div className="font-bold text-base text-[#09090B]">No Active Company Account</div>
            <p className="text-xs text-zinc-500 max-w-md mx-auto">
              Create your free company account (e.g. NFYO) or sign in to manage employees and view live computers.
            </p>
            <div className="flex justify-center gap-2 pt-1">
              <Link href="/login?mode=create" className="px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold">
                Create Company Account
              </Link>
              <Link href="/login?mode=login" className="px-4 py-2 rounded-lg border border-[#E4E4E7] text-xs font-semibold">
                Sign In
              </Link>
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
                  <th className="px-5 py-3">Name</th>
                  <th className="px-5 py-3">Work Email</th>
                  <th className="px-5 py-3">Department</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Device Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7]">
                {members.map((m) => {
                  const isLive = onlineIds.has(m.id);
                  const isPaired = Boolean(m.deviceId) || isLive;
                  return (
                    <tr key={m.id} className="hover:bg-[#FAFAFA]">
                      <td className="px-5 py-3 font-bold text-[#09090B]">{m.displayName}</td>
                      <td className="px-5 py-3 font-mono text-zinc-600">{m.email}</td>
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
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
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
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {members.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-zinc-400">
                      No employees yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {session && (
          <AddEmployeeModal
            open={addOpen}
            orgName={session.orgName}
            inviteCode={session.inviteCode}
            signalingUrl={signalingUrl}
            teams={teams}
            onClose={() => setAddOpen(false)}
            onAdded={refreshVault}
          />
        )}
      </div>
    </AppShell>
  );
}
