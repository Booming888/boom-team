"use client";

import React, { useEffect, useState } from "react";
import { Download, Upload, Search, Cloud, Shield } from "lucide-react";
import { AppRule, DEFAULT_APP_CATALOG, OrgMember, ProductivityScore, Role } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { exportWorkspaceBackupZip, restoreWorkspaceBackupZip } from "@/lib/backupZip";
import { db } from "@/lib/db";
import {
  buildGoogleOAuthUrl,
  disconnectDriveByos,
  getDriveByosConfig,
  pullDriveBundlesIntoDexie,
  saveDriveByosConfig,
} from "@/lib/driveByos";
import { webrtcSync } from "@/lib/webrtcSync";
import { useWorkspace } from "@/lib/workspaceContext";

export default function SettingsPage() {
  const { session, members, refreshVault, vaultVersion } = useWorkspace();
  const [appRules, setAppRules] = useState<AppRule[]>([]);
  const [search, setSearch] = useState("");
  const [idleSec, setIdleSec] = useState(300);
  const [shotSec, setShotSec] = useState(600);
  const [blurEnabled, setBlurEnabled] = useState(true);
  const [retentionDays, setRetentionDays] = useState(90);
  const [mode, setMode] = useState<"visible" | "silent">("visible");
  const [driveClientId, setDriveClientId] = useState("");
  const [driveFolderId, setDriveFolderId] = useState("");
  const [driveToken, setDriveToken] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  useEffect(() => {
    void (async () => {
      const rules = await db.appRules.toArray();
      setAppRules(rules.length ? rules : DEFAULT_APP_CATALOG);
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
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
    setStatusMsg("Tracking policy updated and broadcast to connected agents.");
  }

  async function updateMemberRole(member: OrgMember, role: Role) {
    await db.members.put({ ...member, role });
    await refreshVault();
    setStatusMsg(`Updated ${member.displayName} role to ${role}.`);
  }

  async function updateRuleScore(rule: AppRule, score: ProductivityScore) {
    const next = { ...rule, productivityScore: score };
    await db.appRules.put(next);
    setAppRules((prev) => prev.map((r) => (r.pattern === rule.pattern ? next : r)));
    await webrtcSync.broadcastOrgConfig();
  }

  async function handleExportBackup() {
    const blob = await exportWorkspaceBackupZip();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `PulseLite_Workspace_Backup_${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg("Exported full IndexedDB workspace snapshot (.zip).");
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
      setStatusMsg(`Google Drive BYOS: pulled ${res.filesPulled} files (${res.intervalsImported} intervals).`);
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
        <div>
          <h1 className="text-xl font-bold text-slate-900">Governance, RBAC &amp; Zero-Cost Backup</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure tracking policies, 200+ app classification rules, .zip IndexedDB snapshots, and Google Drive BYOS.
          </p>
        </div>

        {statusMsg && (
          <div className="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl px-4 py-3 text-xs font-medium">
            {statusMsg}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Tracking Policies */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-sm text-slate-900">Tracking Policies</h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Agent Mode</label>
                <select value={mode} onChange={(e) => setMode(e.target.value as "visible" | "silent")} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg">
                  <option value="visible">Visible Mode (Tray UI)</option>
                  <option value="silent">Silent Mode</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Idle Threshold</label>
                <select value={idleSec} onChange={(e) => setIdleSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg">
                  <option value={60}>1 min</option>
                  <option value={300}>5 min</option>
                  <option value={600}>10 min</option>
                  <option value={900}>15 min</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Screenshot Interval</label>
                <select value={shotSec} onChange={(e) => setShotSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg">
                  <option value={0}>Off</option>
                  <option value={300}>Every 5m (Random)</option>
                  <option value={600}>Every 10m (Random)</option>
                  <option value={900}>Every 15m (Random)</option>
                  <option value={1800}>Every 30m (Random)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Edge Retention</label>
                <select value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg">
                  <option value={30}>30 Days</option>
                  <option value={60}>60 Days</option>
                  <option value={90}>90 Days</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input type="checkbox" checked={blurEnabled} onChange={(e) => setBlurEnabled(e.target.checked)} />
              Apply 6px Gaussian privacy blur locally before saving WebP captures
            </label>
            <button type="button" onClick={() => void savePolicy()} className="px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]">
              Save &amp; Push Policy to Agents
            </button>
          </div>

          {/* 1-Click Workspace Backup & BYOS Drive */}
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-sm text-slate-900">Browser Vault Backup &amp; Google Drive BYOS</h2>
            <p className="text-xs text-slate-500">
              Export your IndexedDB vault as a <code>.zip</code> snapshot or pull delta bundles directly from your own Google Drive folder.
            </p>
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => void handleExportBackup()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" /> Export Workspace Backup (.zip)
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-xs font-semibold hover:bg-[#F1F5F9] cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Restore Backup (.zip)
                <input type="file" accept=".zip" className="hidden" onChange={(e) => void handleRestoreBackup(e)} />
              </label>
            </div>

            <div className="pt-3 border-t border-[#E2E8F0] space-y-2.5 text-xs">
              <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                <Cloud className="w-4 h-4 text-[#4F46E5]" /> Optional Customer Google Drive BYOS
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={driveClientId}
                  onChange={(e) => setDriveClientId(e.target.value)}
                  placeholder="Google OAuth Client ID"
                  className="px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg font-mono"
                />
                <input
                  type="text"
                  value={driveFolderId}
                  onChange={(e) => setDriveFolderId(e.target.value)}
                  placeholder="Shared Drive Folder ID"
                  className="px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg font-mono"
                />
              </div>
              <input
                type="password"
                value={driveToken}
                onChange={(e) => setDriveToken(e.target.value)}
                placeholder="Client-side OAuth Access Token"
                className="w-full px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg font-mono"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (driveClientId) window.open(buildGoogleOAuthUrl(driveClientId, window.location.href), "_blank");
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] font-semibold hover:bg-[#F1F5F9]"
                >
                  Authorize Drive OAuth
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
                  className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-slate-500"
                >
                  Disconnect
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Members & RBAC */}
        <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#FF6600]" />
            <h2 className="font-semibold text-sm text-slate-900">Members &amp; RBAC ({members.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F1F5F9] uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-2.5">Member</th>
                  <th className="px-5 py-2.5">Email</th>
                  <th className="px-5 py-2.5">Team</th>
                  <th className="px-5 py-2.5">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="px-5 py-2.5 font-semibold text-slate-900">{m.displayName}</td>
                    <td className="px-5 py-2.5 text-slate-600">{m.email}</td>
                    <td className="px-5 py-2.5 font-mono">{m.teamId}</td>
                    <td className="px-5 py-2.5">
                      <select
                        value={m.role}
                        onChange={(e) => void updateMemberRole(m, e.target.value as Role)}
                        className="px-2 py-1 border border-[#E2E8F0] rounded"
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

        {/* 200-App Classification Matrix */}
        <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between flex-wrap gap-3">
            <h2 className="font-semibold text-sm text-slate-900">
              App &amp; Website Classification Matrix ({appRules.length} rules)
            </h2>
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search app or domain..."
                className="w-full pl-8 pr-3 py-1.5 border border-[#E2E8F0] rounded-lg text-xs"
              />
            </div>
          </div>
          <div className="max-h-[380px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F1F5F9] uppercase text-slate-500 sticky top-0">
                <tr>
                  <th className="px-5 py-2.5">Pattern</th>
                  <th className="px-5 py-2.5">Display Name</th>
                  <th className="px-5 py-2.5">Category</th>
                  <th className="px-5 py-2.5">Productivity Label</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredRules.slice(0, 60).map((r) => (
                  <tr key={r.pattern} className="hover:bg-[#F8FAFC]">
                    <td className="px-5 py-2 font-mono text-slate-700">{r.pattern}</td>
                    <td className="px-5 py-2 font-medium text-slate-900">{r.displayName}</td>
                    <td className="px-5 py-2 text-slate-500">{r.category}</td>
                    <td className="px-5 py-2">
                      <select
                        value={r.productivityScore}
                        onChange={(e) => void updateRuleScore(r, Number(e.target.value) as ProductivityScore)}
                        className={`px-2 py-1 border border-[#E2E8F0] rounded font-semibold ${
                          r.productivityScore > 0
                            ? "text-emerald-700 bg-emerald-50"
                            : r.productivityScore < 0
                              ? "text-rose-700 bg-rose-50"
                              : "text-slate-600 bg-slate-50"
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
      </div>
      </AnalyticsGate>
    </AppShell>
  );
}
