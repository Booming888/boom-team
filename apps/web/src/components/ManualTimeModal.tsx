"use client";

import React, { useState } from "react";
import { X } from "lucide-react";
import { ManualTimeRequest, Project } from "@pulselite/protocol";
import { db } from "@/lib/db";

interface Props {
  open: boolean;
  employeeId: string;
  projects: Project[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function ManualTimeModal({ open, employeeId, projects, onClose, onSaved }: Props) {
  const [startHm, setStartHm] = useState("12:30");
  const [endHm, setEndHm] = useState("13:00");
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return;
    setSaving(true);
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const base = Math.floor(today.getTime() / 1000);
      const [sh, sm] = startHm.split(":").map(Number);
      const [eh, em] = endHm.split(":").map(Number);
      const req: ManualTimeRequest = {
        id: `man_${crypto.randomUUID().slice(0, 8)}`,
        employeeId,
        startAt: base + (sh * 60 + sm) * 60,
        endAt: base + (eh * 60 + em) * 60,
        projectId: projectId || null,
        reason: reason.trim(),
        status: "pending",
        reviewedBy: null,
        updatedAt: Math.floor(Date.now() / 1000),
      };
      await db.manualRequests.put(req);
      await onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" onClick={onClose}>
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-xl border border-[#E2E8F0] max-w-md w-full p-5 space-y-4 shadow-xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-base text-slate-900">Add Offline / Manual Time</h3>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Start Time</label>
            <input type="time" value={startHm} onChange={(e) => setStartHm(e.target.value)} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm" required />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">End Time</label>
            <input type="time" value={endHm} onChange={(e) => setEndHm(e.target.value)} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm" required />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Project</label>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm">
            <option value="">No Project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Reason / Offline Activity</label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="e.g. On-site client workshop"
            className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
            required
          />
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#E2E8F0] hover:bg-[#F1F5F9]">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#4F46E5] text-white hover:bg-indigo-700">
            {saving ? "Submitting..." : "Submit Claim"}
          </button>
        </div>
      </form>
    </div>
  );
}
