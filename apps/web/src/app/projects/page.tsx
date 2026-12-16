"use client";

import React, { useEffect, useState } from "react";
import { Plus, Trash2, Tag } from "lucide-react";
import { Project, TaskItem } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { AnalyticsGate } from "@/components/AnalyticsGate";
import { db } from "@/lib/db";
import { webrtcSync } from "@/lib/webrtcSync";
import { useWorkspace } from "@/lib/workspaceContext";

export default function ProjectsPage() {
  const { refreshVault, vaultVersion } = useWorkspace();
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [name, setName] = useState("");
  const [hourlyRate, setHourlyRate] = useState("95");
  const [billable, setBillable] = useState(true);
  const [autoPattern, setAutoPattern] = useState("*.figma.com|Figma");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskProjId, setTaskProjId] = useState("");

  useEffect(() => {
    void (async () => {
      const [projs, ts] = await Promise.all([db.projects.toArray(), db.tasks.toArray()]);
      setProjects(projs);
      setTasks(ts);
      if (!taskProjId && projs[0]) setTaskProjId(projs[0].id);
    })();
  }, [vaultVersion, taskProjId]);

  async function addProject(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const p: Project = {
      id: `proj_${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim(),
      billable,
      hourlyRate: Number(hourlyRate || 0),
      autoMatchPattern: autoPattern.trim() || undefined,
      updatedAt: Math.floor(Date.now() / 1000),
    };
    await db.projects.put(p);
    setName("");
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
  }

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!taskTitle.trim() || !taskProjId) return;
    await db.tasks.put({
      id: `task_${crypto.randomUUID().slice(0, 8)}`,
      projectId: taskProjId,
      title: taskTitle.trim(),
      status: "open",
    });
    setTaskTitle("");
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
  }

  async function deleteProject(id: string) {
    await db.projects.delete(id);
    await db.tasks.where("projectId").equals(id).delete();
    await webrtcSync.broadcastOrgConfig();
    await refreshVault();
  }

  return (
    <AppShell>
      <AnalyticsGate>
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Projects, Tasks &amp; Auto-Tagging</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Define billable rates and wildcard domain/app rules (e.g. *.figma.com|Figma) pushed live to agents.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={(e) => void addProject(e)} className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
            <h2 className="font-semibold text-sm text-slate-900">Create Project &amp; Auto-Tag Rule</h2>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project Name (e.g. Website Redesign)"
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                value={hourlyRate}
                onChange={(e) => setHourlyRate(e.target.value)}
                placeholder="Hourly Rate ($)"
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
              />
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 px-3 py-2 border border-[#E2E8F0] rounded-lg">
                <input type="checkbox" checked={billable} onChange={(e) => setBillable(e.target.checked)} />
                Billable Project
              </label>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Wildcard Auto-Match Pattern
              </label>
              <input
                type="text"
                value={autoPattern}
                onChange={(e) => setAutoPattern(e.target.value)}
                placeholder="*.figma.com|Figma"
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-xs font-mono"
              />
            </div>
            <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FF6600] text-white text-xs font-bold hover:bg-[#E55A00]">
              <Plus className="w-3.5 h-3.5" /> Add Project
            </button>
          </form>

          <form onSubmit={(e) => void addTask(e)} className="bg-white border border-[#E2E8F0] rounded-xl p-5 space-y-3">
            <h2 className="font-semibold text-sm text-slate-900">Add Task to Project</h2>
            <select
              value={taskProjId}
              onChange={(e) => setTaskProjId(e.target.value)}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Task title (e.g. API Integration)"
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
              required
            />
            <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800">
              <Plus className="w-3.5 h-3.5" /> Add Task
            </button>
          </form>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F1F5F9] text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Project</th>
                <th className="px-5 py-3 font-semibold">Auto-Match Rule</th>
                <th className="px-5 py-3 font-semibold">Rate</th>
                <th className="px-5 py-3 font-semibold">Tasks</th>
                <th className="px-5 py-3 font-semibold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-xs">
              {projects.map((p) => (
                <tr key={p.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-5 py-3.5 font-semibold text-slate-900">{p.name}</td>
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
                    {p.billable ? `$${p.hourlyRate}/hr` : "Non-billable"}
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    {tasks.filter((t) => t.projectId === p.id).map((t) => t.title).join(", ") || "No tasks"}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => void deleteProject(p.id)}
                      className="text-slate-400 hover:text-rose-600"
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
      </AnalyticsGate>
    </AppShell>
  );
}
