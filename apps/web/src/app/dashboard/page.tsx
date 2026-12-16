"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Users, Video, PauseCircle, TrendingUp, Globe, Laptop, UserPlus, Copy } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { AddEmployeeModal } from "@/components/AddEmployeeModal";
import { db, formatHms, StoredInterval, SyncWatermark } from "@/lib/db";
import { useWorkspace } from "@/lib/workspaceContext";

export default function DashboardPage() {
  const {
    session,
    scopedMembers,
    livePeers,
    selectedEmployeeId,
    simulatorActive,
    toggleSimulator,
    refreshVault,
    vaultVersion,
  } = useWorkspace();
  const [intervals, setIntervals] = useState<StoredInterval[]>([]);
  const [watermarks, setWatermarks] = useState<Map<string, SyncWatermark>>(new Map());
  const [projectNames, setProjectNames] = useState<Map<string, string>>(new Map());
  const [addEmpOpen, setAddEmpOpen] = useState(false);
  const [copiedEmpId, setCopiedEmpId] = useState("");

  useEffect(() => {
    void (async () => {
      const [ivs, wms, projs] = await Promise.all([
        db.intervals.toArray(),
        db.watermarks.toArray(),
        db.projects.toArray(),
      ]);
      setIntervals(ivs);
      setWatermarks(new Map(wms.map((w) => [w.employeeId, w])));
      setProjectNames(new Map(projs.map((p) => [p.id, p.name])));
    })();
  }, [vaultVersion]);

  const visibleMembers =
    selectedEmployeeId === "ALL"
      ? scopedMembers
      : scopedMembers.filter((m) => m.id === selectedEmployeeId);

  const peerMap = new Map(livePeers.map((p) => [p.employeeId, p]));

  const activeNow = visibleMembers.filter((m) => peerMap.get(m.id)?.state === "active").length;
  const inMeeting = visibleMembers.filter((m) => peerMap.get(m.id)?.state === "meeting").length;
  const idleNow = visibleMembers.filter((m) => peerMap.get(m.id)?.state === "idle").length;

  let prodSec = 0;
  let totalSec = 0;
  const visibleIds = new Set(visibleMembers.map((m) => m.id));
  for (const iv of intervals) {
    if (!visibleIds.has(iv.employeeId)) continue;
    totalSec += iv.durationSec;
    if (iv.state === "meeting" || iv.state === "manual_approved" || iv.productivityScore > 0) {
      prodSec += iv.durationSec;
    }
  }
  const teamProductivePct = totalSec > 0 ? Math.round((prodSec / totalSec) * 100) : 0;

  return (
    <AppShell>
      <AnalyticsGate>
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Real-Time Pulse</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Live WebRTC P2P presence &amp; local-first employee telemetry overview.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {session && session.currentUser.role !== "employee" && (
              <>
                <Link
                  href="/onboarding"
                  className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-slate-700 text-xs font-semibold hover:bg-[#F1F5F9]"
                >
                  Guided Rollout
                </Link>
                <button
                  type="button"
                  onClick={() => setAddEmpOpen(true)}
                  data-testid="open-add-employee-btn"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Add Employee
                </button>
              </>
            )}
            {!session && (
              <Link
                href="/login?mode=create"
                className="px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
              >
                Create Company Account
              </Link>
            )}
          </div>
        </div>

        {/* Top 4 KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>ACTIVE NOW</span>
              <Users className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-2 tabular-nums">{activeNow}</div>
            <div className="text-xs text-slate-500 mt-1">of {visibleMembers.length} tracked seats</div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>IN MEETING</span>
              <Video className="w-4 h-4 text-sky-500" />
            </div>
            <div className="text-2xl font-bold text-sky-600 mt-2 tabular-nums">{inMeeting}</div>
            <div className="text-xs text-slate-500 mt-1">Audio/Call override active</div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>IDLE</span>
              <PauseCircle className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl font-bold text-amber-600 mt-2 tabular-nums">{idleNow}</div>
            <div className="text-xs text-slate-500 mt-1">Exceeding idle threshold</div>
          </div>

          <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-zinc-500">
              <span>TEAM PRODUCTIVE %</span>
              <TrendingUp className="w-4 h-4 text-[#FF6600]" />
            </div>
            <div className="text-2xl font-bold text-[#FF6600] mt-2 tabular-nums">
              {teamProductivePct}%
            </div>
            <div className="text-xs text-slate-500 mt-1">Productive + Meeting share</div>
          </div>
        </div>

        {/* Live Employee Status Table */}
        <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between">
            <h2 className="font-semibold text-sm text-slate-900">Live Employee Workstations</h2>
            <span className="text-xs text-slate-500">
              {simulatorActive ? "Sample Demo Workspace Preview" : "Delta synced to browser storage"}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F1F5F9] text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Employee</th>
                  <th className="px-5 py-3 font-semibold">State</th>
                  <th className="px-5 py-3 font-semibold">Current App &amp; Domain</th>
                  <th className="px-5 py-3 font-semibold">Project</th>
                  <th className="px-5 py-3 font-semibold">Today Worked</th>
                  <th className="px-5 py-3 font-semibold">Sync Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {visibleMembers.map((m) => {
                  const p = peerMap.get(m.id);
                  const wm = watermarks.get(m.id);
                  const isPendingSetup = !p && !m.deviceId && !wm;
                  const state = p?.state ?? (isPendingSetup ? "pending_setup" : "offline");
                  const dotCls =
                    state === "active"
                      ? "bg-emerald-500"
                      : state === "meeting"
                        ? "bg-sky-500"
                        : state === "idle"
                          ? "bg-amber-500"
                          : state === "pending_setup"
                            ? "bg-indigo-400"
                            : "bg-slate-300";
                  const badgeCls =
                    state === "active"
                      ? "bg-emerald-50 text-emerald-700"
                      : state === "meeting"
                        ? "bg-sky-50 text-sky-700"
                        : state === "idle"
                          ? "bg-amber-50 text-amber-700"
                          : state === "pending_setup"
                            ? "bg-[#FFF3EB] text-[#FF6600]"
                            : "bg-zinc-100 text-zinc-600";
                  const empSec =
                    p?.todayActiveSec ??
                    intervals
                      .filter((iv) => iv.employeeId === m.id && iv.state !== "idle")
                      .reduce((acc, iv) => acc + iv.durationSec, 0);

                  const empCode = m.employeeCode || m.email || m.id;
                  const pairLink = session
                    ? `pulselite://pair?company=${encodeURIComponent(session.inviteCode)}&emp=${encodeURIComponent(empCode)}`
                    : "";

                  return (
                    <tr key={m.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-[#09090B] text-[#FF6600] font-bold text-xs grid place-items-center">
                            {m.displayName.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900">
                              {m.displayName}{" "}
                              {m.employeeCode && (
                                <span className="ml-1 px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 font-mono text-[10px]">
                                  {m.employeeCode}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              {m.teamId} · {m.role}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${badgeCls}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${dotCls}`} />
                          {state === "pending_setup" ? "Pending Setup" : state}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2 text-xs">
                          <Laptop className="w-3.5 h-3.5 text-slate-400" />
                          <span className="font-medium text-slate-800">{p?.currentApp || "--"}</span>
                          {p?.currentDomain && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F1F5F9] text-slate-600 font-mono text-[11px]">
                              <Globe className="w-3 h-3" />
                              {p.currentDomain}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {p?.projectId ? projectNames.get(p.projectId) || p.projectId : "--"}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {formatHms(empSec)}
                      </td>
                      <td className="px-5 py-3.5">
                        {isPendingSetup && pairLink ? (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(pairLink);
                              setCopiedEmpId(m.id);
                              setTimeout(() => setCopiedEmpId(""), 2000);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-[#FFF3EB] text-[#FF6600] hover:bg-orange-100"
                          >
                            <Copy className="w-3 h-3" />
                            {copiedEmpId === m.id ? "Copied Pair Link" : "Copy Pair Link"}
                          </button>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-600">
                            {wm?.syncSource === "webrtc"
                              ? "Live P2P"
                              : wm?.syncSource === "drive"
                                ? "Drive Synced"
                                : wm?.syncSource === "simulator"
                                  ? "Virtual Peer"
                                  : "Cached Locally"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visibleMembers.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-xs text-slate-500">
                      No employees added yet. Click &ldquo;Add Employee&rdquo; or open <Link href="/team" className="text-[#FF6600] font-semibold underline">Team &amp; Account</Link> to invite your team.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      </AnalyticsGate>

      {session && (
        <AddEmployeeModal
          open={addEmpOpen}
          orgName={session.orgName}
          inviteCode={session.inviteCode}
          signalingUrl={session.signalingUrl}
          teams={session.teams ?? [{ id: "default", name: "Core Team" }]}
          onClose={() => setAddEmpOpen(false)}
          onAdded={refreshVault}
        />
      )}
    </AppShell>
  );
}
