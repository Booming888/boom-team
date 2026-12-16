"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, Users, Radio, ArrowRight, UserCheck, Rocket } from "lucide-react";
import { useWorkspace } from "@/lib/workspaceContext";

export function TopFilterBar() {
  const router = useRouter();
  const {
    session,
    scopedMembers,
    syncStatus,
    simulatorActive,
    analyticsUnlocked,
    selectedDate,
    selectedEmployeeId,
    setSelectedDate,
    setSelectedEmployeeId,
    signOutWorkspace,
  } = useWorkspace();

  const statusBadge =
    syncStatus === "connected"
      ? { label: "Live Sync Active", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" }
      : syncStatus === "simulator"
        ? { label: "Sample Example Data", cls: "bg-[#FFF3EB] text-[#FF6600] border-[#FFD5B8]" }
        : syncStatus === "connecting"
          ? { label: "Connecting...", cls: "bg-amber-50 text-amber-700 border-amber-200" }
          : session && !analyticsUnlocked
            ? { label: "Setup In Progress", cls: "bg-[#FFF3EB] text-[#FF6600] border-[#FFD5B8]" }
            : { label: "Ready to Sync", cls: "bg-zinc-100 text-zinc-600 border-zinc-200" };

  async function exitDemoAndCreate() {
    await signOutWorkspace();
    router.push("/login?mode=create");
  }

  return (
    <header className="h-16 bg-white border-b border-[#E4E4E7] px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
      <div className="flex items-center gap-3 flex-wrap">
        {analyticsUnlocked ? (
          <>
            <div className="flex items-center gap-2 bg-[#FAFAFA] border border-[#E4E4E7] rounded-lg px-2.5 py-1.5">
              <Calendar className="w-4 h-4 text-zinc-400" />
              <input
                type="date"
                aria-label="Date Filter"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-xs font-medium text-zinc-800 focus:outline-none tabular-nums"
              />
            </div>

            <div className="flex items-center gap-2 bg-[#FAFAFA] border border-[#E4E4E7] rounded-lg px-2.5 py-1.5">
              <Users className="w-4 h-4 text-zinc-400" />
              <select
                aria-label="Employee Filter"
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                className="bg-transparent text-xs font-medium text-zinc-800 focus:outline-none"
              >
                <option value="ALL">All Employees ({scopedMembers.length})</option>
                {scopedMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.employeeCode ? `${m.employeeCode} · ` : ""}{m.displayName}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : session ? (
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFF3EB] border border-[#FFD5B8] text-xs font-bold text-[#FF6600] hover:bg-orange-100"
          >
            <Rocket className="w-3.5 h-3.5" />
            Complete Setup to Unlock Analytics
          </Link>
        ) : null}

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${statusBadge.cls}`}
        >
          <Radio className="w-3.5 h-3.5" />
          {statusBadge.label}
        </span>
      </div>

      <div className="flex items-center gap-3">
        {simulatorActive ? (
          <button
            type="button"
            onClick={() => void exitDemoAndCreate()}
            data-testid="exit-demo-create-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            Exit Demo &amp; Create Company <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : session ? (
          <Link
            href="/team"
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800"
          >
            <UserCheck className="w-3.5 h-3.5 text-[#FF6600]" />
            <span>{session.orgName}</span>
            <span className="font-mono text-[#FF6600] font-bold">ID: {session.inviteCode}</span>
          </Link>
        ) : (
          <Link
            href="/login?mode=create"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            Create Company Account <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>
    </header>
  );
}
