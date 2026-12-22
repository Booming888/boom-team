"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Copy, Link2, UserPlus, X } from "lucide-react";
import { OrgMember, Role } from "@pulselite/protocol";
import { db } from "@/lib/db";
import { useLatestAgentRelease } from "@/lib/agentRelease";
import { useI18n } from "@/lib/i18n";
import { pushCurrentVaultConfigToRemote } from "@/lib/orgApi";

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
  teams,
  onClose,
  onAdded,
}: Props) {
  const { tx } = useI18n();
  const agentRelease = useLatestAgentRelease();
  const [employeeCode, setEmployeeCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [teamId, setTeamId] = useState(teams[0]?.id || "default");
  const [role, setRole] = useState<Role>("employee");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [addedMember, setAddedMember] = useState<OrgMember | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || addedMember) return;
    void db.members.count().then((cnt) => {
      setEmployeeCode((prev) => prev || `EMP-${String(cnt + 1).padStart(3, "0")}`);
    });
  }, [open, addedMember]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const cleanCode = employeeCode.trim().toUpperCase().replace(/\s+/g, "-");
    const cleanName = displayName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || !cleanCode) {
      setError("Employee Name and Employee ID are required.");
      return;
    }

    setSaving(true);
    try {
      const existingMembers = await db.members.toArray();
      if (
        existingMembers.some(
          (m) => (m.employeeCode || "").trim().toUpperCase() === cleanCode
        )
      ) {
        setError(`Employee ID "${cleanCode}" already exists in your company roster.`);
        return;
      }
      if (cleanEmail && existingMembers.some((m) => m.email && m.email.toLowerCase() === cleanEmail)) {
        setError("An employee with this email already exists in the workspace.");
        return;
      }

      const member: OrgMember = {
        id: `usr_${crypto.randomUUID().slice(0, 12)}`,
        employeeCode: cleanCode,
        email: cleanEmail,
        displayName: cleanName,
        role,
        teamId: teamId || "default",
        joinedAt: Math.floor(Date.now() / 1000),
        isSuperAdmin: false,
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
    setEmployeeCode("");
    setDisplayName("");
    setEmail("");
    setError("");
    setAddedMember(null);
    setCopied(false);
    onClose();
  }

  const winUrl = agentRelease.windowsUrl;
  const empIdentifier = addedMember?.employeeCode || addedMember?.email || addedMember?.id || "";
  const deepLink = addedMember
    ? `boomteam://pair?company=${encodeURIComponent(inviteCode)}&emp=${encodeURIComponent(empIdentifier)}`
    : "";

  const setupMsg = addedMember
    ? [
        `Hi ${addedMember.displayName}, please connect your work computer to ${orgName} on BOOM TEAM:`,
        `1. Download & install: ${winUrl}`,
        `2. Open BOOM TEAM Agent from your system tray and enter:`,
        `   - Company Account ID: ${inviteCode}`,
        `   - Employee ID: ${empIdentifier}`,
        `Or click 1-Click Connect after installing: ${deepLink}`,
      ].join("\n")
    : "";

  function copyInstructions() {
    void navigator.clipboard.writeText(setupMsg);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tx("Add Employee to Company", "添加员工至公司", "新增員工至公司")}
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 anim-fade-in"
      onClick={resetAndClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-elevated text-label rounded-t-sheet sm:rounded-sheet border border-separator max-w-lg w-full max-h-modal-safe overflow-y-auto overscroll-contain p-5 sm:p-6 pb-safe-sheet sm:pb-6 space-y-4 shadow-elev-3 anim-sheet-up sm:anim-scale-in"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <UserPlus className="w-4 h-4 text-[#FF6600] shrink-0" />
            <h3 className="font-bold text-base text-[#09090B] truncate">
              {addedMember
                ? tx("Employee Added — Send Pairing Info", "员工已添加 — 发送配对信息", "員工已新增 — 發送配對資訊")
                : tx("Add Employee to Company", "添加员工至公司", "新增員工至公司")}
            </h3>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label={tx("Close modal", "关闭弹窗", "關閉視窗")}
            className="w-11 h-11 -mr-2 grid place-items-center rounded-xl text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!addedMember ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#09090B] mb-1">
                  {tx("Employee ID *", "员工编号 *", "員工編號 *")}
                </label>
                <input
                  type="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  enterKeyHint="next"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                  placeholder="EMP-001"
                  maxLength={32}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E4E4E7] rounded-xl text-base sm:text-sm font-mono uppercase focus:border-[#FF6600] focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#09090B] mb-1">
                  {tx("Employee Name *", "员工姓名 *", "員工姓名 *")}
                </label>
                <input
                  type="text"
                  autoComplete="name"
                  enterKeyHint="next"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={tx("e.g. Sarah Lin", "例如：林小雨", "例如：林小雨")}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E4E4E7] rounded-xl text-base sm:text-sm focus:border-[#FF6600] focus:outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 mb-1">
                {tx("Work Email", "工作邮箱", "工作信箱")}{" "}
                <span className="text-zinc-500 font-normal">
                  ({tx("Optional — not needed to pair", "选填 — 配对时无需邮箱", "選填 — 配對時無需信箱")})
                </span>
              </label>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                enterKeyHint="done"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="sarah@company.com"
                className="w-full min-h-[44px] px-3 py-2 border border-[#E4E4E7] rounded-xl text-base sm:text-sm focus:border-[#FF6600] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  {tx("Team / Department", "所属部门", "所屬部門")}
                </label>
                <select
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E4E4E7] rounded-xl text-base sm:text-sm bg-white"
                >
                  {(teams.length ? teams : [{ id: "default", name: "Core Team" }]).map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  {tx("Role", "权限角色", "權限角色")}
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as Role)}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E4E4E7] rounded-xl text-base sm:text-sm bg-white"
                >
                  <option value="employee">{tx("Employee", "普通员工", "一般員工")}</option>
                  <option value="team_manager">{tx("Team Manager", "部门主管", "部門主管")}</option>
                </select>
              </div>
            </div>

            {error && (
              <div role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                {error}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={resetAndClose}
                className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-[#E4E4E7] hover:bg-zinc-50"
              >
                {tx("Cancel", "取消", "取消")}
              </button>
              <button
                type="submit"
                disabled={saving}
                data-testid="submit-add-employee"
                className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-bold rounded-xl bg-[#FF6600] text-white hover:bg-[#E55A00] disabled:opacity-60"
              >
                {saving ? tx("Saving...", "保存中...", "儲存中...") : tx("Add Employee & Get Pairing ID", "添加员工并生成配对编号", "新增員工並產生配對編號")}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <div>
                <strong>{addedMember.displayName}</strong> (ID:{" "}
                <strong className="font-mono">{empIdentifier}</strong>) is ready. Once they enter{" "}
                <strong>{inviteCode}</strong> + <strong>{empIdentifier}</strong> in the desktop app,
                they appear Live automatically.
              </div>
            </div>

            <textarea
              readOnly
              rows={6}
              value={setupMsg}
              className="w-full p-3 border border-[#E4E4E7] rounded-xl bg-[#FAFAFA] font-mono text-base sm:text-[11px] text-zinc-700"
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={copyInstructions}
                  className="flex-1 sm:flex-initial min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  <Copy className="w-4 h-4" />
                  {copied ? tx("Copied!", "已复制！", "已複製！") : tx("Copy Setup Message", "复制安装消息", "複製安裝訊息")}
                </button>
                <a
                  href={deepLink}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E4E4E7] text-xs font-semibold hover:bg-zinc-50"
                >
                  <Link2 className="w-4 h-4" /> 1-Click Link
                </a>
              </div>
              <button
                type="button"
                onClick={resetAndClose}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800"
              >
                {tx("Done", "完成", "完成")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
