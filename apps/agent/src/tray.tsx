import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Pause, Play, Plus, ExternalLink, HardDrive, Link2, Lock } from "lucide-react";

type TrayLang = "en" | "zh-CN" | "zh-TW";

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
  locked: boolean;
}

function fmtHms(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return [h, m, r].map((v) => String(v).padStart(2, "0")).join(":");
}

function TrayApp() {
  const [lang, setLang] = useState<TrayLang>(() => {
    try {
      const s = localStorage.getItem("boomteam_tray_lang");
      if (s === "en" || s === "zh-CN" || s === "zh-TW") return s;
    } catch {
      // Ignore storage restrictions
    }
    return "en";
  });
  const [snap, setSnap] = useState<AgentSnapshot | null>(null);
  const [pairCode, setPairCode] = useState("");
  const [pairEmpId, setPairEmpId] = useState("");
  const [installLockPass, setInstallLockPass] = useState("");
  const [pairing, setPairing] = useState(false);
  const [pairSuccessMsg, setPairSuccessMsg] = useState("");
  const signalingUrl = "https://pulselite-web.pages.dev";
  const [manualOpen, setManualOpen] = useState(false);
  const [manualStart, setManualStart] = useState("12:30");
  const [manualEnd, setManualEnd] = useState("13:00");
  const [manualReason, setManualReason] = useState("");
  const [unlockAction, setUnlockAction] = useState<"pause" | "quit" | null>(null);
  const [unlockInput, setUnlockInput] = useState("");
  const [unlockErr, setUnlockErr] = useState("");
  const [err, setErr] = useState("");

  function tx(en: string, cn: string, tw: string): string {
    if (lang === "zh-CN") return cn;
    if (lang === "zh-TW") return tw;
    return en;
  }

  function switchLang(next: TrayLang) {
    setLang(next);
    try {
      localStorage.setItem("boomteam_tray_lang", next);
    } catch {
      // Ignore
    }
  }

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
    const unlistenPromise = listen("boomteam://unlock-quit", () => {
      setUnlockAction("quit");
      setUnlockInput("");
      setUnlockErr("");
    });
    return () => {
      clearInterval(t);
      void unlistenPromise.then((fn) => fn());
    };
  }, []);

  async function handlePair(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setPairing(true);
    const companyCode = pairCode.trim().toUpperCase();
    const empIdentifier = pairEmpId.trim();

    let devId = "";
    try {
      devId = localStorage.getItem("boomteam_device_id") || crypto.randomUUID();
      localStorage.setItem("boomteam_device_id", devId);
    } catch {
      devId = `dev_${Date.now()}`;
    }

    const endpoints = [
      "https://pulselite-web.pages.dev",
      "https://pulselite-signaling.bentleyhsh88.workers.dev",
    ];

    try {
      for (const base of endpoints) {
        try {
          const res = await fetch(`${base}/api/org/pair-device`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              companyId: companyCode,
              inviteCode: companyCode,
              employeeCode: empIdentifier,
              email: empIdentifier,
              deviceId: devId,
            }),
          });
          const body = (await res.json()) as {
            ok?: boolean;
            error?: string;
            token?: string;
            member?: unknown;
            config?: unknown;
          };
          if (!res.ok || !body.ok || !body.token) {
            setErr(body.error || `Pairing rejected (HTTP ${res.status})`);
            return;
          }
          await invoke("complete_pairing", {
            signalingUrl: base,
            token: body.token,
            member: body.member,
            config: body.config,
          });
          if (installLockPass.trim()) {
            await invoke("set_local_lock_password", { password: installLockPass.trim() });
          }
          setPairSuccessMsg(
            tx(
              "Connected! Moving to silent background tracking...",
              "连接成功！即将转为后台静默自动追踪...",
              "連線成功！即將轉為背景靜默自動追蹤..."
            )
          );
          await refresh();
          setTimeout(() => {
            void invoke("hide_setup_window");
          }, 1200);
          return;
        } catch {
          // Try next endpoint or fall back to Rust proxy client
        }
      }

      await invoke("pair_with_code", {
        signalingUrl,
        inviteCode: companyCode,
        email: empIdentifier,
      });
      if (installLockPass.trim()) {
        await invoke("set_local_lock_password", { password: installLockPass.trim() });
      }
      setPairSuccessMsg(
        tx(
          "Connected! Moving to silent background tracking...",
          "连接成功！即将转为后台静默自动追踪...",
          "連線成功！即將轉為背景靜默自動追蹤..."
        )
      );
      await refresh();
      setTimeout(() => {
        void invoke("hide_setup_window");
      }, 1200);
    } catch (ex) {
      setErr(String(ex));
    } finally {
      setPairing(false);
    }
  }

  async function handleTogglePause() {
    if (snap?.state !== "paused" && snap?.locked) {
      setUnlockAction("pause");
      setUnlockInput("");
      setUnlockErr("");
      return;
    }
    try {
      await invoke("toggle_pause", { password: null });
      await refresh();
    } catch (e) {
      if (String(e).includes("LOCKED_PASSWORD_REQUIRED")) {
        setUnlockAction("pause");
        setUnlockInput("");
        setUnlockErr("");
      }
    }
  }

  async function handleUnlockSubmit(e: React.FormEvent) {
    e.preventDefault();
    setUnlockErr("");
    try {
      if (unlockAction === "pause") {
        await invoke("toggle_pause", { password: unlockInput });
        setUnlockAction(null);
        setUnlockInput("");
        await refresh();
      } else if (unlockAction === "quit") {
        await invoke("quit_with_password", { password: unlockInput });
      }
    } catch (ex) {
      setUnlockErr(String(ex) || tx("Incorrect manager password", "管理密码错误", "管理密碼錯誤"));
    }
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
        <div style={{ fontSize: 13, color: "#64748B" }}>
          {tx("Loading BOOM TEAM...", "正在加载 BOOM TEAM...", "正在載入 BOOM TEAM...")}
        </div>
      </div>
    );
  }

  const pillColor =
    snap.state === "paused"
      ? { bg: "#FEF3C7", fg: "#B45309", text: tx("Paused", "暂停休息", "暫停休息") }
      : snap.state === "offline"
        ? { bg: "#F1F5F9", fg: "#475569", text: tx("Offline", "已离线", "已離線") }
        : { bg: "#DCFCE7", fg: "#15803D", text: tx("Tracking", "工作中", "工作中") };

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
        padding: 14,
        boxSizing: "border-box",
        border: "1px solid #E4E4E7",
      }}
    >
      {/* Top Bar: Brand + Language Switcher */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid #F4F4F5", paddingBottom: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <div style={{ width: 22, height: 22, borderRadius: 6, background: "#FF6600", color: "#FFF", fontWeight: 900, fontSize: 10, display: "grid", placeItems: "center" }}>
            BT
          </div>
          <span style={{ fontWeight: 800, fontSize: 12, color: "#09090B" }}>BOOM TEAM</span>
        </div>
        <div style={{ display: "flex", gap: 2, background: "#FAFAFA", border: "1px solid #E4E4E7", borderRadius: 6, padding: 2 }}>
          {(["en", "zh-CN", "zh-TW"] as TrayLang[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => switchLang(id)}
              style={{
                border: "none",
                borderRadius: 4,
                padding: "2px 6px",
                fontSize: 10,
                fontWeight: 700,
                cursor: "pointer",
                background: lang === id ? "#FF6600" : "transparent",
                color: lang === id ? "#FFF" : "#52525B",
              }}
            >
              {id === "en" ? "EN" : id === "zh-CN" ? "简中" : "繁中"}
            </button>
          ))}
        </div>
      </div>

      {/* Org & Status Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 13, color: "#09090B" }}>
            {snap.paired ? snap.orgName : "BOOM TEAM"}
          </div>
          <div style={{ fontSize: 11, color: "#71717A" }}>{snap.employeeName}</div>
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
        <form onSubmit={(e) => void handlePair(e)} style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#09090B" }}>
            {tx("Connect to Your Company", "连接至您的公司", "連線至您的公司")}
          </div>
          <div style={{ fontSize: 11, color: "#52525B" }}>
            {tx(
              "Enter the Company Account ID and your Employee ID assigned by your manager.",
              "请输入管理员提供的「公司账号 ID」与您的「员工编号」。",
              "請輸入管理員提供的「公司帳號 ID」與您的「員工編號」。"
            )}
          </div>
          <input
            value={pairCode}
            onChange={(e) => setPairCode(e.target.value.toUpperCase())}
            placeholder={tx("Company Account ID (e.g. 880100)", "公司账号 ID（如 880100）", "公司帳號 ID（如 880100）")}
            maxLength={24}
            style={{ padding: 8, fontSize: 12, borderRadius: 6, border: "1px solid #E4E4E7", fontFamily: "monospace", textTransform: "uppercase" }}
            required
          />
          <input
            value={pairEmpId}
            onChange={(e) => setPairEmpId(e.target.value)}
            placeholder={tx("Employee ID (e.g. EMP-001)", "员工编号（如 EMP-001）", "員工編號（如 EMP-001）")}
            maxLength={64}
            style={{ padding: 8, fontSize: 12, borderRadius: 6, border: "1px solid #E4E4E7", fontFamily: "monospace" }}
            required
          />
          <input
            type="password"
            value={installLockPass}
            onChange={(e) => setInstallLockPass(e.target.value)}
            placeholder={tx("Manager Lock Password (optional, anti-uninstall)", "管理锁定密码（选填，防员工卸载/关闭）", "管理鎖定密碼（選填，防員工解除安裝/關閉）")}
            maxLength={64}
            style={{ padding: 8, fontSize: 12, borderRadius: 6, border: "1px solid #E4E4E7" }}
          />
          {pairSuccessMsg && (
            <div style={{ fontSize: 11, color: "#15803D", fontWeight: 700 }}>{pairSuccessMsg}</div>
          )}
          {err && <div style={{ fontSize: 11, color: "#DC2626" }}>{err}</div>}
          <button
            type="submit"
            disabled={pairing}
            style={{
              background: "#FF6600",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 7,
              padding: "10px 12px",
              fontSize: 12,
              fontWeight: 700,
              cursor: pairing ? "wait" : "pointer",
              opacity: pairing ? 0.75 : 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <Link2 size={14} />{" "}
            {pairing
              ? tx("Connecting...", "正在连接...", "正在連線...")
              : tx("Connect Computer", "立即连接电脑", "立即連線電腦")}
          </button>
        </form>
      ) : unlockAction ? (
        <form onSubmit={(e) => void handleUnlockSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700, color: "#09090B" }}>
            <Lock size={14} color="#FF6600" />
            {unlockAction === "quit"
              ? tx("Manager Password Required to Quit", "退出后台需输入管理密码", "退出背景需輸入管理密碼")
              : tx("Manager Password Required to Pause", "暂停追踪需输入管理密码", "暫停追蹤需輸入管理密碼")}
          </div>
          <input
            type="password"
            autoFocus
            value={unlockInput}
            onChange={(e) => setUnlockInput(e.target.value)}
            placeholder={tx("Enter manager lock password...", "请输入管理密码...", "請輸入管理密碼...")}
            style={{ padding: 8, fontSize: 12, borderRadius: 6, border: "1px solid #E4E4E7" }}
            required
          />
          {unlockErr && <div style={{ fontSize: 11, color: "#DC2626", fontWeight: 600 }}>{unlockErr}</div>}
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              onClick={() => {
                setUnlockAction(null);
                setUnlockInput("");
                setUnlockErr("");
              }}
              style={{ flex: 1, padding: 8, borderRadius: 6, border: "1px solid #E4E4E7", background: "#FFF", fontSize: 12, fontWeight: 600 }}
            >
              {tx("Cancel", "取消", "取消")}
            </button>
            <button
              type="submit"
              style={{ flex: 1, padding: 8, borderRadius: 6, border: "none", background: "#FF6600", color: "#FFF", fontSize: 12, fontWeight: 700 }}
            >
              {unlockAction === "quit" ? tx("Unlock & Quit", "验证并退出", "驗證並退出") : tx("Unlock & Pause", "验证并暂停", "驗證並暫停")}
            </button>
          </div>
        </form>
      ) : manualOpen ? (
        <form onSubmit={(e) => void handleManualSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 700 }}>
            {tx("Submit Offline Time", "补录离线工作时间", "補登離線工作時間")}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input type="time" value={manualStart} onChange={(e) => setManualStart(e.target.value)} style={{ flex: 1, padding: 6, borderRadius: 6, border: "1px solid #E4E4E7" }} />
            <input type="time" value={manualEnd} onChange={(e) => setManualEnd(e.target.value)} style={{ flex: 1, padding: 6, borderRadius: 6, border: "1px solid #E4E4E7" }} />
          </div>
          <textarea
            value={manualReason}
            onChange={(e) => setManualReason(e.target.value)}
            rows={3}
            placeholder={tx("Reason...", "工作说明...", "工作說明...")}
            style={{ padding: 6, fontSize: 12, borderRadius: 6, border: "1px solid #E4E4E7" }}
            required
          />
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" onClick={() => setManualOpen(false)} style={{ flex: 1, padding: 7, borderRadius: 6, border: "1px solid #E4E4E7", background: "#FFF" }}>
              {tx("Cancel", "取消", "取消")}
            </button>
            <button type="submit" style={{ flex: 1, padding: 7, borderRadius: 6, border: "none", background: "#FF6600", color: "#FFF", fontWeight: 700 }}>
              {tx("Submit", "提交", "送出")}
            </button>
          </div>
        </form>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ background: "#FAFAFA", border: "1px solid #E4E4E7", borderRadius: 10, padding: "10px 14px", textAlign: "center" }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: "#71717A", textTransform: "uppercase" }}>
              {tx("Today Tracked", "今日累计工时", "今日累計工時")}
            </div>
            <div style={{ fontSize: 28, fontWeight: 800, fontFamily: "JetBrains Mono, monospace", fontVariantNumeric: "tabular-nums", color: "#09090B", marginTop: 2 }}>
              {fmtHms(snap.todayActiveSec)}
            </div>
            <div style={{ fontSize: 11, color: "#71717A", marginTop: 2 }}>
              {snap.currentApp || tx("Idle", "空闲", "閒置")} {snap.currentDomain ? `· ${snap.currentDomain}` : ""}
            </div>
          </div>

          <select
            value={snap.selectedProjectId || ""}
            onChange={(e) => void handleProjectChange(e.target.value)}
            style={{ padding: 6, fontSize: 12, borderRadius: 7, border: "1px solid #E4E4E7" }}
          >
            <option value="">{tx("Auto-Match Project", "自动匹配项目", "自動匹配專案")}</option>
            {snap.projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select
            value={snap.selectedTaskId || ""}
            onChange={(e) => void handleTaskChange(e.target.value)}
            style={{ padding: 6, fontSize: 12, borderRadius: 7, border: "1px solid #E4E4E7" }}
          >
            <option value="">{tx("No Specific Task", "不指定任务", "不指定任務")}</option>
            {availTasks.map((t) => (
              <option key={t.id} value={t.id}>{t.title}</option>
            ))}
          </select>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <button
              type="button"
              onClick={() => void handleTogglePause()}
              style={{
                padding: "7px 10px",
                borderRadius: 7,
                border: "1px solid #E4E4E7",
                background: snap.state === "paused" ? "#FF6600" : "#FFFFFF",
                color: snap.state === "paused" ? "#FFFFFF" : "#09090B",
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
              {snap.state === "paused" ? tx("Resume", "继续工作", "繼續工作") : tx("Break", "休息一下", "休息一下")}
            </button>

            <button
              type="button"
              onClick={() => setManualOpen(true)}
              style={{
                padding: "7px 10px",
                borderRadius: 7,
                border: "1px solid #E4E4E7",
                background: "#FFFFFF",
                color: "#09090B",
                fontSize: 12,
                fontWeight: 600,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 5,
                cursor: "pointer",
              }}
            >
              <Plus size={13} /> {tx("Offline Time", "外勤补录", "離線補登")}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void invoke("open_web_dashboard")}
            style={{
              padding: "8px 10px",
              borderRadius: 7,
              border: "none",
              background: "#09090B",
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
            <ExternalLink size={13} /> {tx("Open Dashboard", "打开网页看板", "開啟網頁看板")}
          </button>
        </div>
      )}

      {/* Vault & Sync Footer */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11, color: "#71717A", borderTop: "1px solid #E4E4E7", paddingTop: 8 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <HardDrive size={12} /> {tx("Vault", "本地缓存", "本地快取")}: {vaultMb} MB
        </span>
        <span>
          {snap.lastSyncAt
            ? `${tx("Synced", "已同步", "已同步")} ${new Date(snap.lastSyncAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : tx("Ready", "待同步", "待同步")}
        </span>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<TrayApp />);
