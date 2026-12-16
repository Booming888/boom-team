import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { Pause, Play, Plus, ExternalLink, HardDrive, Link2 } from "lucide-react";

interface AgentSnapshot {
  paired: boolean;
  orgName: string;
  employeeName: string;
  state: "active" | "paused" | "offline" | "meeting" | "idle";
  todayActiveSec: number;
  currentApp: string | null;
  currentDomain: string | null;
  selectedProjectId: string | null;
  selectedTaskId: string | null;
  projects: Array<{ id: string; name: string }>;
  tasks: Array<{ id: string; projectId: string; title: string }>;
  lastSyncAt: number;
  vaultBytes: number;
  dashboardUrl: string;
}

function fmtHms(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return [h, m, r].map((v) => String(v).padStart(2, "0")).join(":");
}

function TrayApp() {
  const [snap, setSnap] = useState<AgentSnapshot | null>(null);
  const [pairCode, setPairCode] = useState("");
  const [pairEmail, setPairEmail] = useState("");
  const signalingUrl = "https://pulselite-signaling.bentleyhsh88.workers.dev";
  const [manualOpen, setManualOpen] = useState(false);
  const [manualStart, setManualStart] = useState("12:30");
  const [manualEnd, setManualEnd] = useState("13:00");
  const [manualReason, setManualReason] = useState("");
  const [err, setErr] = useState("");

  async function refresh() {
    try {
      const data = await invoke<AgentSnapshot>("get_agent_snapshot");
      setSnap(data);
    } catch (e) {
      setErr(String(e));
    }
  }

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 1000);
    return () => clearInterval(t);
  }, []);

  async function handlePair(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await invoke("pair_with_code", {
        signalingUrl,
        inviteCode: pairCode.trim().toUpperCase(),
        email: pairEmail.trim(),
      });
      await refresh();
    } catch (ex) {
      setErr(String(ex));
    }
  }

  async function handleTogglePause() {
    await invoke("toggle_pause");
    await refresh();
  }

  async function handleProjectChange(projectId: string) {
    await invoke("select_project_task", { projectId: projectId || null, taskId: null });
    await refresh();
  }

  async function handleTaskChange(taskId: string) {
    await invoke("select_project_task", {
      projectId: snap?.selectedProjectId ?? null,
      taskId: taskId || null,
    });
    await refresh();
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!manualReason.trim()) return;
    await invoke("submit_manual_time", {
      startHm: manualStart,
      endHm: manualEnd,
      projectId: snap?.selectedProjectId ?? null,
      reason: manualReason.trim(),
    });
    setManualReason("");
    setManualOpen(false);
    await refresh();
  }

  if (!snap) {
    return (
      <div style={{ width: 320, height: 420, padding: 16, boxSizing: "border-box" }}>
        <div style={{ fontSize: 13, color: "#64748B" }}>Loading PulseLite Agent...</div>
      </div>
    );
  }

  const pillColor =
    snap.state === "paused"
      ? { bg: "#FEF3C7", fg: "#B45309", text: "Paused / On Break" }
      : snap.state === "offline"
        ? { bg: "#F1F5F9", fg: "#475569", text: "Offline" }
        : { bg: "#DCFCE7", fg: "#15803D", text: "Tracking Active" };

  const vaultMb = (snap.vaultBytes / (1024 * 1024)).toFixed(1);
  const availTasks = snap.tasks.filter((t) => !snap.selectedProjectId || t.projectId === snap.selectedProjectId);

  return (
    <div
      style={{
        width: 320,
        height: 420,
        background: "#FFFFFF",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 16,
        boxSizing: "border-box",
        border: "1px solid #E2E8F0",
      }}
    >
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14, color: "#0F172A" }}>{snap.orgName}</div>
          <div style={{ fontSize: 11, color: "#64748B" }}>{snap.employeeName}</div>
        </div>
        <span
          style={{
            background: pillColor.bg,
            color: pillColor.fg,
            padding: "4px 8px",
            borderRadius: 999,
            fontSize: 11,
            fontWeight: 700,
          }}
        >
          ● {pillColor.text}
        </span>
      </div>

      {!snap.paired ? (
        <form onSubmit={(e) => void handlePair(e)} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#09090B" }}>Connect to Your Company</div>
          <div style={{ fontSize: 11, color: "#52525B" }}>Enter the Company Account ID and your Employee ID assigned by your manager.</div>
          <input
            value={pairCode}
            onChange={(e) => setPairCode(e.target.value.toUpperCase())}
            placeholder="Company Account ID (e.g. 880100)"
            maxLength={24}
            style={{ padding: 8, fontSize: 12, borderRadius: 6, border: "1px solid #E4E4E7", fontFamily: "monospace", textTransform: "uppercase" }}
            required
          />
          <input
            value={pairEmail}
            onChange={(e) => setPairEmail(e.target.value)}
            placeholder="Employee ID (e.g. EMP-001)"
            maxLength={64}
            style={{ padding: 8, fontSize: 12, borderRadius: 6, border: "1px solid #E4E4E7", fontFamily: "monospace" }}
            required
          />
          {err && <div style={{ fontSize: 11, color: "#DC2626" }}>{err}</div>}
          <button
            type="submit"
            style={{
              background: "#FF6600",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 7,
              padding: "10px 12px",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <Link2 size={14} /> Connect Computer
          </button>
        </form>
      ) : manualOpen ? (
        <form onSubmit={(e) => void handleManualSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 700 }}>Submit Offline Time</div>
          <div style={{ display: "flex", gap: 6 }}>
            <input type="time" value={manualStart} onChange={(e) => setManualStart(e.target.value)} style={{ flex: 1, padding: 6, borderRadius: 6, border: "1px solid #E2E8F0" }} />
            <input type="time" value={manualEnd} onChange={(e) => setManualEnd(e.target.value)} style={{ flex: 1, padding: 6, borderRadius: 6, border: "1px solid #E2E8F0" }} />
          </div>
          <textarea
            value={manualReason}
            onChange={(e) => setManualReason(e.target.value)}
            rows={3}
            placeholder="Reason..."
            style={{ padding: 6, fontSize: 12, borderRadius: 6, border: "1px solid #E2E8F0" }}
            required
          />
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" onClick={() => setManualOpen(false)} style={{ flex: 1, padding: 7, borderRadius: 6, border: "1px solid #E2E8F0", background: "#FFF" }}>Cancel</button>
            <button type="submit" style={{ flex: 1, padding: 7, borderRadius: 6, border: "none", background: "#FF6600", color: "#FFF", fontWeight: 600 }}>Submit</button>
          </div>
        </form>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {/* Tabular Readout */}
          <div style={{ background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 10, padding: "12px 14px", textAlign: "center" }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: "#64748B", textTransform: "uppercase" }}>Today Tracked</div>
            <div style={{ fontSize: 30, fontWeight: 700, fontFamily: "JetBrains Mono, monospace", fontVariantNumeric: "tabular-nums", color: "#0F172A", marginTop: 2 }}>
              {fmtHms(snap.todayActiveSec)}
            </div>
            <div style={{ fontSize: 11, color: "#64748B", marginTop: 2 }}>
              {snap.currentApp || "Idle"} {snap.currentDomain ? `· ${snap.currentDomain}` : ""}
            </div>
          </div>

          {/* Project & Task Dropdowns */}
          <select
            value={snap.selectedProjectId || ""}
            onChange={(e) => void handleProjectChange(e.target.value)}
            style={{ padding: 7, fontSize: 12, borderRadius: 7, border: "1px solid #E2E8F0" }}
          >
            <option value="">Auto-Match Project</option>
            {snap.projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select
            value={snap.selectedTaskId || ""}
            onChange={(e) => void handleTaskChange(e.target.value)}
            style={{ padding: 7, fontSize: 12, borderRadius: 7, border: "1px solid #E2E8F0" }}
          >
            <option value="">No Specific Task</option>
            {availTasks.map((t) => (
              <option key={t.id} value={t.id}>{t.title}</option>
            ))}
          </select>

          {/* Quick Actions */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button
              type="button"
              onClick={() => void handleTogglePause()}
              style={{
                padding: "8px 10px",
                borderRadius: 7,
                border: "1px solid #E2E8F0",
                background: snap.state === "paused" ? "#FF6600" : "#FFFFFF",
                color: snap.state === "paused" ? "#FFFFFF" : "#0F172A",
                fontSize: 12,
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 5,
                cursor: "pointer",
              }}
            >
              {snap.state === "paused" ? <Play size={13} /> : <Pause size={13} />}
              {snap.state === "paused" ? "Resume" : "Take Break"}
            </button>

            <button
              type="button"
              onClick={() => setManualOpen(true)}
              style={{
                padding: "8px 10px",
                borderRadius: 7,
                border: "1px solid #E2E8F0",
                background: "#FFFFFF",
                color: "#0F172A",
                fontSize: 12,
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 5,
                cursor: "pointer",
              }}
            >
              <Plus size={13} /> Offline Time
            </button>
          </div>

          <button
            type="button"
            onClick={() => void invoke("open_web_dashboard")}
            style={{
              padding: "8px 10px",
              borderRadius: 7,
              border: "none",
              background: "#0F172A",
              color: "#FFFFFF",
              fontSize: 12,
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              cursor: "pointer",
            }}
          >
            <ExternalLink size={13} /> Open Web Dashboard
          </button>
        </div>
      )}

      {/* Vault & Sync Footer */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, color: "#64748B", borderTop: "1px solid #E2E8F0", paddingTop: 10 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <HardDrive size={12} /> Local Vault: {vaultMb} MB
        </span>
        <span>
          {snap.lastSyncAt ? `Synced ${new Date(snap.lastSyncAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "P2P Ready"}
        </span>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<TrayApp />);
