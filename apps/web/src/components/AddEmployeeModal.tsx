"use client";

import React, { useState } from "react";
import { CheckCircle2, Copy, Link2, UserPlus, X } from "lucide-react";
import { OrgMember, Role } from "@pulselite/protocol";
import { db } from "@/lib/db";
import { pushCurrentVaultConfigToRemote } from "@/lib/orgApi";

const RELEASES_BASE =
  process.env.NEXT_PUBLIC_AGENT_RELEASES_BASE_URL ||
  "https://github.com/Booming888/pulselite/releases/latest/download";

interface Props {
  open: boolean;
  orgName: string;
  inviteCode: string;
  signalingUrl: string;
  teams: Array<{ id: string; name: string }>;
  onClose: () => void;
  onAdded: () => Promise<void>;
}

export function AddEmployeeModal({
  open,
  orgName,
  inviteCode,
  signalingUrl,
  teams,
  onClose,
  onAdded,
}: Props) {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [teamId, setTeamId] = useState(teams[0]?.id || "default");
  const [role, setRole] = useState<Role>("employee");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [addedMember, setAddedMember] = useState<OrgMember | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = displayName.trim();
    if (!cleanName || !cleanEmail.includes("@")) {
      setError("Please enter a valid employee name and work email.");
      return;
    }

    setSaving(true);
    try {
      const existing = await db.members.where("email").equals(cleanEmail).first();
      if (existing) {
        setError("An employee with this email already exists in the workspace.");
        return;
      }

      const member: OrgMember = {
        id: `usr_${crypto.randomUUID().slice(0, 12)}`,
        email: cleanEmail,
        displayName: cleanName,
        role,
        teamId: teamId || "default",
        joinedAt: Math.floor(Date.now() / 1000),
      };
      await db.members.put(member);
      const syncRes = await pushCurrentVaultConfigToRemote();
      if (!syncRes.ok && syncRes.error) {
        setError(`Saved locally; remote sync warning: ${syncRes.error}`);
      }
      await onAdded();
      setAddedMember(member);
    } finally {
      setSaving(false);
    }
  }

  function resetAndClose() {
    setDisplayName("");
    setEmail("");
    setError("");
    setAddedMember(null);
    setCopied(false);
    onClose();
  }

  const sig = signalingUrl || process.env.NEXT_PUBLIC_SIGNALING_URL || "https://pulselite-signaling.bentleyhsh88.workers.dev";
  const winUrl = `${RELEASES_BASE}/PulseLite_1.0.0_x64-setup.exe`;
  const deepLink = addedMember
    ? `pulselite://pair?code=${encodeURIComponent(inviteCode)}&email=${encodeURIComponent(addedMember.email)}&signaling=${encodeURIComponent(sig)}`
    : "";

  const setupMsg = addedMember
    ? [
        `Hi ${addedMember.displayName}, welcome to ${orgName} on PulseLite!`,
        `1. Download & install: ${winUrl}`,
        `2. Open PulseLite from your system tray and pair using:`,
        `   - Signaling URL: ${sig}`,
        `   - 6-Digit Invite Code: ${inviteCode}`,
        `   - Work Email: ${addedMember.email}`,
        `Or click 1-click pair after installing: ${deepLink}`,
      ].join("\n")
    : "";

  function copyInstructions() {
    void navigator.clipboard.writeText(setupMsg);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
      onClick={resetAndClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-xl border border-[#E2E8F0] max-w-lg w-full p-6 space-y-4 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#4F46E5]" />
            <h3 className="font-bold text-base text-slate-900">
              {addedMember ? "Employee Added — Send Setup Instructions" : "Add New Employee to Workspace"}
            </h3>
          </div>
          <button type="button" onClick={resetAndClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        {!addedMember ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Employee Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Sarah Lin"
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Work Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="sarah@nfyo.com"
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Team / Department</label>
                <select
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                >
                  {(teams.length ? teams : [{ id: "default", name: "Core Team" }]).map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                  className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                >
                  <option value="employee">Employee</option>
                  <option value="team_manager">Team Manager</option>
                </select>
              </div>
            </div>

            {error && (
              <div className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#E2E8F0] hover:bg-[#F1F5F9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                data-testid="submit-add-employee"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#4F46E5] text-white hover:bg-indigo-700"
              >
                {saving ? "Adding..." : "Add Employee & Generate Setup Link"}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <div>
                <strong>{addedMember.displayName}</strong> ({addedMember.email}) is saved with status{" "}
                <strong>Pending Setup</strong>. Send them the instructions below—their card turns{" "}
                <strong>Live</strong> automatically as soon as they pair.
              </div>
            </div>

            <textarea
              readOnly
              rows={7}
              value={setupMsg}
              className="w-full p-3 border border-[#E2E8F0] rounded-lg bg-[#F8FAFC] font-mono text-[11px] text-slate-700"
            />

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={copyInstructions}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? "Copied!" : "Copy Setup Message"}
                </button>
                <a
                  href={deepLink}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] text-xs font-semibold hover:bg-[#F1F5F9]"
                >
                  <Link2 className="w-3.5 h-3.5" /> Deep Link
                </a>
              </div>
              <button
                type="button"
                onClick={resetAndClose}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
