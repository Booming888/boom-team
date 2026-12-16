"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Calendar, Users, Radio, ArrowRight, UserCheck, Rocket, BookOpen } from "lucide-react";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { DatePreset, useWorkspace } from "@/lib/workspaceContext";

export function TopFilterBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { tx } = useI18n();
  const onEmployeePage = pathname === "/employee";
  const {
    session,
    scopedMembers,
    syncStatus,
    simulatorActive,
    analyticsUnlocked,
    dateFrom,
    dateTo,
    datePreset,
    selectedEmployeeId,
    setDatePreset,
    setDateRange,
    setSelectedEmployeeId,
    signOutWorkspace,
  } = useWorkspace();

  const statusBadge =
    syncStatus === "connected"
      ? { label: tx("Live Sync", "实时已连接", "即時已連線"), cls: "bg-emerald-50 text-emerald-700 border-emerald-200" }
      : syncStatus === "simulator"
        ? { label: tx("Sample Data", "演示示例数据", "範例展示資料"), cls: "bg-[#FFF3EB] text-[#FF6600] border-[#FFD5B8]" }
        : syncStatus === "connecting"
          ? { label: tx("Connecting...", "连接中...", "連線中..."), cls: "bg-amber-50 text-amber-700 border-amber-200" }
          : session && !analyticsUnlocked
            ? { label: tx("Setup In Progress", "引导设置中", "設定進行中"), cls: "bg-[#FFF3EB] text-[#FF6600] border-[#FFD5B8]" }
            : { label: tx("Ready", "就绪", "就緒"), cls: "bg-zinc-100 text-zinc-600 border-zinc-200" };

  async function exitDemoAndCreate() {
    await signOutWorkspace();
    router.push("/login?mode=create");
  }

  const presets: Array<{ id: DatePreset; label: string }> = [
    { id: "today", label: tx("Today", "今天", "今天") },
    { id: "week", label: tx("7 Days", "近7天", "近7天") },
    { id: "month", label: tx("30 Days", "近30天", "近30天") },
  ];

  return (
    <header className="min-h-16 py-2 bg-white border-b border-[#E4E4E7] px-4 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 sticky top-0 z-20 flex-wrap">
      <div className="flex items-center gap-2 flex-wrap">
        {analyticsUnlocked ? (
          <>
            <div className="inline-flex items-center bg-[#FAFAFA] border border-[#E4E4E7] rounded-lg p-0.5 text-[11px] font-bold">
              {presets.map((pr) => (
                <button
                  key={pr.id}
                  type="button"
                  data-testid={`range-${pr.id}`}
                  onClick={() => setDatePreset(pr.id)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-md transition-colors ${
                    datePreset === pr.id
                      ? "bg-[#09090B] text-white"
                      : "text-zinc-600 hover:text-[#09090B]"
                  }`}
                >
                  {pr.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 bg-[#FAFAFA] border border-[#E4E4E7] rounded-lg px-2.5 py-1 min-h-[36px]">
              <Calendar className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="text-[10px] font-bold uppercase text-zinc-400 hidden sm:inline">
                {tx("From", "从", "從")}
              </span>
              <input
                type="date"
                aria-label="Start Date"
                value={dateFrom}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setDateRange(nextFrom, nextFrom > dateTo ? nextFrom : dateTo);
                }}
                className="bg-transparent text-xs font-semibold text-zinc-800 focus:outline-none tabular-nums cursor-pointer"
              />
              <span className="text-[10px] font-bold uppercase text-zinc-400">
                {tx("To", "至", "至")}
              </span>
              <input
                type="date"
                aria-label="End Date"
                value={dateTo}
                onChange={(e) => {
                  const nextTo = e.target.value;
                  setDateRange(nextTo < dateFrom ? nextTo : dateFrom, nextTo);
                }}
                className="bg-transparent text-xs font-semibold text-zinc-800 focus:outline-none tabular-nums cursor-pointer"
              />
            </div>

            {!onEmployeePage && (
              <div className="flex items-center gap-1.5 bg-[#FAFAFA] border border-[#E4E4E7] rounded-lg px-2.5 py-1.5 min-h-[36px]">
                <Users className="w-3.5 h-3.5 text-zinc-400" />
                <select
                  aria-label="Employee Filter"
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-zinc-800 focus:outline-none max-w-[140px] sm:max-w-none cursor-pointer"
                >
                  <option value="ALL">
                    {tx(`All Staff (${scopedMembers.length})`, `全部员工 (${scopedMembers.length})`, `全部員工 (${scopedMembers.length})`)}
                  </option>
                  {scopedMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.employeeCode ? `${m.employeeCode} · ` : ""}{m.displayName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        ) : session ? (
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFF3EB] border border-[#FFD5B8] text-xs font-bold text-[#FF6600] hover:bg-orange-100"
          >
            <Rocket className="w-3.5 h-3.5" />
            {tx("Finish Setup to Unlock Analytics", "完成设置解锁监控看板", "完成設定解鎖監控看板")}
          </Link>
        ) : null}

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${statusBadge.cls}`}
        >
          <Radio className="w-3 h-3" />
          {statusBadge.label}
        </span>
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
        <LanguageSwitcher />

        <Link
          href="/glossary"
          className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] text-xs font-semibold text-zinc-700 hover:border-[#FF6600]"
          title={tx("Glossary & Chart Guide", "名词与图表说明", "名詞與圖表說明")}
        >
          <BookOpen className="w-3.5 h-3.5 text-[#FF6600]" />
          <span className="hidden md:inline">{tx("Glossary", "说明", "說明")}</span>
        </Link>

        {simulatorActive ? (
          <button
            type="button"
            onClick={() => void exitDemoAndCreate()}
            data-testid="exit-demo-create-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            {tx("Exit Demo & Create Company", "退出演示并创建公司", "退出展示並建立公司")}{" "}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : session ? (
          <Link
            href="/team"
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#09090B] text-white text-xs font-semibold hover:bg-zinc-800"
          >
            <UserCheck className="w-3.5 h-3.5 text-[#FF6600]" />
            <span className="hidden sm:inline">{session.orgName}</span>
            <span className="font-mono text-[#FF6600] font-bold">ID: {session.inviteCode}</span>
          </Link>
        ) : (
          <Link
            href="/login?mode=create"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]"
          >
            {tx("Create Account", "创建公司账号", "建立公司帳號")} <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>
    </header>
  );
}
