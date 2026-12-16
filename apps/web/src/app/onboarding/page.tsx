"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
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
import { OrgMember, Role } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { db } from "@/lib/db";
import { pullRemoteOrgConfig, pushCurrentVaultConfigToRemote } from "@/lib/orgApi";
import { useWorkspace } from "@/lib/workspaceContext";

const RELEASES_BASE =
  process.env.NEXT_PUBLIC_AGENT_RELEASES_BASE_URL ||
  "https://github.com/Booming888/pulselite/releases/latest/download";

export default function OnboardingPage() {
  const router = useRouter();
  const { session, members, livePeers, refreshVault, vaultVersion } = useWorkspace();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [workStart, setWorkStart] = useState("09:00");
  const [workEnd, setWorkEnd] = useState("18:00");
  const [idleSec, setIdleSec] = useState(300);
  const [shotSec, setShotSec] = useState(600);
  const [blurEnabled, setBlurEnabled] = useState(true);

  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newTeam, setNewTeam] = useState("default");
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

  const inviteCode = session?.inviteCode || "482910";
  const orgName = session?.orgName || "Your Company";
  const signalingUrl =
    session?.signalingUrl ||
    process.env.NEXT_PUBLIC_SIGNALING_URL ||
    "https://pulselite-signaling.bentleyhsh88.workers.dev";
  const employeesOnly = members.filter((m) => m.id !== session?.currentUser.id);
  const onlineIds = new Set(livePeers.map((p) => p.employeeId));

  async function savePolicyStep() {
    if (!session) return;
    setSaving(true);
    setStatusMsg("");
    try {
      await db.sessions.update("active", {
        policy: {
          ...session.policy,
          workStart,
          workEnd,
          idleThresholdSec: idleSec,
          screenshotIntervalSec: shotSec,
          blurEnabled,
        },
      });
      await pushCurrentVaultConfigToRemote();
      await refreshVault();
      setStep(3);
    } finally {
      setSaving(false);
    }
  }

  async function addSingleEmployee(e: React.FormEvent) {
    e.preventDefault();
    const em = newEmail.trim().toLowerCase();
    const nm = newName.trim();
    if (!nm || !em.includes("@")) return;
    const member: OrgMember = {
      id: `usr_${crypto.randomUUID().slice(0, 12)}`,
      email: em,
      displayName: nm,
      role: "employee",
      teamId: newTeam || "default",
      joinedAt: Math.floor(Date.now() / 1000),
    };
    await db.members.put(member);
    setNewName("");
    setNewEmail("");
    await refreshVault();
  }

  async function importBulkEmployees() {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return;
    const toAdd: OrgMember[] = [];
    for (const line of lines) {
      const parts = line.split(/[,\t;]+/).map((s) => s.trim());
      if (parts.length < 2) continue;
      const [nm, em, team] = parts;
      if (!em.includes("@")) continue;
      toAdd.push({
        id: `usr_${crypto.randomUUID().slice(0, 12)}`,
        email: em.toLowerCase(),
        displayName: nm,
        role: "employee",
        teamId: team || "default",
        joinedAt: Math.floor(Date.now() / 1000),
      });
    }
    if (toAdd.length) {
      await db.members.bulkPut(toAdd);
      setBulkText("");
      await refreshVault();
      setStatusMsg(`Added ${toAdd.length} employees to roster.`);
    }
  }

  function fillNineEmployeeTemplate() {
    const slug = orgName.toLowerCase().replace(/[^a-z0-9]/g, "") || "nfyo";
    const sample = Array.from({ length: 9 }, (_, i) => {
      const num = i + 1;
      const dept = num <= 4 ? "Sales" : num <= 7 ? "Operations" : "Support";
      return `Employee ${num}, emp${num}@${slug}.com, ${dept}`;
    }).join("\n");
    setBulkText(sample);
  }

  async function removeMember(id: string) {
    await db.members.delete(id);
    await refreshVault();
  }

  async function saveRosterAndContinue() {
    setSaving(true);
    try {
      const res = await pushCurrentVaultConfigToRemote();
      setStatusMsg(res.ok ? "Roster & policy synced to Cloudflare Edge." : `Saved locally (${res.error || ""})`);
      await refreshVault();
      setStep(4);
    } finally {
      setSaving(false);
    }
  }

  async function refreshConnectionStatus() {
    await pullRemoteOrgConfig();
    await refreshVault();
    setStatusMsg("Refreshed paired device status from Signaling Edge.");
  }

  function copyEmployeeInvite(m: OrgMember) {
    const winUrl = `${RELEASES_BASE}/PulseLite_1.0.0_x64-setup.exe`;
    const macUrl = `${RELEASES_BASE}/PulseLite_1.0.0_universal.dmg`;
    const deepLink = `pulselite://pair?code=${encodeURIComponent(inviteCode)}&email=${encodeURIComponent(m.email)}&signaling=${encodeURIComponent(signalingUrl)}`;
    const txt = [
      `Hi ${m.displayName} — please install PulseLite for ${orgName}:`,
      `• Windows installer: ${winUrl}`,
      `• macOS installer: ${macUrl}`,
      `• After installing, click 1-Click Pair: ${deepLink}`,
      `  Or enter manually in the PulseLite tray app:`,
      `  - Signaling URL: ${signalingUrl}`,
      `  - 6-Digit Invite Code: ${inviteCode}`,
      `  - Your Work Email: ${m.email}`,
    ].join("\n");
    void navigator.clipboard.writeText(txt);
    setCopiedId(m.id);
    setTimeout(() => setCopiedId(""), 2000);
  }

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] text-[11px] font-bold">
              GUIDED COMPANY ONBOARDING
            </span>
            <h1 className="text-2xl font-bold text-slate-900 mt-1">
              Set Up {orgName} in 4 Guided Steps
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure your work rules, register your team (e.g. 9 employees), and roll out desktop tracking.
            </p>
          </div>
          {!session && (
            <Link
              href="/login?mode=create"
              className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
            >
              Create Workspace First &rarr;
            </Link>
          )}
        </div>

        {/* 4-Step Progress Stepper */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { num: 1, label: "1. Workspace & Code" },
            { num: 2, label: "2. Tracking Policy" },
            { num: 3, label: "3. Employee Roster" },
            { num: 4, label: "4. Deploy & Verify" },
          ].map((s) => (
            <button
              key={s.num}
              type="button"
              onClick={() => setStep(s.num as 1 | 2 | 3 | 4)}
              className={`px-3 py-2.5 rounded-xl border text-xs font-semibold text-left transition-colors ${
                step === s.num
                  ? "bg-[#4F46E5] text-white border-[#4F46E5]"
                  : step > s.num
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-white text-slate-600 border-[#E2E8F0]"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {statusMsg && (
          <div className="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl px-4 py-2.5 text-xs font-medium">
            {statusMsg}
          </div>
        )}

        {/* STEP 1 */}
        {step === 1 && (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between flex-wrap gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Step 1: Confirm Company Profile &amp; Invite Code</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Share this 6-digit code only with employees at <strong>{orgName}</strong> to link their PCs.
                </p>
              </div>
              <ShieldCheck className="w-6 h-6 text-[#4F46E5]" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">Company</div>
                <div className="text-base font-bold text-slate-900 mt-1">{orgName}</div>
              </div>
              <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-slate-500 uppercase">Manager Account</div>
                <div className="text-sm font-semibold text-slate-900 mt-1 truncate">
                  {session?.currentUser.email || "Not signed in"}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200">
                <div className="text-[11px] font-semibold text-[#4F46E5] uppercase">6-Digit Invite Code</div>
                <div className="flex items-center justify-between mt-1">
                  <span className="text-xl font-extrabold font-mono text-[#4F46E5] tracking-widest">
                    {inviteCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(inviteCode);
                      setStatusMsg("Copied 6-digit invite code.");
                    }}
                    className="p-1.5 rounded bg-white text-[#4F46E5] border border-indigo-200 hover:bg-indigo-100"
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
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
              >
                Continue to Tracking Policy <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2 */}
        {step === 2 && (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Step 2: Configure Company Tracking Rules</h2>
              <p className="text-xs text-slate-500 mt-1">
                These rules automatically apply to all employee computers when they pair.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Work Shift Start</label>
                <input type="time" value={workStart} onChange={(e) => setWorkStart(e.target.value)} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Work Shift End</label>
                <input type="time" value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Idle Detection Threshold</label>
                <select value={idleSec} onChange={(e) => setIdleSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg">
                  <option value={180}>3 minutes</option>
                  <option value={300}>5 minutes (Recommended)</option>
                  <option value={600}>10 minutes</option>
                  <option value={900}>15 minutes</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Screenshot Capture Interval</label>
                <select value={shotSec} onChange={(e) => setShotSec(Number(e.target.value))} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg">
                  <option value={300}>Every 5 min (Randomized)</option>
                  <option value={600}>Every 10 min (Recommended)</option>
                  <option value={900}>Every 15 min (Randomized)</option>
                  <option value={0}>Off (Activity Only)</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input type="checkbox" checked={blurEnabled} onChange={(e) => setBlurEnabled(e.target.checked)} />
              Apply 6px Gaussian privacy blur locally before saving WebP screenshots
            </label>

            <div className="flex justify-between">
              <button type="button" onClick={() => setStep(1)} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold">
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void savePolicyStep()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
              >
                {saving ? "Saving..." : "Save Policy & Add Employees"} <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3 */}
        {step === 3 && (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Step 3: Pre-Register Your Employees</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Add your employees (e.g., all 9 members of {orgName}) individually or paste a list below.
                </p>
              </div>
              <button
                type="button"
                onClick={fillNineEmployeeTemplate}
                data-testid="fill-9-employees-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 text-[#4F46E5] border border-indigo-200 text-xs font-semibold hover:bg-indigo-100"
              >
                <Users className="w-3.5 h-3.5" /> Fill 9-Employee Template
              </button>
            </div>

            <form onSubmit={(e) => void addSingleEmployee(e)} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Employee Name"
                className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs"
              />
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="employee@company.com"
                className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs"
              />
              <input
                type="text"
                value={newTeam}
                onChange={(e) => setNewTeam(e.target.value)}
                placeholder="Team (e.g. Sales)"
                className="px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs"
              />
              <button type="submit" className="px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800">
                + Add Row
              </button>
            </form>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Or Bulk Import (Format: <code>Name, email@company.com, Department</code> per line)
              </label>
              <textarea
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={"Sarah Lin, sarah@nfyo.com, Sales\nKen Wu, ken@nfyo.com, Operations"}
                className="w-full p-3 border border-[#E2E8F0] rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => void importBulkEmployees()}
                data-testid="bulk-import-btn"
                className="px-3.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold hover:bg-[#F1F5F9]"
              >
                Import Lines to Roster
              </button>
            </div>

            <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F1F5F9] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Name</th>
                    <th className="px-4 py-2.5">Email</th>
                    <th className="px-4 py-2.5">Team</th>
                    <th className="px-4 py-2.5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {employeesOnly.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-2 font-semibold text-slate-900">{m.displayName}</td>
                      <td className="px-4 py-2 font-mono text-slate-600">{m.email}</td>
                      <td className="px-4 py-2 text-slate-600">{m.teamId}</td>
                      <td className="px-4 py-2 text-right">
                        <button type="button" onClick={() => void removeMember(m.id)} className="text-slate-400 hover:text-rose-600">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {employeesOnly.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                        No employees added yet. Click &ldquo;Fill 9-Employee Template&rdquo; or add rows above.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-between">
              <button type="button" onClick={() => setStep(2)} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold">
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveRosterAndContinue()}
                data-testid="save-roster-next-btn"
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
              >
                {saving ? "Syncing..." : `Save Roster (${employeesOnly.length}) & Deploy`} <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 4 */}
        {step === 4 && (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">Step 4: Deploy to Employee Computers</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Send each employee their installer link + personalized setup message. Watch statuses flip to Paired/Live.
                </p>
              </div>
              <div className="flex gap-2">
                <a
                  href={`${RELEASES_BASE}/PulseLite_1.0.0_x64-setup.exe`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
                >
                  <Download className="w-3.5 h-3.5" /> Windows .EXE
                </a>
                <a
                  href={`${RELEASES_BASE}/PulseLite_1.0.0_universal.dmg`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold hover:bg-[#F1F5F9]"
                >
                  <Download className="w-3.5 h-3.5" /> macOS .DMG
                </a>
                <button
                  type="button"
                  onClick={() => void refreshConnectionStatus()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold hover:bg-[#F1F5F9]"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Refresh Status
                </button>
              </div>
            </div>

            <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F1F5F9] uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Employee</th>
                    <th className="px-4 py-2.5">Email</th>
                    <th className="px-4 py-2.5">Setup Status</th>
                    <th className="px-4 py-2.5 text-right">Rollout Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {employeesOnly.map((m) => {
                    const isLive = onlineIds.has(m.id);
                    const isPaired = Boolean(m.deviceId) || isLive;
                    return (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{m.displayName}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{m.email}</td>
                        <td className="px-4 py-2.5">
                          {isLive ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3 h-3" /> Live Tracking
                            </span>
                          ) : isPaired ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-[#4F46E5] font-semibold">
                              Paired (Offline)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-semibold">
                              Pending Setup
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => copyEmployeeInvite(m)}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] font-semibold"
                          >
                            <Copy className="w-3 h-3" />
                            {copiedId === m.id ? "Copied!" : "Copy Install Message"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex justify-between items-center pt-2">
              <button type="button" onClick={() => setStep(3)} className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold">
                <ArrowLeft className="w-3.5 h-3.5" /> Edit Roster
              </button>
              <button
                type="button"
                onClick={() => router.push("/dashboard")}
                data-testid="finish-onboarding-btn"
                className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
              >
                Open Live Manager Dashboard <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
