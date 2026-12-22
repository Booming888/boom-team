"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { ManualTimeRequest, Project } from "@pulselite/protocol";
import { db, validateManualTimeWindow } from "@/lib/db";
import { useI18n } from "@/lib/i18n";

interface Props {
  open: boolean;
  employeeId: string;
  projects: Project[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function ManualTimeModal({ open, employeeId, projects, onClose, onSaved }: Props) {
  const { tx } = useI18n();
  const [startHm, setStartHm] = useState("12:30");
  const [endHm, setEndHm] = useState("13:00");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!reason.trim()) {
      setError(tx("Please provide a reason for this offline time claim.", "请填写离线事由说明。", "請填寫離線事由說明。"));
      return;
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const base = Math.floor(today.getTime() / 1000);
    const [sh, sm] = startHm.split(":").map(Number);
    const [eh, em] = endHm.split(":").map(Number);
    const startAt = base + (sh * 60 + sm) * 60;
    const endAt = base + (eh * 60 + em) * 60;
    const check = validateManualTimeWindow(startAt, endAt);
    if (!check.ok) {
      setError(
        tx(
          check.error,
          "结束时间必须晚于开始时间至少 1 分钟，且单次不超过 16 小时。",
          "結束時間必須晚於開始時間至少 1 分鐘，且單次不超過 16 小時。"
        )
      );
      return;
    }

    setSaving(true);
    try {
      const req: ManualTimeRequest = {
        id: `man_${crypto.randomUUID().slice(0, 8)}`,
        employeeId,
        startAt,
        endAt,
        projectId: projectId || null,
        reason: reason.trim(),
        status: "pending",
        reviewedBy: null,
        updatedAt: Math.floor(Date.now() / 1000),
      };
      await db.manualRequests.put(req);
      setReason("");
      await onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tx("Add Offline / Manual Time", "补录离线 / 手动工时", "補錄離線 / 手動工時")}
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 anim-fade-in"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="bg-elevated text-label rounded-t-sheet sm:rounded-sheet border border-separator max-w-md w-full max-h-modal-safe overflow-y-auto overscroll-contain p-5 pb-safe-sheet sm:pb-5 space-y-4 shadow-elev-3 anim-sheet-up sm:anim-scale-in"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-base text-slate-900">
            {tx("Add Offline / Manual Time", "补录离线 / 手动工时", "補錄離線 / 手動工時")}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx("Close modal", "关闭弹窗", "關閉視窗")}
            className="w-11 h-11 -mr-2 grid place-items-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tx("Start Time", "开始时间", "開始時間")}
            </label>
            <input type="time" value={startHm} onChange={(e) => setStartHm(e.target.value)} className="w-full min-h-[44px] px-3 py-2 border border-[#E2E8F0] rounded-lg text-base sm:text-sm" required />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tx("End Time", "结束时间", "結束時間")}
            </label>
            <input type="time" value={endHm} onChange={(e) => setEndHm(e.target.value)} className="w-full min-h-[44px] px-3 py-2 border border-[#E2E8F0] rounded-lg text-base sm:text-sm" required />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tx("Project", "关联项目", "關聯專案")}
          </label>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full min-h-[44px] px-3 py-2 border border-[#E2E8F0] rounded-lg text-base sm:text-sm">
            <option value="">{tx("No Project", "无关联项目", "無關聯專案")}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tx("Reason / Offline Activity", "离线事由说明", "離線事由說明")}
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder={tx("e.g. On-site client workshop", "例如：外出拜访客户或线下会议", "例如：外出拜訪客戶或線下會議")}
            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-base sm:text-sm"
            required
          />
        </div>

        {error && (
          <div role="alert" className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg border border-[#E2E8F0] hover:bg-[#F1F5F9]">
            {tx("Cancel", "取消", "取消")}
          </button>
          <button type="submit" disabled={saving} className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-bold rounded-lg bg-[#FF6600] text-white hover:bg-[#E55A00]">
            {saving ? tx("Submitting...", "提交中...", "提交中...") : tx("Submit Claim", "提交申请", "提交申請")}
          </button>
        </div>
      </form>
    </div>
  );
}
