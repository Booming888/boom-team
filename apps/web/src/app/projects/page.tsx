"use client";

import React, { useEffect, useState } from "react";
import { FolderKanban, Plus, Tag, Trash2 } from "lucide-react";
import { Project, TaskItem } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { SectionTabs } from "@/components/SectionTabs";
import { EmptyStateCard, TableSkeleton } from "@/components/StatePrimitives";
import { useToast } from "@/components/ToastProvider";
import { db } from "@/lib/db";
import { webrtcSync } from "@/lib/webrtcSync";
import { useI18n } from "@/lib/i18n";
import { useTelemetryData } from "@/lib/useTelemetryData";
import { useWorkspace } from "@/lib/workspaceContext";

export default function ProjectsPage() {
  const { tx } = useI18n();
  const { pushToast } = useToast();
  const { simulatorActive, demoSandbox, refreshVault, bumpDemoVersion } = useWorkspace();
  const { loading, projects, tasks } = useTelemetryData();

  const [name, setName] = useState("");
  const [hourlyRate, setHourlyRate] = useState("95");
  const [billable, setBillable] = useState(true);
  const [autoPattern, setAutoPattern] = useState("*.figma.com|Figma");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskProjId, setTaskProjId] = useState("");

  useEffect(() => {
    if (!taskProjId && projects[0]) setTaskProjId(projects[0].id);
  }, [projects, taskProjId]);

  async function addProject(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const rateNum = Number(hourlyRate);
    const p: Project = {
      id: `proj_${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim(),
      billable,
      hourlyRate: Number.isFinite(rateNum) && rateNum >= 0 ? rateNum : 0,
      autoMatchPattern: autoPattern.trim() || undefined,
      updatedAt: Math.floor(Date.now() / 1000),
    };
    if (simulatorActive && demoSandbox) {
      demoSandbox.projects.push(p);
      setName("");
      bumpDemoVersion();
      pushToast(tx(`Added project "${p.name}" (Demo Sandbox).`, `已添加项目「${p.name}」（演示模式）。`, `已新增專案「${p.name}」（展示模式）。`), "success");
      return;
    }
    await db.projects.put(p);
    setName("");
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
    pushToast(tx(`Added project "${p.name}".`, `已添加项目「${p.name}」。`, `已新增專案「${p.name}」。`), "success");
  }

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim() || !taskProjId) return;
    const t: TaskItem = {
      id: `task_${crypto.randomUUID().slice(0, 8)}`,
      projectId: taskProjId,
      title: taskTitle.trim(),
      status: "open",
    };
    if (simulatorActive && demoSandbox) {
      demoSandbox.tasks.push(t);
      setTaskTitle("");
      bumpDemoVersion();
      pushToast(tx(`Added task "${t.title}" (Demo Sandbox).`, `已添加任务「${t.title}」（演示模式）。`, `已新增任務「${t.title}」（展示模式）。`), "success");
      return;
    }
    await db.tasks.put(t);
    setTaskTitle("");
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
    pushToast(tx(`Added task "${t.title}".`, `已添加任务「${t.title}」。`, `已新增任務「${t.title}」。`), "success");
  }

  async function deleteProject(id: string) {
    if (simulatorActive && demoSandbox) {
      demoSandbox.projects = demoSandbox.projects.filter((p) => p.id !== id);
      demoSandbox.tasks = demoSandbox.tasks.filter((t) => t.projectId !== id);
      bumpDemoVersion();
      pushToast(tx("Deleted project (Demo Sandbox).", "已删除项目（演示模式）。", "已刪除專案（展示模式）。"), "info");
      return;
    }
    await db.projects.delete(id);
    await db.tasks.where("projectId").equals(id).delete();
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
    pushToast(tx("Deleted project and its tasks.", "已删除项目及关联子任务。", "已刪除專案及關聯子任務。"), "info");
  }

  return (
    <AppShell>
      <AnalyticsGate>
        <div className="space-y-5">
          <SectionTabs group="workspace" />
          <div>
            <h1 className="text-xl font-bold text-[#09090B]">
              {tx("Projects, Tasks & Auto-Tagging", "项目、任务与自动归类规则", "專案、任務與自動歸類規則")}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
              {tx(
                "Define billable rates and wildcard domain/app rules (e.g. *.figma.com|Figma) pushed live to desktop agents.",
                "配置项目计费费率及域名/软件通配规则（如 *.figma.com|Figma），自动关联员工工时。",
                "配置專案計費費率及網域/軟體萬用規則（如 *.figma.com|Figma），自動關聯員工工時。"
              )}
            </p>
          </div>

          {/* Beginner-Friendly 3-Step Guide */}
          <div className="bg-[#FFF3EB] border border-[#FFD5B8] rounded-xl p-5 space-y-2.5">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#FF6600]">
              {tx("How Projects & Tasks Work (3 Steps)", "项目与任务设置说明（3 步自动统计项目工时）", "專案與任務設定說明（3 步自動統計專案工時）")}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-zinc-700">
              <div className="bg-white/90 rounded-xl p-3.5 border border-[#FFD5B8]/60">
                <strong className="text-[#09090B] block mb-1">
                  {tx("1. Create a Project", "1. 创建项目名称", "1. 建立專案名稱")}
                </strong>
                {tx(
                  "Add the client or internal project (e.g. 'Q4 Sales Quotes') and optional hourly rate.",
                  "例如“外贸客户报价”或“官网改版”，可填写时薪以便核算项目成本。",
                  "例如「外貿客戶報價」或「官網改版」，可填寫時薪以便核算專案成本。"
                )}
              </div>
              <div className="bg-white/90 rounded-xl p-3.5 border border-[#FFD5B8]/60">
                <strong className="text-[#09090B] block mb-1">
                  {tx("2. Set Auto-Match Rule (Optional)", "2. 设置自动匹配规则（选填）", "2. 設定自動匹配規則（選填）")}
                </strong>
                {tx(
                  "Enter app or domain patterns like '*.figma.com|Figma' or 'EXCEL.EXE'. Matching work is tagged automatically.",
                  "填写软件或网站关键词（如 *.figma.com|Figma 或 EXCEL.EXE），员工打开即自动归入该项目。",
                  "填寫軟體或網站關鍵字（如 *.figma.com|Figma 或 EXCEL.EXE），員工開啟即自動歸入該專案。"
                )}
              </div>
              <div className="bg-white/90 rounded-xl p-3.5 border border-[#FFD5B8]/60">
                <strong className="text-[#09090B] block mb-1">
                  {tx("3. Add Tasks & View Reports", "3. 添加子任务并查看报表", "3. 新增子任務並檢視報表")}
                </strong>
                {tx(
                  "Add specific deliverables under each project. Employees can also switch tasks in their tray app.",
                  "在项目下拆分具体任务，员工也可在桌面托盘切换当前任务，工时会自动汇总到考勤表。",
                  "在專案下拆分具體任務，員工也可在桌面系統匣切換目前任務，工時會自動彙總至考勤表。"
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={(e) => void addProject(e)} className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6 space-y-3">
              <h2 className="font-bold text-sm text-[#09090B]">
                {tx("Create Project & Auto-Tag Rule", "新建项目与自动归类规则", "新增專案與自動歸類規則")}
              </h2>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tx("Project Name (e.g. Website Redesign)", "项目名称（例如：官网改版项目）", "專案名稱（例如：官網改版專案）")}
                className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-lg text-base sm:text-sm"
                required
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  aria-label="Hourly Rate"
                  value={hourlyRate}
                  onChange={(e) => setHourlyRate(e.target.value)}
                  placeholder={tx("Hourly Rate ($)", "时薪费率 ($)", "時薪費率 ($)")}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-sm font-mono tabular-nums"
                />
                <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg min-h-[44px] cursor-pointer">
                  <input type="checkbox" className="w-4 h-4 accent-[#FF6600]" checked={billable} onChange={(e) => setBillable(e.target.checked)} />
                  {tx("Billable Project", "可计费项目", "可計費專案")}
                </label>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-zinc-600 mb-1">
                  {tx("Wildcard Auto-Match Pattern", "通配自动匹配规则", "萬用自動匹配規則")}
                </label>
                <input
                  type="text"
                  value={autoPattern}
                  onChange={(e) => setAutoPattern(e.target.value)}
                  placeholder="*.figma.com|Figma"
                  className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-lg text-base sm:text-xs font-mono"
                />
              </div>
              <button type="submit" className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs sm:text-sm font-bold hover:bg-[#E55A00]">
                <Plus className="w-3.5 h-3.5" /> {tx("Add Project", "添加项目", "新增專案")}
              </button>
            </form>

            <form onSubmit={(e) => void addTask(e)} className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-6 space-y-3">
              <h2 className="font-bold text-sm text-[#09090B]">
                {tx("Add Task to Project", "为项目添加子任务", "為專案新增子任務")}
              </h2>
              <select
                value={taskProjId}
                onChange={(e) => setTaskProjId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-lg text-base sm:text-sm"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder={tx("Task title (e.g. API Integration)", "任务名称（例如：客户报价单核对）", "任務名稱（例如：客戶報價單核對）")}
                className="w-full min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-lg text-base sm:text-sm"
                required
              />
              <button
                type="submit"
                disabled={projects.length === 0}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-lg bg-[#09090B] text-white text-xs sm:text-sm font-semibold hover:bg-zinc-800 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" /> {tx("Add Task", "添加任务", "新增任務")}
              </button>
            </form>
          </div>

          {loading ? (
            <TableSkeleton rows={3} cols={5} />
          ) : projects.length === 0 ? (
            <EmptyStateCard
              icon={FolderKanban}
              title={tx("No projects created yet", "尚未创建项目", "尚未建立專案")}
              description={tx(
                "Create your first project above to organize team hours and configure automatic app/domain tagging.",
                "在上方创建您的第一个项目，即可自动归类并核算每个项目的投入工时。",
                "在上方建立您的第一個專案，即可自動歸類並核算每個專案的投入工時。"
              )}
            />
          ) : (
            <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F8F9FC] text-[11px] uppercase tracking-wider text-zinc-500 border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-5 py-3 font-semibold">{tx("Project", "项目名称", "專案名稱")}</th>
                      <th className="px-5 py-3 font-semibold">{tx("Auto-Match Rule", "自动匹配规则", "自動匹配規則")}</th>
                      <th className="px-5 py-3 font-semibold">{tx("Rate", "费率", "費率")}</th>
                      <th className="px-5 py-3 font-semibold">{tx("Tasks", "子任务", "子任務")}</th>
                      <th className="px-5 py-3 font-semibold"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB] text-xs">
                    {projects.map((p) => (
                      <tr key={p.id} className="hover:bg-[#F3F4F6]/60">
                        <td className="px-5 py-3.5 font-semibold text-[#09090B]">{p.name}</td>
                        <td className="px-5 py-3.5">
                          {p.autoMatchPattern ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FFF3EB] text-[#FF6600] font-mono">
                              <Tag className="w-3 h-3" /> {p.autoMatchPattern}
                            </span>
                          ) : (
                            "--"
                          )}
                        </td>
                        <td className="px-5 py-3.5 font-mono tabular-nums">
                          {p.billable ? `$${p.hourlyRate}/hr` : tx("Non-billable", "非计费", "非計費")}
                        </td>
                        <td className="px-5 py-3.5 text-zinc-600">
                          {tasks.filter((t) => t.projectId === p.id).map((t) => t.title).join(", ") || tx("No tasks", "暂无子任务", "暫無子任務")}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => void deleteProject(p.id)}
                            aria-label={`Delete ${p.name}`}
                            className="w-11 h-11 sm:w-8 sm:h-8 inline-grid place-items-center rounded-xl sm:rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </AnalyticsGate>
    </AppShell>
  );
}
