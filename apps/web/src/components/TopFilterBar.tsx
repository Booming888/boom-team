"use client";

import React from "react";
import { Radio, Cpu, Calendar, Users, Play, Square } from "lucide-react";
import { useWorkspace } from "@/lib/workspaceContext";

export function TopFilterBar() {
  const {
    session,
    scopedMembers,
    syncStatus,
    simulatorActive,
    selectedDate,
    selectedEmployeeId,
    setSelectedDate,
    setSelectedEmployeeId,
    toggleSimulator,
  } = useWorkspace();

  const statusBadge =
    syncStatus === "connected"
      ? { label: "Live P2P", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" }
      : syncStatus === "simulator"
        ? { label: "Virtual Peers Active", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" }
        : syncStatus === "connecting"
          ? { label: "Connecting Signaling", cls: "bg-amber-50 text-amber-700 border-amber-200" }
          : { label: "Cached Locally", cls: "bg-slate-100 text-slate-600 border-slate-200" };

  return (
    <header className="h-16 bg-white border-b border-[#E2E8F0] px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 py-1.5">
          <Calendar className="w-4 h-4 text-slate-400" />
          <input
            type="date"
            aria-label="Date Filter"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none tabular-nums"
          />
        </div>

        <div className="flex items-center gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 py-1.5">
          <Users className="w-4 h-4 text-slate-400" />
          <select
            aria-label="Employee Filter"
            value={selectedEmployeeId}
            onChange={(e) => setSelectedEmployeeId(e.target.value)}
            className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none"
          >
            <option value="ALL">All Visible Employees ({scopedMembers.length})</option>
            {scopedMembers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName} ({m.role})
              </option>
            ))}
          </select>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${statusBadge.cls}`}
        >
          <Radio className="w-3.5 h-3.5" />
          {statusBadge.label}
        </span>
      </div>

      <div className="flex items-center gap-3">
        {session && (
          <span className="hidden md:inline-block text-xs text-slate-500 font-medium">
            {session.orgName} · <span className="font-mono text-slate-700">{session.inviteCode}</span>
          </span>
        )}
        <button
          type="button"
          onClick={() => void toggleSimulator()}
          data-testid="toggle-peer-simulator"
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            simulatorActive
              ? "bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700"
              : "bg-white text-slate-700 border-[#E2E8F0] hover:bg-[#F1F5F9]"
          }`}
        >
          {simulatorActive ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          <Cpu className="w-3.5 h-3.5" />
          {simulatorActive ? "Stop Virtual Peers" : "Run Virtual Peer Simulator"}
        </button>
      </div>
    </header>
  );
}
