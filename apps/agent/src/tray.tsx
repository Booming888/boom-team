import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  ExternalLink,
  Globe,
  HardDrive,
  Link2,
  Lock,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Sun,
} from "lucide-react";

type TrayLang = "en" | "zh-CN" | "zh-TW" | "es" | "fr" | "ja" | "th" | "vi";
type TrayTheme = "light" | "dark";

const TRAY_LANG_OPTS: ReadonlyArray<{ id: TrayLang; short: string; label: string }> = [
  { id: "en", short: "EN", label: "English" },
  { id: "zh-CN", short: "简中", label: "简体中文" },
  { id: "zh-TW", short: "繁中", label: "繁體中文" },
  { id: "es", short: "ES", label: "Español" },
  { id: "fr", short: "FR", label: "Français" },
  { id: "ja", short: "日本語", label: "日本語" },
  { id: "th", short: "ไทย", label: "ไทย" },
  { id: "vi", short: "VI", label: "Tiếng Việt" },
];

type GlobalFive = readonly [es: string, fr: string, ja: string, th: string, vi: string];

const TRAY_PHRASES: Readonly<Record<string, GlobalFive>> = {
  "Loading BOOM TEAM...": ["Cargando BOOM TEAM...", "Chargement de BOOM TEAM...", "BOOM TEAM を読込中...", "กำลังโหลด BOOM TEAM...", "Đang tải BOOM TEAM..."],
  "Paused": ["Pausado", "En pause", "休憩中", "พักชั่วคราว", "Tạm dừng"],
  "Offline": ["Desconectado", "Hors ligne", "オフライン", "ออฟไลน์", "Ngoại tuyến"],
  "Tracking": ["Activo", "Suivi actif", "稼働中", "กำลังทำงาน", "Đang theo dõi"],
  "Connect to Your Company": ["Conectar a tu empresa", "Connexion à l'entreprise", "会社ワークスペースへ接続", "เชื่อมต่อกับบริษัทของคุณ", "Kết nối với công ty của bạn"],
  "Enter the Company Account ID and your Employee ID assigned by your manager.": [
    "Introduce el ID de empresa y tu ID de empleado asignado por tu administrador.",
    "Saisissez l'ID Entreprise et votre ID Employé fournis par votre responsable.",
    "管理者から案内された「会社アカウントID」と「社員番号」を入力してください。",
    "กรอกรหัสบริษัทและรหัสพนักงานที่ผู้ดูแลระบบกำหนดให้",
    "Nhập Mã ID Công ty và Mã nhân viên do quản lý cung cấp.",
  ],
  "Company Account ID (e.g. 880100)": ["ID de empresa (ej. 880100)", "ID Entreprise (ex. 880100)", "会社アカウントID（例 880100）", "รหัสบริษัท (เช่น 880100)", "Mã ID Công ty (VD: 880100)"],
  "Employee ID (e.g. EMP-001)": ["ID de empleado (ej. EMP-001)", "ID Employé (ex. EMP-001)", "社員番号（例 EMP-001）", "รหัสพนักงาน (เช่น EMP-001)", "Mã nhân viên (VD: EMP-001)"],
  "Connected! Moving to silent background tracking...": [
    "¡Conectado! Pasando a seguimiento silencioso en segundo plano...",
    "Connecté ! Passage au suivi silencieux en arrière-plan...",
    "接続完了！バックグラウンド自動計測へ移行します...",
    "เชื่อมต่อสำเร็จ! กำลังเปลี่ยนเป็นโหมดติดตามเบื้องหลังอัตโนมัติ...",
    "Đã kết nối! Đang chuyển sang theo dõi ngầm tự động...",
  ],
  "Connecting...": ["Conectando...", "Connexion...", "接続中...", "กำลังเชื่อมต่อ...", "Đang kết nối..."],
  "Connect Computer": ["Conectar equipo", "Connecter cet ordinateur", "このPCを接続", "เชื่อมต่อคอมพิวเตอร์", "Kết nối máy tính"],
  "Manager Password Required to Quit": ["Contraseña requerida para salir", "Mot de passe requis pour quitter", "終了には管理者パスワードが必要です", "ต้องใช้รหัสผู้ดูแลเพื่อปิดแอป", "Cần mật khẩu quản lý để thoát"],
  "Manager Password Required to Pause": ["Contraseña requerida para pausar", "Mot de passe requis pour mettre en pause", "一時停止には管理者パスワードが必要です", "ต้องใช้รหัสผู้ดูแลเพื่อพักการทำงาน", "Cần mật khẩu quản lý để tạm dừng"],
  "Enter manager lock password...": ["Contraseña de administrador...", "Mot de passe responsable...", "管理者パスワードを入力...", "กรอกรหัสผ่านผู้ดูแล...", "Nhập mật khẩu quản lý..."],
  "Incorrect manager password": ["Contraseña incorrecta", "Mot de passe incorrect", "管理者パスワードが正しくありません", "รหัสผ่านผู้ดูแลไม่ถูกต้อง", "Mật khẩu quản lý không đúng"],
  "Cancel": ["Cancelar", "Annuler", "キャンセル", "ยกเลิก", "Hủy"],
  "Unlock & Quit": ["Desbloquear y salir", "Déverrouiller et quitter", "認証して終了", "ปลดล็อกและออก", "Mở khóa & Thoát"],
  "Unlock & Pause": ["Desbloquear y pausar", "Déverrouiller et pause", "認証して一時停止", "ปลดล็อกและพัก", "Mở khóa & Tạm dừng"],
  "Submit Offline Time": ["Registrar tiempo sin conexión", "Déclarer du temps hors ligne", "オフライン稼働の申請", "บันทึกเวลางานออฟไลน์", "Bổ sung giờ làm ngoại tuyến"],
  "Reason...": ["Motivo...", "Motif...", "作業内容・理由...", "รายละเอียดงาน...", "Lý do công việc..."],
  "Submit": ["Enviar", "Envoyer", "申請する", "ส่งคำขอ", "Gửi"],
  "Today Tracked": ["Tiempo hoy", "Suivi aujourd'hui", "本日の稼働時間", "เวลาทำงานวันนี้", "Thời gian hôm nay"],
  "Idle": ["Inactivo", "Inactif", "待機中", "ว่าง", "Nhàn rỗi"],
  "Auto-Match Project": ["Proyecto automático", "Projet automatique", "案件を自動判定", "จับคู่โปรเจกต์อัตโนมัติ", "Tự động khớp dự án"],
  "No Specific Task": ["Sin tarea específica", "Aucune tâche précise", "タスク指定なし", "ไม่ระบุงานย่อย", "Không chọn tác vụ"],
  "Resume": ["Reanudar", "Reprendre", "再開する", "ทำงานต่อ", "Tiếp tục"],
  "Break": ["Pausa", "Pause", "休憩する", "พักเบรก", "Nghỉ giải lao"],
  "Offline Time": ["Tiempo externo", "Hors ligne", "外出・申請", "เวลาออฟไลน์", "Bù giờ"],
  "Open Dashboard": ["Abrir panel web", "Ouvrir le tableau de bord", "Web看板を開く", "เปิดแดชบอร์ดเว็บ", "Mở bảng điều khiển"],
  "Vault": ["Caché", "Coffre", "保存容量", "แคชในเครื่อง", "Lưu trữ"],
  "Synced": ["Sincr.", "Synchro", "同期済", "ซิงก์แล้ว", "Đã đồng bộ"],
  "Ready": ["Listo", "Prêt", "待機中", "พร้อม", "Sẵn sàng"],
  "Up to date": ["Actualizado", "À jour", "最新版です", "เป็นเวอร์ชันล่าสุด", "Đã mới nhất"],
};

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
  agentVersion?: string;
  updateAvailable?: string | null;
}

interface UpdateCheckOutcome {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  action: string;
}

function fmtHms(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return [h, m, r].map((v) => String(v).padStart(2, "0")).join(":");
}

/**
 * Official CAD-exact BOOM TEAM Modular BT Symbol (#FF4D00 BOOM Orange + #111111 / #FFFFFF).
 */
function TrayModularBtMark({ isDark }: { isDark: boolean }) {
  const btFill = isDark ? "#FFFFFF" : "#111111";
  return (
    <svg width="24" height="24" viewBox="0 0 256 256" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        d="M 42 44 L 92 44 C 100.8 44 108 51.2 108 60 L 108 82 C 108 100.8 92.8 116 74 116 L 42 116 C 29.8 116 20 106.2 20 94 L 20 66 C 20 53.8 29.8 44 42 44 Z"
        fill="#FF4D00"
      />
      <path
        d="M 138 44 L 200 44 C 219.9 44 236 60.1 236 80 C 236 99.9 219.9 116 200 116 L 154 116 C 126.5 116 108 134.5 108 162 L 108 194 C 108 203.9 99.9 212 90 212 L 40 212 C 28.9 212 20 203.1 20 192 L 20 166 C 20 147.2 35.2 132 54 132 L 78 132 C 105.5 132 124 113.5 124 86 L 124 58 C 124 50.3 130.3 44 138 44 Z"
        fill={btFill}
      />
      <path
        d="M 160 132 L 196 132 C 218.1 132 236 149.9 236 172 C 236 194.1 218.1 212 196 212 L 138 212 C 131.4 212 126 206.6 126 200 L 126 166 C 126 147.2 141.2 132 160 132 Z"
        fill={btFill}
      />
    </svg>
  );
}

function detectDefaultTrayLang(): TrayLang {
  try {
    const saved = localStorage.getItem("boomteam_tray_lang");
    if (saved && TRAY_LANG_OPTS.some((o) => o.id === saved)) {
      return saved as TrayLang;
    }
    const nav = (navigator.language || "en").toLowerCase();
    if (nav.startsWith("zh")) {
      return nav.includes("tw") || nav.includes("hk") || nav.includes("hant") ? "zh-TW" : "zh-CN";
    }
    if (nav.startsWith("es")) return "es";
    if (nav.startsWith("fr")) return "fr";
    if (nav.startsWith("ja")) return "ja";
    if (nav.startsWith("th")) return "th";
    if (nav.startsWith("vi")) return "vi";
  } catch {
    // Ignore storage restrictions
  }
  return "en";
}

function TrayApp() {
  const [lang, setLang] = useState<TrayLang>(detectDefaultTrayLang);
  const [theme, setTheme] = useState<TrayTheme>(() => {
    try {
      return localStorage.getItem("boomteam_tray_theme") === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });
  const [snap, setSnap] = useState<AgentSnapshot | null>(null);
  const [pairCode, setPairCode] = useState("");
  const [pairEmpId, setPairEmpId] = useState("");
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
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState("");
  const [err, setErr] = useState("");

  const isDark = theme === "dark";

  function tx(en: string, cn: string, tw: string): string {
    if (lang === "en") return en;
    if (lang === "zh-CN") return cn;
    if (lang === "zh-TW") return tw;
    const tuple = TRAY_PHRASES[en];
    if (!tuple) return en;
    const idx = lang === "es" ? 0 : lang === "fr" ? 1 : lang === "ja" ? 2 : lang === "th" ? 3 : 4;
    return tuple[idx];
  }

  function switchLang(next: TrayLang) {
    setLang(next);
    try {
      localStorage.setItem("boomteam_tray_lang", next);
    } catch {
      // Ignore
    }
  }

  function toggleTheme() {
    const next: TrayTheme = isDark ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem("boomteam_tray_theme", next);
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

  async function handleCheckUpdate() {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateMsg("");
    try {
      const res = await invoke<UpdateCheckOutcome>("check_agent_update");
      if (!res.updateAvailable) {
        setUpdateMsg(tx("Up to date", "已是最新", "已是最新"));
        setTimeout(() => setUpdateMsg(""), 2500);
      } else {
        setUpdateMsg(`v${res.latestVersion}`);
      }
    } catch {
      // Silently ignore offline check failure
    } finally {
      setCheckingUpdate(false);
    }
  }

  useEffect(() => {
    void refresh();
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void refresh();
    }, 2000);
    const onVisible = () => {
      if (typeof document === "undefined" || !document.hidden) {
        void refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const unlistenPromise = listen("boomteam://unlock-quit", () => {
      setUnlockAction("quit");
      setUnlockInput("");
      setUnlockErr("");
    });
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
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
      await invoke("verify_admin_password", { password: unlockInput });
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

  // Official BOOM TEAM Design Tokens (Modular Intelligence v1.0)
  const palette = isDark
    ? {
        bg: "#111111",
        panel: "#181818",
        elevated: "#202020",
        border: "#303030",
        ink: "#FFFFFF",
        muted: "#A3A3A3",
        glassBg: "rgba(32, 32, 32, 0.78)",
        glassBorder: "rgba(255, 255, 255, 0.14)",
      }
    : {
        bg: "#FFFFFF",
        panel: "#F7F7F5",
        elevated: "#FFFFFF",
        border: "#EAEAEA",
        ink: "#111111",
        muted: "#737373",
        glassBg: "rgba(247, 247, 245, 0.85)",
        glassBorder: "rgba(17, 17, 17, 0.10)",
      };

  const fontSans = "'Geist', Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const fontMono = "'Geist Mono', ui-monospace, SFMono-Regular, Consolas, monospace";

  if (!snap) {
    return (
      <div
        style={{
          width: "100%",
          height: "100vh",
          padding: 16,
          boxSizing: "border-box",
          background: palette.bg,
          color: palette.muted,
          fontFamily: fontSans,
          fontSize: 13,
        }}
      >
        {tx("Loading BOOM TEAM...", "正在加载 BOOM TEAM...", "正在載入 BOOM TEAM...")}
      </div>
    );
  }

  const pillColor =
    snap.state === "paused"
      ? {
          bg: isDark ? "rgba(242, 169, 0, 0.18)" : "#FEF3C7",
          fg: isDark ? "#FCD34D" : "#92400E",
          text: tx("Paused", "暂停休息", "暫停休息"),
        }
      : snap.state === "offline"
        ? {
            bg: isDark ? "#202020" : "#F7F7F5",
            fg: palette.muted,
            text: tx("Offline", "已离线", "已離線"),
          }
        : {
            bg: isDark ? "rgba(22, 163, 106, 0.18)" : "#DCFCE7",
            fg: isDark ? "#34D399" : "#16A36A",
            text: tx("Tracking", "工作中", "工作中"),
          };

  const vaultMb = (snap.vaultBytes / (1024 * 1024)).toFixed(1);
  const availTasks = snap.tasks.filter((t) => !snap.selectedProjectId || t.projectId === snap.selectedProjectId);
  const inputStyle: React.CSSProperties = {
    padding: "9px 11px",
    fontSize: 12.5,
    borderRadius: 10,
    border: `1px solid ${palette.border}`,
    background: palette.elevated,
    color: palette.ink,
    fontFamily: fontSans,
    outline: "none",
    colorScheme: isDark ? "dark" : "light",
  };

  return (
    <div
      style={{
        width: "100%",
        height: "100vh",
        background: palette.bg,
        color: palette.ink,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 16,
        boxSizing: "border-box",
        fontFamily: fontSans,
      }}
    >
      {/* Top Bar: Official Modular BT Symbol + BOOM TEAM + Glass Language Dropdown + Theme Toggle */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottom: `1px solid ${palette.border}`,
          paddingBottom: 10,
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <TrayModularBtMark isDark={isDark} />
          <span
            style={{
              fontWeight: 800,
              fontSize: 13.5,
              letterSpacing: "-0.03em",
              color: palette.ink,
              whiteSpace: "nowrap",
            }}
          >
            BOOM TEAM
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              background: palette.glassBg,
              border: `1px solid ${palette.glassBorder}`,
              backdropFilter: "blur(12px)",
              borderRadius: 8,
              padding: "4px 7px",
            }}
          >
            <Globe size={11} color="#FF4D00" />
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => switchLang(e.target.value as TrayLang)}
              style={{
                border: "none",
                background: "transparent",
                color: palette.ink,
                fontSize: 11,
                fontWeight: 600,
                fontFamily: fontSans,
                outline: "none",
                cursor: "pointer",
                colorScheme: isDark ? "dark" : "light",
              }}
            >
              {TRAY_LANG_OPTS.map((o) => (
                <option key={o.id} value={o.id} style={{ background: palette.bg, color: palette.ink }}>
                  {o.short} · {o.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle Theme"
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              background: palette.glassBg,
              border: `1px solid ${palette.glassBorder}`,
              backdropFilter: "blur(12px)",
              color: palette.ink,
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
              padding: 0,
            }}
          >
            {isDark ? <Sun size={13} color="#FF4D00" /> : <Moon size={13} color={palette.muted} />}
          </button>
        </div>
      </div>

      {/* Org & Status Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontWeight: 700,
              fontSize: 13.5,
              color: palette.ink,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {snap.paired ? snap.orgName : "Make Every Hour Count."}
          </div>
          <div style={{ fontSize: 11.5, color: palette.muted }}>{snap.employeeName}</div>
        </div>
        <span
          style={{
            background: pillColor.bg,
            color: pillColor.fg,
            padding: "4px 9px",
            borderRadius: 999,
            fontSize: 11,
            fontWeight: 600,
            whiteSpace: "nowrap",
          }}
        >
          ● {pillColor.text}
        </span>
      </div>

      {!snap.paired ? (
        <form onSubmit={(e) => void handlePair(e)} style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: "-0.015em", color: palette.ink }}>
            {tx("Connect to Your Company", "连接至您的公司", "連線至您的公司")}
          </div>
          <div style={{ fontSize: 11.5, color: palette.muted, lineHeight: 1.45 }}>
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
            style={{ ...inputStyle, fontFamily: fontMono, textTransform: "uppercase" }}
            required
          />
          <input
            value={pairEmpId}
            onChange={(e) => setPairEmpId(e.target.value)}
            placeholder={tx("Employee ID (e.g. EMP-001)", "员工编号（如 EMP-001）", "員工編號（如 EMP-001）")}
            maxLength={64}
            style={{ ...inputStyle, fontFamily: fontMono }}
            required
          />
          {pairSuccessMsg && (
            <div style={{ fontSize: 11.5, color: "#16A36A", fontWeight: 600 }}>
              {pairSuccessMsg}
            </div>
          )}
          {err && <div style={{ fontSize: 11.5, color: "#E5484D" }}>{err}</div>}
          <button
            type="submit"
            disabled={pairing}
            style={{
              background: "#FF4D00",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 10,
              minHeight: 40,
              padding: "10px 14px",
              fontSize: 13,
              fontWeight: 600,
              fontFamily: fontSans,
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
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 700, color: palette.ink }}>
            <Lock size={14} color="#FF4D00" />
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
            style={inputStyle}
            required
          />
          {unlockErr && (
            <div style={{ fontSize: 11.5, color: "#E5484D", fontWeight: 600 }}>
              {unlockErr}
            </div>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => {
                setUnlockAction(null);
                setUnlockInput("");
                setUnlockErr("");
              }}
              style={{
                flex: 1,
                minHeight: 38,
                padding: 8,
                borderRadius: 10,
                border: `1px solid ${palette.border}`,
                background: palette.panel,
                color: palette.ink,
                fontSize: 12.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {tx("Cancel", "取消", "取消")}
            </button>
            <button
              type="submit"
              style={{
                flex: 1,
                minHeight: 38,
                padding: 8,
                borderRadius: 10,
                border: "none",
                background: "#FF4D00",
                color: "#FFF",
                fontSize: 12.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {unlockAction === "quit"
                ? tx("Unlock & Quit", "验证并退出", "驗證並退出")
                : tx("Unlock & Pause", "验证并暂停", "驗證並暫停")}
            </button>
          </div>
        </form>
      ) : manualOpen ? (
        <form onSubmit={(e) => void handleManualSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700 }}>
            {tx("Submit Offline Time", "补录离线工作时间", "補登離線工作時間")}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input type="time" value={manualStart} onChange={(e) => setManualStart(e.target.value)} style={{ ...inputStyle, flex: 1, padding: 7 }} />
            <input type="time" value={manualEnd} onChange={(e) => setManualEnd(e.target.value)} style={{ ...inputStyle, flex: 1, padding: 7 }} />
          </div>
          <textarea
            value={manualReason}
            onChange={(e) => setManualReason(e.target.value)}
            rows={3}
            placeholder={tx("Reason...", "工作说明...", "工作說明...")}
            style={{ ...inputStyle, padding: 8 }}
            required
          />
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => setManualOpen(false)}
              style={{
                flex: 1,
                minHeight: 38,
                padding: 7,
                borderRadius: 10,
                border: `1px solid ${palette.border}`,
                background: palette.panel,
                color: palette.ink,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {tx("Cancel", "取消", "取消")}
            </button>
            <button
              type="submit"
              style={{
                flex: 1,
                minHeight: 38,
                padding: 7,
                borderRadius: 10,
                border: "none",
                background: "#FF4D00",
                color: "#FFF",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {tx("Submit", "提交", "送出")}
            </button>
          </div>
        </form>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div
            style={{
              background: palette.panel,
              border: `1px solid ${palette.border}`,
              borderRadius: 14,
              padding: "12px 14px",
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                letterSpacing: "0.06em",
                color: palette.muted,
                textTransform: "uppercase",
              }}
            >
              {tx("Today Tracked", "今日累计工时", "今日累計工時")}
            </div>
            <div
              style={{
                fontSize: 30,
                fontWeight: 700,
                fontFamily: fontMono,
                letterSpacing: "-0.04em",
                fontVariantNumeric: "tabular-nums",
                color: palette.ink,
                marginTop: 2,
              }}
            >
              {fmtHms(snap.todayActiveSec)}
            </div>
            <div style={{ fontSize: 11.5, color: palette.muted, marginTop: 2 }}>
              {snap.currentApp || tx("Idle", "空闲", "閒置")} {snap.currentDomain ? `· ${snap.currentDomain}` : ""}
            </div>
          </div>

          <select
            value={snap.selectedProjectId || ""}
            onChange={(e) => void handleProjectChange(e.target.value)}
            style={{ ...inputStyle, padding: "7px 10px" }}
          >
            <option value="">{tx("Auto-Match Project", "自动匹配项目", "自動匹配專案")}</option>
            {snap.projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select
            value={snap.selectedTaskId || ""}
            onChange={(e) => void handleTaskChange(e.target.value)}
            style={{ ...inputStyle, padding: "7px 10px" }}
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
                minHeight: 38,
                padding: "7px 10px",
                borderRadius: 10,
                border: `1px solid ${snap.state === "paused" ? "#FF4D00" : palette.border}`,
                background: snap.state === "paused" ? "#FF4D00" : palette.panel,
                color: snap.state === "paused" ? "#FFFFFF" : palette.ink,
                fontSize: 12.5,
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
                minHeight: 38,
                padding: "7px 10px",
                borderRadius: 10,
                border: `1px solid ${palette.border}`,
                background: palette.panel,
                color: palette.ink,
                fontSize: 12.5,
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
              minHeight: 38,
              padding: "8px 12px",
              borderRadius: 10,
              border: isDark ? `1px solid ${palette.border}` : "none",
              background: isDark ? "#202020" : "#111111",
              color: "#FFFFFF",
              fontSize: 12.5,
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

      {/* Vault, Auto-Update Version & Sync Footer */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 11,
          color: palette.muted,
          borderTop: `1px solid ${palette.border}`,
          paddingTop: 8,
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontFamily: fontMono }}>
          <HardDrive size={11} /> {tx("Vault", "本地缓存", "本地快取")}: {vaultMb} MB
        </span>

        <button
          type="button"
          onClick={() => void handleCheckUpdate()}
          title="Auto-Update Active · Click to check now"
          style={{
            border: "none",
            background: "transparent",
            color: snap.updateAvailable ? "#FF4D00" : palette.muted,
            fontSize: 11,
            fontFamily: fontMono,
            fontWeight: 600,
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            cursor: "pointer",
            padding: 0,
          }}
        >
          <RefreshCw size={10} style={{ opacity: checkingUpdate ? 0.5 : 0.85 }} />
          {updateMsg || (snap.updateAvailable ? `↑ v${snap.updateAvailable}` : `v${snap.agentVersion || "1.2.1"}`)}
        </button>

        <span style={{ fontFamily: fontMono }}>
          {snap.lastSyncAt
            ? `${tx("Synced", "已同步", "已同步")} ${new Date(snap.lastSyncAt * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : tx("Ready", "待同步", "待同步")}
        </span>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<TrayApp />);
