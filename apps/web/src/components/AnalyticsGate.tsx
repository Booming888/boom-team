"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Lock, Play, Rocket } from "lucide-react";
import { useWorkspace } from "@/lib/workspaceContext";
import { pushCurrentVaultConfigToRemote } from "@/lib/orgApi";

interface Props {
  children: React.ReactNode;
  requireSetup?: boolean;
}

export function AnalyticsGate({ children, requireSetup = true }: Props) {
  const router = useRouter();
  const { session, members, analyticsUnlocked, enterDemoMode, completeWorkspaceSetup } =
    useWorkspace();

  if (requireSetup ? analyticsUnlocked : Boolean(session || analyticsUnlocked)) {
    return <>{children}</>;
  }

  const employeeCount = session
    ? members.filter((m) => m.id !== session.currentUser.id).length
    : 0;

  async function handleUnlockNow() {
    await completeWorkspaceSetup();
    await pushCurrentVaultConfigToRemote();
  }

  if (!session) {
    return (
      <div className="max-w-xl mx-auto mt-10 bg-white border border-[#E4E4E7] rounded-2xl p-8 text-center space-y-4 shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-[#FFF3EB] text-[#FF6600] grid place-items-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-black text-[#09090B]">
          Create a Company Account to Start Tracking
        </h1>
        <p className="text-xs text-zinc-600 leading-relaxed max-w-md mx-auto">
          Monitoring analytics, daily timelines, and employee computers unlock right after you set up
          your company account and Company ID. Or explore a live sample first.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
          <Link
            href="/login?mode=create"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            Create Company Account <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={() => void enterDemoMode().then(() => router.push("/dashboard"))}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#E4E4E7] bg-white text-xs font-semibold text-[#09090B] hover:border-[#FF6600]"
          >
            <Play className="w-3.5 h-3.5 text-[#FF6600]" /> View Sample Demo
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto mt-10 bg-white border border-[#E4E4E7] rounded-2xl p-8 space-y-5 shadow-sm">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#FFF3EB] text-[#FF6600] grid place-items-center shrink-0">
          <Rocket className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-lg font-black text-[#09090B]">
            Finish Company Setup to Unlock Monitoring
          </h1>
          <p className="text-xs text-zinc-500">
            Complete your employee setup so real data appears cleanly on your analytics screens.
          </p>
        </div>
      </div>

      <div className="space-y-2 text-xs">
        <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            1. Company Account &amp; ID ({session.inviteCode}) created
          </span>
          <span>Done</span>
        </div>
        <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-zinc-700 font-semibold">
          <span>2. Add Employees with Employee IDs ({employeeCount} added)</span>
          <Link href="/onboarding" className="text-[#FF6600] hover:underline">
            Configure &rarr;
          </Link>
        </div>
        <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAFAFA] border border-[#E4E4E7] text-zinc-700 font-semibold">
          <span>3. Install &amp; Pair Employee Computers</span>
          <Link href="/download" className="text-[#FF6600] hover:underline">
            Download &rarr;
          </Link>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-2 flex-wrap">
        <Link
          href="/onboarding"
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
        >
          Continue Guided Setup <ArrowRight className="w-3.5 h-3.5" />
        </Link>
        <button
          type="button"
          onClick={() => void handleUnlockNow()}
          data-testid="unlock-analytics-btn"
          className="px-4 py-2.5 rounded-xl border border-[#E4E4E7] text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
        >
          Launch Monitoring Dashboard Now
        </button>
      </div>
    </div>
  );
}
