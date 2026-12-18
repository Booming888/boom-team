"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Ban,
  Building2,
  CalendarPlus,
  CheckCircle2,
  Copy,
  KeyRound,
  Lightbulb,
  Lock,
  Mail,
  MessageSquareText,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { FeedbackItemRecord, FeedbackStatus } from "@pulselite/protocol";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { smartEdgeFetch } from "@/lib/orgApi";
import { useWorkspace } from "@/lib/workspaceContext";

interface AdminOrgSummary {
  orgId: string;
  name: string;
  inviteCode: string;
  setupCompleted: boolean;
  expectedSeats: number;
  onboardingStep: number;
  onboardingCompletedAt: number | null;
  rulesVersion: number;
  rulesCount: number;
  customRulesCount?: number;
  scheduleSummary?: string;
  feedbackCount?: number;
  usageStats?: {
    loginCount?: number;
    lastLoginAt?: number | null;
    lastDashboardSyncAt?: number | null;
    lastAgentSyncAt?: number | null;
    agentSyncCount?: number;
  };
  memberCount: number;
  pairedDeviceCount: number;
  ownerEmail: string;
  ownerName: string;
  emailVerified: boolean;
  emailVerifiedAt: number | null;
  license: {
    keyId: string;
    plan: "free" | "pro" | "enterprise";
    status: "active" | "suspended";
    subscriptionStatus: "trial" | "active" | "past_due" | "cancelled";
    maxSeats: number;
    paidSeats: number;
    trialEndsAt: number | null;
    gumroadSubscriptionId: string | null;
    expiresAt: number | null;
  };
  createdAt: number;
  updatedAt: number;
}

interface IssuedLicense {
  keyId: string;
  plan: "free" | "pro" | "enterprise";
  maxSeats: number;
  status: "unused" | "active" | "revoked";
  assignedOrgId: string | null;
  assignedOrgName: string | null;
  gumroadOrderId?: string;
  note?: string;
  createdAt: number;
  expiresAt: number | null;
}

interface AuditEvent {
  id: string;
  ts: number;
  category: "auth" | "gumroad" | "admin";
  event: string;
  orgId?: string;
  email?: string;
  summary: string;
  meta?: Record<string, string | number | boolean | null>;
}

type AdminTab = "companies" | "feedback" | "licenses" | "audit";
type OrgFilter = "all" | "trial" | "active" | "past_due" | "cancelled" | "unverified";
type AuditFilter = "all" | "gumroad" | "auth" | "admin";
type FeedbackFilter = "all" | FeedbackStatus;

function formatRelativeAgo(epochSec: number | null | undefined): string {
  if (!epochSec) return "Never";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - epochSec);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 30 * 86400) return `${Math.floor(diff / 86400)}d ago`;
  return formatShortDate(epochSec);
}

function formatShortDate(epochSec: number | null | undefined): string {
  if (!epochSec) return "--";
  const d = new Date(epochSec * 1000);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatDateTime(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function SuperAdminPortalPage() {
  const { tx } = useI18n();
  const { session } = useWorkspace();

  const [adminSecret, setAdminSecret] = useState("");
  const [authMode, setAuthMode] = useState<"none" | "secret" | "jwt">("none");
  const [actorLabel, setActorLabel] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyActionId, setBusyActionId] = useState("");
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const [activeTab, setActiveTab] = useState<AdminTab>("companies");
  const [orgSearch, setOrgSearch] = useState("");
  const [orgFilter, setOrgFilter] = useState<OrgFilter>("all");
  const [auditFilter, setAuditFilter] = useState<AuditFilter>("all");
  const [auditSearch, setAuditSearch] = useState("");
  const [seatDrafts, setSeatDrafts] = useState<Record<string, string>>({});

  const [orgs, setOrgs] = useState<AdminOrgSummary[]>([]);
  const [licenses, setLicenses] = useState<IssuedLicense[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEvent[]>([]);
  const [feedbackItems, setFeedbackItems] = useState<FeedbackItemRecord[]>([]);
  const [feedbackFilter, setFeedbackFilter] = useState<FeedbackFilter>("all");
  const [feedbackSearch, setFeedbackSearch] = useState("");
  const [fbStatusDrafts, setFbStatusDrafts] = useState<Record<string, FeedbackStatus>>({});
  const [fbNoteDrafts, setFbNoteDrafts] = useState<Record<string, string>>({});

  // New License Key generator state
  const [customKey, setCustomKey] = useState("");
  const [newPlan, setNewPlan] = useState<"free" | "pro" | "enterprise">("pro");
  const [newSeats, setNewSeats] = useState("25");
  const [newDays, setNewDays] = useState("365");
  const [newNote, setNewNote] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  const buildAuthHeaders = useCallback(
    (secretOverride?: string, modeOverride?: "secret" | "jwt"): Record<string, string> => {
      const mode = modeOverride ?? authMode;
      const secret = (secretOverride ?? adminSecret).trim();
      if (mode === "jwt" && session?.token && session.token !== "sim-jwt-token") {
        return { Authorization: `Bearer ${session.token}` };
      }
      if (secret) {
        return { "X-Admin-Secret": secret };
      }
      if (session?.token && session.token !== "sim-jwt-token") {
        return { Authorization: `Bearer ${session.token}` };
      }
      return {};
    },
    [adminSecret, authMode, session]
  );

  const loadOverview = useCallback(
    async (opts?: { secret?: string; mode?: "secret" | "jwt"; silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
        setError("");
      }
      try {
        const headers = buildAuthHeaders(opts?.secret, opts?.mode);
        const { res } = await smartEdgeFetch("/api/admin/overview", { headers });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          actor?: string;
          organizations?: AdminOrgSummary[];
          licenses?: IssuedLicense[];
          auditLogs?: AuditEvent[];
          feedbackItems?: FeedbackItemRecord[];
        };
        if (!res.ok || !json.ok) {
          if (!opts?.silent) {
            setError(json.error || "Super Admin authorization failed.");
          }
          return false;
        }
        setOrgs(json.organizations ?? []);
        setLicenses(json.licenses ?? []);
        setAuditLogs(json.auditLogs ?? []);
        setFeedbackItems(json.feedbackItems ?? []);
        setActorLabel(json.actor || "admin");
        setAuthMode(opts?.mode ?? (opts?.secret ? "secret" : authMode === "none" ? "jwt" : authMode));
        setUnlocked(true);
        return true;
      } catch (err) {
        if (!opts?.silent) {
          setError(err instanceof Error ? err.message : "Network error");
        }
        return false;
      } finally {
        if (!opts?.silent) setLoading(false);
      }
    },
    [authMode, buildAuthHeaders]
  );

  // Auto-unlock only when signed in with an authenticated Super Admin JWT (skip demo tokens & non-admins)
  useEffect(() => {
    if (unlocked) return;
    if (
      !session?.token ||
      session.token === "sim-jwt-token" ||
      session.token === "demo-sandbox-token" ||
      !session.currentUser?.isSuperAdmin
    ) {
      return;
    }
    void loadOverview({ mode: "jwt", silent: true });
  }, [session?.token, session?.currentUser?.isSuperAdmin, unlocked, loadOverview]);

  function handleLockConsole() {
    setAdminSecret("");
    setAuthMode("none");
    setActorLabel("");
    setUnlocked(false);
    setOrgs([]);
    setLicenses([]);
    setAuditLogs([]);
    setFeedbackItems([]);
    setStatusMsg("");
    setError("");
  }

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    await loadOverview({ secret: adminSecret.trim(), mode: "secret" });
  }

  async function runOrgAction(
    orgId: string,
    action: "extend_trial" | "force_verify" | "resend_otp" | "grant_access" | "revoke_access",
    days = 7
  ) {
    setBusyActionId(`${orgId}:${action}`);
    setStatusMsg("");
    try {
      const { res } = await smartEdgeFetch("/api/admin/org-action", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ orgId, action, days }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        previewCode?: string;
      };
      if (!res.ok || !json.ok) {
        setStatusMsg(json.error || `Action ${action} failed`);
        return;
      }
      const codeHint = json.previewCode ? ` (Preview OTP: ${json.previewCode})` : "";
      setStatusMsg(`Executed ${action} for ${orgId}${codeHint}`);
      await loadOverview({ silent: true });
    } finally {
      setBusyActionId("");
    }
  }

  async function updateOrgSubscription(
    orgId: string,
    patch: {
      plan?: "free" | "pro" | "enterprise";
      status?: "active" | "suspended";
      subscriptionStatus?: "trial" | "active" | "past_due" | "cancelled";
      maxSeats?: number;
      paidSeats?: number;
    }
  ) {
    setBusyActionId(`${orgId}:sub`);
    setStatusMsg("");
    try {
      const { res } = await smartEdgeFetch("/api/admin/org-subscription", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({ orgId, ...patch }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setStatusMsg(json.error || "Update failed");
        return;
      }
      setStatusMsg(`Updated subscription settings for ${orgId}`);
      await loadOverview({ silent: true });
    } finally {
      setBusyActionId("");
    }
  }

  async function createLicenseKey(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg("");
    const { res } = await smartEdgeFetch("/api/admin/licenses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...buildAuthHeaders(),
      },
      body: JSON.stringify({
        keyId: customKey.trim().toUpperCase() || undefined,
        plan: newPlan,
        maxSeats: Number(newSeats || 25),
        daysValid: Number(newDays || 0) || null,
        note: newNote.trim(),
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      license?: IssuedLicense;
      error?: string;
    };
    if (!res.ok || !json.ok || !json.license) {
      setStatusMsg(json.error || "Failed to issue key");
      return;
    }
    setCustomKey("");
    setNewNote("");
    setStatusMsg(`Issued License Key (金鑰ID): ${json.license.keyId}`);
    await loadOverview({ silent: true });
  }

  async function revokeLicense(keyId: string) {
    await smartEdgeFetch(`/api/admin/licenses?keyId=${encodeURIComponent(keyId)}`, {
      method: "DELETE",
      headers: buildAuthHeaders(),
    });
    setStatusMsg(`Revoked ${keyId}`);
    await loadOverview({ silent: true });
  }

  async function saveAdminFeedbackUpdate(item: FeedbackItemRecord) {
    const nextStatus = fbStatusDrafts[item.id] ?? item.status;
    const nextNote = fbNoteDrafts[item.id] ?? item.adminReply ?? "";
    setBusyActionId(`fb:${item.id}`);
    setStatusMsg("");
    try {
      const { res } = await smartEdgeFetch("/api/admin/feedback", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...buildAuthHeaders(),
        },
        body: JSON.stringify({
          id: item.id,
          status: nextStatus,
          adminReply: nextNote,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setStatusMsg(json.error || "Failed to update feature request");
        return;
      }
      setStatusMsg(`Saved status (${nextStatus}) & developer reply for ${item.orgName}`);
      await loadOverview({ silent: true });
    } finally {
      setBusyActionId("");
    }
  }

  async function deleteAdminFeedback(id: string) {
    setBusyActionId(`fb-del:${id}`);
    try {
      await smartEdgeFetch(`/api/admin/feedback?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: buildAuthHeaders(),
      });
      setStatusMsg(`Deleted feedback item ${id}`);
      await loadOverview({ silent: true });
    } finally {
      setBusyActionId("");
    }
  }

  const filteredOrgs = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    return orgs.filter((o) => {
      if (orgFilter === "unverified" && o.emailVerified) return false;
      if (
        orgFilter !== "all" &&
        orgFilter !== "unverified" &&
        o.license.subscriptionStatus !== orgFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.inviteCode.toLowerCase().includes(q) ||
        o.ownerEmail.toLowerCase().includes(q) ||
        o.orgId.toLowerCase().includes(q) ||
        (o.license.gumroadSubscriptionId || "").toLowerCase().includes(q)
      );
    });
  }, [orgs, orgSearch, orgFilter]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((ev) => {
      if (auditFilter !== "all" && ev.category !== auditFilter) return false;
      if (!q) return true;
      return (
        ev.event.toLowerCase().includes(q) ||
        ev.summary.toLowerCase().includes(q) ||
        (ev.email || "").toLowerCase().includes(q) ||
        (ev.orgId || "").toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditFilter, auditSearch]);

  const filteredFeedback = useMemo(() => {
    const q = feedbackSearch.trim().toLowerCase();
    return feedbackItems.filter((fb) => {
      if (feedbackFilter !== "all" && fb.status !== feedbackFilter) return false;
      if (!q) return true;
      return (
        fb.orgName.toLowerCase().includes(q) ||
        fb.authorEmail.toLowerCase().includes(q) ||
        fb.authorName.toLowerCase().includes(q) ||
        fb.message.toLowerCase().includes(q) ||
        fb.category.toLowerCase().includes(q)
      );
    });
  }, [feedbackItems, feedbackFilter, feedbackSearch]);

  const newFeedbackCount = useMemo(
    () => feedbackItems.filter((f) => f.status === "new").length,
    [feedbackItems]
  );

  const totalMembers = orgs.reduce((a, o) => a + o.memberCount, 0);
  const totalPaired = orgs.reduce((a, o) => a + o.pairedDeviceCount, 0);
  const totalPaidSeats = orgs.reduce(
    (a, o) => a + (o.license.subscriptionStatus === "active" ? o.license.paidSeats : 0),
    0
  );

  function subStatusBadge(status: AdminOrgSummary["license"]["subscriptionStatus"]) {
    switch (status) {
      case "active":
        return "bg-[#DCFCE7] text-[#15803D] border-emerald-200";
      case "trial":
        return "bg-[#FEF3C7] text-[#92400E] border-amber-200";
      case "past_due":
        return "bg-[#FEE2E2] text-[#B91C1C] border-rose-200";
      case "cancelled":
        return "bg-zinc-100 text-zinc-600 border-zinc-200";
    }
  }

  return (
    <div className="min-h-dvh-safe bg-[#F8F9FC] text-[#09090B] pb-safe">
      <header className="sticky top-0 z-30 pt-safe min-h-[64px] py-1.5 bg-[#09090B] text-white border-b-2 border-[#FF6600] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Link href="/" className="min-h-[44px] inline-flex items-center gap-2 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-[#FF6600] text-white grid place-items-center font-black text-xs">
              BT
            </div>
            <span className="font-extrabold text-xs sm:text-sm">BOOM TEAM</span>
          </Link>
          <span className="hidden sm:inline-block px-2 py-0.5 rounded bg-zinc-800 text-[#FF6600] text-[11px] font-mono font-bold truncate">
            SUPER ADMIN CONTROL PANEL
          </span>
          {unlocked && actorLabel && (
            <span className="hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 text-[11px] font-mono">
              <ShieldCheck className="w-3 h-3" /> {actorLabel}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <LanguageSwitcher dark />
          {unlocked && (
            <button
              type="button"
              onClick={handleLockConsole}
              data-testid="admin-lock-btn"
              className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl sm:rounded-lg bg-zinc-800 hover:bg-rose-600 text-white text-xs font-bold transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{tx("Lock", "锁定退出", "鎖定登出")}</span>
            </button>
          )}
          <Link
            href="/dashboard"
            className="min-h-[44px] sm:min-h-[34px] inline-flex items-center px-2.5 sm:px-3 rounded-xl sm:rounded-lg bg-zinc-900 border border-zinc-700 text-xs font-semibold text-zinc-200 hover:text-white"
          >
            {tx("Dashboard", "控制台", "控制台")}
          </Link>
          <Link
            href="/"
            className="hidden sm:inline-flex min-h-[34px] items-center px-2.5 rounded-lg text-xs font-semibold text-zinc-300 hover:text-white"
          >
            &larr; {tx("Home", "首页", "首頁")}
          </Link>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-3 sm:p-6">
        {!unlocked ? (
          <div className="max-w-md mx-auto mt-6 sm:mt-10 bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#09090B] text-[#FF6600] grid place-items-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-black text-base text-[#09090B]">
                  {tx("Super Admin Control Panel", "超级管理员数据库控制台", "超級管理員資料庫控制台")}
                </h1>
                <p className="text-xs text-zinc-600">
                  {tx(
                    "Protected by ADMIN_EMAILS JWT or Master Admin Secret.",
                    "支持 ADMIN_EMAILS 超级管理员账号自动解锁或输入管理员密钥。",
                    "支援 ADMIN_EMAILS 超級管理員帳號自動解鎖或輸入管理員密鑰。"
                  )}
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold mb-1 text-[#09090B]">
                  {tx("Master Admin Secret", "超级管理员密钥", "超級管理員密鑰")}
                </label>
                <input
                  type="password"
                  autoComplete="off"
                  enterKeyHint="done"
                  value={adminSecret}
                  onChange={(e) => setAdminSecret(e.target.value)}
                  data-testid="admin-secret-input"
                  placeholder="Enter your Cloudflare ADMIN_SECRET"
                  className="w-full min-h-[48px] px-3.5 py-2.5 border border-[#E5E7EB] rounded-xl text-base sm:text-sm font-mono focus:border-[#FF6600] outline-none"
                  required
                />
                <p className="text-xs text-zinc-600 mt-1.5 leading-relaxed">
                  {tx(
                    "Held in browser memory only (never saved to localStorage/cookies). 5 wrong attempts trigger a 15-minute IP lockout.",
                    "密钥仅暂存于当前标签页内存中（绝不写入本地存储或 Cookie）。连续 5 次输错将自动锁定 15 分钟。",
                    "密鑰僅暫存於目前分頁記憶體中（絕不寫入本地儲存或 Cookie）。連續 5 次輸錯將自動鎖定 15 分鐘。"
                  )}
                </p>
              </div>
              {error && (
                <div
                  role="alert"
                  className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-2"
                >
                  <div>{error}</div>
                  {adminSecret.trim() && (
                    <button
                      type="button"
                      onClick={() => void loadOverview({ secret: adminSecret.trim(), mode: "secret" })}
                      className="min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-lg bg-rose-700 text-white font-bold"
                    >
                      {tx("Retry Verification", "重试验证", "重試驗證")}
                    </button>
                  )}
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                data-testid="admin-unlock-btn"
                className="w-full min-h-[48px] py-2.5 rounded-xl bg-[#FF6600] text-white text-sm font-bold hover:bg-[#E55A00] disabled:opacity-60"
              >
                {loading
                  ? tx("Verifying...", "验证中...", "驗證中...")
                  : tx("Unlock Super Admin Portal", "解锁超级管理后台", "解鎖超級管理後台")}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-5 sm:space-y-6">
            {/* Header + Tabs */}
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h1 className="text-lg sm:text-xl font-black text-[#09090B]">
                  {tx(
                    "Super Admin Database & Subscription Console",
                    "全平台公司、邮箱验证与 Gumroad 订阅总控台",
                    "全平台公司、信箱驗證與 Gumroad 訂閱總控台"
                  )}
                </h1>
                <p className="text-xs text-zinc-600 mt-0.5">
                  {tx(
                    "Inspect companies, force-verify accounts, override trial/seat limits, and monitor Gumroad webhooks.",
                    "管理客户账号、邮箱验证码状态、一键延长试用期/调整席位，并实时审计 Gumroad Webhook 事件。",
                    "管理客戶帳號、信箱驗證碼狀態、一鍵延長試用期/調整席位，並即時審計 Gumroad Webhook 事件。"
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  data-testid="admin-refresh-btn"
                  className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl sm:rounded-lg border border-[#E5E7EB] bg-white text-xs font-semibold hover:border-[#FF6600]"
                >
                  <RefreshCw className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${loading ? "animate-spin" : ""}`} />
                  {tx("Refresh", "刷新", "重新整理")}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="bg-rose-50 border border-rose-200 text-rose-900 rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 flex-wrap"
              >
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  className="min-h-[44px] sm:min-h-[32px] px-3 py-1.5 rounded-lg bg-rose-700 text-white font-bold"
                >
                  {tx("Retry", "重试", "重試")}
                </button>
              </div>
            )}

            {statusMsg && (
              <div className="bg-[#FFF3EB] border border-[#FFD5B8] text-[#09090B] rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-2">
                <span>{statusMsg}</span>
                <button
                  type="button"
                  onClick={() => setStatusMsg("")}
                  className="min-h-[44px] sm:min-h-[30px] px-2.5 text-zinc-600 hover:text-black text-xs font-bold shrink-0"
                >
                  {tx("Dismiss", "关闭", "關閉")}
                </button>
              </div>
            )}

            {/* Loading Skeletons when refreshing empty state */}
            {loading && orgs.length === 0 ? (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 animate-pulse">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div key={idx} className="bg-white border border-[#E5E7EB] rounded-xl p-4 h-24 space-y-3">
                    <div className="h-3 w-20 bg-zinc-200 rounded" />
                    <div className="h-7 w-12 bg-zinc-200 rounded" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
                  <div className="flex items-center justify-between text-[11px] font-bold text-zinc-600">
                    <span>COMPANIES</span>
                    <Building2 className="w-4 h-4 text-[#FF6600]" />
                  </div>
                  <div className="text-2xl font-black mt-1.5 tabular-nums">{orgs.length}</div>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
                  <div className="flex items-center justify-between text-[11px] font-bold text-zinc-600">
                    <span>ACTIVE SEATS</span>
                    <Users className="w-4 h-4 text-zinc-700" />
                  </div>
                  <div className="text-2xl font-black mt-1.5 tabular-nums">{totalMembers}</div>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
                  <div className="flex items-center justify-between text-[11px] font-bold text-zinc-600">
                    <span>PAID SEATS</span>
                    <CheckCircle2 className="w-4 h-4 text-[#22C55E]" />
                  </div>
                  <div className="text-2xl font-black mt-1.5 tabular-nums text-[#15803D]">
                    {totalPaidSeats}
                  </div>
                </div>
                <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
                  <div className="flex items-center justify-between text-[11px] font-bold text-zinc-600">
                    <span>PAIRED PCs</span>
                    <ShieldCheck className="w-4 h-4 text-[#FF6600]" />
                  </div>
                  <div className="text-2xl font-black mt-1.5 tabular-nums">{totalPaired}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("feedback")}
                  className="bg-white border border-[#E5E7EB] hover:border-[#FF6600] rounded-xl p-4 text-left transition-colors"
                >
                  <div className="flex items-center justify-between text-[11px] font-bold text-zinc-600">
                    <span>FEATURE REQUESTS</span>
                    <Lightbulb className="w-4 h-4 text-[#FF6600]" />
                  </div>
                  <div className="flex items-baseline gap-2 mt-1.5">
                    <span className="text-2xl font-black tabular-nums">{feedbackItems.length}</span>
                    {newFeedbackCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] text-[10px] font-mono font-bold">
                        {newFeedbackCount} NEW
                      </span>
                    )}
                  </div>
                </button>
                <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
                  <div className="flex items-center justify-between text-[11px] font-bold text-zinc-600">
                    <span>AUDIT LOGS</span>
                    <Activity className="w-4 h-4 text-[#818CF8]" />
                  </div>
                  <div className="text-2xl font-black mt-1.5 tabular-nums">{auditLogs.length}</div>
                </div>
              </div>
            )}

            {/* Section Tabs */}
            <div className="flex items-center gap-2 border-b border-[#E5E7EB] overflow-x-auto no-scrollbar">
              <button
                type="button"
                data-testid="admin-tab-companies"
                onClick={() => setActiveTab("companies")}
                className={`min-h-[44px] px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap transition-colors ${
                  activeTab === "companies"
                    ? "border-[#FF6600] text-[#09090B]"
                    : "border-transparent text-zinc-600 hover:text-[#09090B]"
                }`}
              >
                {tx("Companies, Usage & Subscriptions", "客户公司、活跃度与订阅", "客戶公司、活躍度與訂閱")} ({orgs.length})
              </button>
              <button
                type="button"
                data-testid="admin-tab-feedback"
                onClick={() => setActiveTab("feedback")}
                className={`min-h-[44px] px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
                  activeTab === "feedback"
                    ? "border-[#FF6600] text-[#09090B]"
                    : "border-transparent text-zinc-600 hover:text-[#09090B]"
                }`}
              >
                <span>
                  {tx("Feature Requests & Feedback", "客户功能建议与反馈", "客戶功能建議與回饋")} ({feedbackItems.length})
                </span>
                {newFeedbackCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#FF6600] text-white font-mono text-[10px]">
                    {newFeedbackCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                data-testid="admin-tab-licenses"
                onClick={() => setActiveTab("licenses")}
                className={`min-h-[44px] px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap transition-colors ${
                  activeTab === "licenses"
                    ? "border-[#FF6600] text-[#09090B]"
                    : "border-transparent text-zinc-600 hover:text-[#09090B]"
                }`}
              >
                {tx("License Keys (金鑰ID)", "订阅金鑰ID", "訂閱金鑰ID")} ({licenses.length})
              </button>
              <button
                type="button"
                data-testid="admin-tab-audit"
                onClick={() => setActiveTab("audit")}
                className={`min-h-[44px] px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap transition-colors ${
                  activeTab === "audit"
                    ? "border-[#FF6600] text-[#09090B]"
                    : "border-transparent text-zinc-600 hover:text-[#09090B]"
                }`}
              >
                {tx("Webhook & Auth Audit Log", "Webhook 与验证审计日志", "Webhook 與驗證審計日誌")} ({auditLogs.length})
              </button>
            </div>

            {/* TAB 1: COMPANIES & SUBSCRIPTIONS */}
            {activeTab === "companies" && (
              <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden shadow-xs">
                <div className="p-4 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-full sm:max-w-md min-w-0">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={orgSearch}
                      onChange={(e) => setOrgSearch(e.target.value)}
                      data-testid="admin-org-search"
                      placeholder={tx(
                        "Search company, ID, email, or Gumroad sub ID...",
                        "搜索公司名、ID、邮箱或 Gumroad 订阅号...",
                        "搜尋公司名、ID、信箱或 Gumroad 訂閱號..."
                      )}
                      className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs focus:border-[#FF6600] outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar sm:flex-wrap text-[11px] font-bold">
                    {(["all", "trial", "active", "past_due", "cancelled", "unverified"] as OrgFilter[]).map(
                      (f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setOrgFilter(f)}
                          className={`min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-0 px-3 py-1.5 rounded-xl sm:rounded-lg border capitalize whitespace-nowrap shrink-0 ${
                            orgFilter === f
                              ? "bg-[#09090B] text-white border-[#09090B]"
                              : "bg-white text-zinc-700 border-[#E5E7EB] hover:border-[#FF6600]"
                          }`}
                        >
                          {f.replace("_", " ")}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Mobile Card Stack (< md) */}
                <div className="md:hidden divide-y divide-[#E5E7EB]">
                  {filteredOrgs.length === 0 ? (
                    <div className="px-4 py-10 text-center text-xs text-zinc-600">
                      No workspaces match your current filter.
                    </div>
                  ) : (
                    filteredOrgs.map((o) => {
                      const draftSeats = seatDrafts[o.orgId] ?? String(o.license.maxSeats);
                      return (
                        <div key={o.orgId} className="p-4 space-y-3 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-[#09090B] truncate">{o.name}</div>
                              <div className="flex items-center gap-2 mt-0.5 text-[11px] font-mono flex-wrap">
                                <span className="font-bold text-[#FF6600]">ID: {o.inviteCode}</span>
                                <span className="text-zinc-500 truncate">{o.orgId}</span>
                              </div>
                              <div className="text-zinc-600 mt-1 truncate">{o.ownerEmail || "--"}</div>
                            </div>
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase border shrink-0 ${subStatusBadge(
                                o.license.subscriptionStatus
                              )}`}
                            >
                              {o.license.subscriptionStatus.replace("_", " ")}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 bg-[#F8F9FC] border border-[#E5E7EB] rounded-xl p-3">
                            <div>
                              <div className="text-[10px] font-bold uppercase text-zinc-600">Verification</div>
                              <div className="font-bold mt-0.5 text-[#09090B]">
                                {o.emailVerified ? "Verified" : "Unverified"}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] font-bold uppercase text-zinc-600">Trial Ends</div>
                              <div className="font-mono font-bold mt-0.5 tabular-nums text-[#09090B]">
                                {formatShortDate(o.license.trialEndsAt)}
                              </div>
                            </div>
                            <div className="col-span-2 font-mono text-[11px] text-zinc-700 tabular-nums">
                              <strong>{o.memberCount}</strong> users · <strong>{o.pairedDeviceCount}</strong> paired ·{" "}
                              <span className="text-[#15803D] font-bold">{o.license.paidSeats} paid</span>
                            </div>
                            <div className="col-span-2 pt-1.5 border-t border-[#E5E7EB] text-[11px] text-zinc-600 space-y-0.5 font-mono">
                              <div>
                                Login: <strong>{formatRelativeAgo(o.usageStats?.lastLoginAt)}</strong> (
                                {o.usageStats?.loginCount ?? 0}x) · Web:{" "}
                                <strong>{formatRelativeAgo(o.usageStats?.lastDashboardSyncAt)}</strong>
                              </div>
                              <div>
                                Agent PC: <strong>{formatRelativeAgo(o.usageStats?.lastAgentSyncAt)}</strong> (
                                {o.usageStats?.agentSyncCount ?? 0} syncs)
                              </div>
                              <div className="truncate">
                                {o.scheduleSummary || "09:00–18:00"} · {o.customRulesCount ?? 0} custom rules
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <select
                              aria-label={`Plan for ${o.name}`}
                              value={o.license.plan}
                              onChange={(e) =>
                                void updateOrgSubscription(o.orgId, {
                                  plan: e.target.value as "free" | "pro" | "enterprise",
                                })
                              }
                              className="min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl bg-white text-base font-bold uppercase"
                            >
                              <option value="free">Plan: Free</option>
                              <option value="pro">Plan: Pro</option>
                              <option value="enterprise">Plan: Enterprise</option>
                            </select>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                inputMode="numeric"
                                min={1}
                                max={10000}
                                aria-label={`Seat limit for ${o.name}`}
                                value={draftSeats}
                                onChange={(e) =>
                                  setSeatDrafts((prev) => ({ ...prev, [o.orgId]: e.target.value }))
                                }
                                className="w-full min-w-0 min-h-[44px] px-3 py-2 border border-[#E5E7EB] rounded-xl text-base font-mono tabular-nums"
                              />
                              <button
                                type="button"
                                disabled={busyActionId === `${o.orgId}:sub`}
                                onClick={() =>
                                  void updateOrgSubscription(o.orgId, {
                                    maxSeats: Math.max(1, Number(draftSeats || o.license.maxSeats)),
                                  })
                                }
                                className="min-h-[44px] px-3 rounded-xl bg-[#09090B] text-white text-xs font-bold shrink-0"
                              >
                                Set
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={busyActionId === `${o.orgId}:force_verify`}
                              onClick={() => void runOrgAction(o.orgId, "force_verify")}
                              className="min-h-[44px] px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white font-semibold"
                            >
                              Force Verify
                            </button>
                            <button
                              type="button"
                              disabled={busyActionId === `${o.orgId}:resend_otp`}
                              onClick={() => void runOrgAction(o.orgId, "resend_otp")}
                              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white font-semibold"
                            >
                              <Mail className="w-3.5 h-3.5" /> Resend OTP
                            </button>
                          </div>

                          <div className="grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              disabled={busyActionId === `${o.orgId}:extend_trial`}
                              onClick={() => void runOrgAction(o.orgId, "extend_trial", 7)}
                              className="min-h-[44px] inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-amber-300 bg-[#FEF3C7] text-[#92400E] font-bold"
                            >
                              <CalendarPlus className="w-3.5 h-3.5 shrink-0" /> +7d
                            </button>
                            <button
                              type="button"
                              disabled={busyActionId === `${o.orgId}:grant_access`}
                              onClick={() => void runOrgAction(o.orgId, "grant_access")}
                              className="min-h-[44px] inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-emerald-300 bg-[#DCFCE7] text-[#15803D] font-bold"
                            >
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> Grant
                            </button>
                            <button
                              type="button"
                              disabled={busyActionId === `${o.orgId}:revoke_access`}
                              onClick={() => void runOrgAction(o.orgId, "revoke_access")}
                              className="min-h-[44px] inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-xl border border-rose-200 bg-[#FEE2E2] text-[#B91C1C] font-bold"
                            >
                              <Ban className="w-3.5 h-3.5 shrink-0" /> Revoke
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Desktop Table (md+) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8F9FC] uppercase text-[11px] text-zinc-500 border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-4 py-3">Company / Workspace</th>
                        <th className="px-4 py-3">Owner &amp; Verification</th>
                        <th className="px-4 py-3">Usage &amp; Activity</th>
                        <th className="px-4 py-3">Subscription &amp; Trial</th>
                        <th className="px-4 py-3">Seats / Override</th>
                        <th className="px-4 py-3 text-right">1-Click Admin Overrides</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {filteredOrgs.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-10 text-center text-zinc-500">
                            No workspaces match your current filter.
                          </td>
                        </tr>
                      ) : (
                        filteredOrgs.map((o) => {
                          const draftSeats = seatDrafts[o.orgId] ?? String(o.license.maxSeats);
                          return (
                            <tr key={o.orgId} className="hover:bg-[#F8F9FC]/60 align-top">
                              <td className="px-4 py-3.5">
                                <div className="font-bold text-[#09090B]">{o.name}</div>
                                <div className="flex items-center gap-2 mt-0.5 text-[11px] font-mono">
                                  <span className="font-bold text-[#FF6600]">{o.inviteCode}</span>
                                  <span className="text-zinc-400">{o.orgId}</span>
                                </div>
                                <div className="text-[11px] text-zinc-400 mt-1 tabular-nums">
                                  Created {formatShortDate(o.createdAt)} · Step {o.onboardingStep}/4
                                </div>
                              </td>

                              <td className="px-4 py-3.5">
                                <div className="font-medium text-zinc-800">{o.ownerEmail || "--"}</div>
                                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                      o.emailVerified
                                        ? "bg-[#DCFCE7] text-[#15803D] border-emerald-200"
                                        : "bg-[#FEF3C7] text-[#92400E] border-amber-200"
                                    }`}
                                  >
                                    {o.emailVerified ? (
                                      <CheckCircle2 className="w-3 h-3" />
                                    ) : (
                                      <ShieldAlert className="w-3 h-3" />
                                    )}
                                    {o.emailVerified ? "Verified" : "Unverified"}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={busyActionId === `${o.orgId}:force_verify`}
                                    onClick={() => void runOrgAction(o.orgId, "force_verify")}
                                    className="px-2 py-0.5 rounded border border-[#E5E7EB] bg-white hover:border-[#FF6600] text-[10px] font-semibold"
                                  >
                                    Force Verify
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyActionId === `${o.orgId}:resend_otp`}
                                    onClick={() => void runOrgAction(o.orgId, "resend_otp")}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#E5E7EB] bg-white hover:border-[#FF6600] text-[10px] font-semibold"
                                  >
                                    <Mail className="w-2.5 h-2.5" /> Resend OTP
                                  </button>
                                </div>
                              </td>

                              <td className="px-4 py-3.5 space-y-1 font-mono text-[11px] tabular-nums">
                                <div className="text-zinc-800">
                                  Web Active:{" "}
                                  <strong className="text-[#09090B]">
                                    {formatRelativeAgo(
                                      o.usageStats?.lastDashboardSyncAt || o.usageStats?.lastLoginAt
                                    )}
                                  </strong>{" "}
                                  <span className="text-zinc-500">({o.usageStats?.loginCount ?? 0} logins)</span>
                                </div>
                                <div className="text-zinc-700">
                                  PC Agent:{" "}
                                  <strong className="text-[#15803D]">
                                    {formatRelativeAgo(o.usageStats?.lastAgentSyncAt)}
                                  </strong>{" "}
                                  <span className="text-zinc-500">
                                    ({o.usageStats?.agentSyncCount ?? 0} syncs)
                                  </span>
                                </div>
                                <div className="text-[10px] text-zinc-500 font-sans truncate max-w-[230px]">
                                  {o.scheduleSummary || "Standard Shift"} ·{" "}
                                  <strong>{o.customRulesCount ?? 0}</strong> custom rules
                                  {(o.feedbackCount ?? 0) > 0 ? ` · 💡 ${o.feedbackCount} req` : ""}
                                </div>
                              </td>

                              <td className="px-4 py-3.5 space-y-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${subStatusBadge(
                                      o.license.subscriptionStatus
                                    )}`}
                                  >
                                    {o.license.subscriptionStatus.replace("_", " ")}
                                  </span>
                                  <select
                                    aria-label={`Plan for ${o.name}`}
                                    value={o.license.plan}
                                    onChange={(e) =>
                                      void updateOrgSubscription(o.orgId, {
                                        plan: e.target.value as "free" | "pro" | "enterprise",
                                      })
                                    }
                                    className="px-1.5 py-0.5 border border-[#E5E7EB] rounded bg-white text-[11px] font-bold uppercase"
                                  >
                                    <option value="free">free</option>
                                    <option value="pro">pro</option>
                                    <option value="enterprise">enterprise</option>
                                  </select>
                                </div>
                                <div className="text-[11px] text-zinc-500 tabular-nums">
                                  Trial Ends: <strong className="text-zinc-800">{formatShortDate(o.license.trialEndsAt)}</strong>
                                </div>
                                <div className="text-[11px] text-zinc-500 font-mono truncate max-w-[200px]">
                                  Gumroad: {o.license.gumroadSubscriptionId || o.license.keyId || "--"}
                                </div>
                              </td>

                              <td className="px-4 py-3.5 space-y-1.5">
                                <div className="text-[11px] font-mono tabular-nums text-zinc-700">
                                  <strong>{o.memberCount}</strong> users · <strong>{o.pairedDeviceCount}</strong> paired ·{" "}
                                  <span className="text-[#15803D] font-bold">{o.license.paidSeats} paid</span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    min={1}
                                    max={10000}
                                    aria-label={`Seat limit for ${o.name}`}
                                    value={draftSeats}
                                    onChange={(e) =>
                                      setSeatDrafts((prev) => ({ ...prev, [o.orgId]: e.target.value }))
                                    }
                                    className="w-16 px-2 py-1 border border-[#E5E7EB] rounded text-[11px] font-mono tabular-nums"
                                  />
                                  <button
                                    type="button"
                                    disabled={busyActionId === `${o.orgId}:sub`}
                                    onClick={() =>
                                      void updateOrgSubscription(o.orgId, {
                                        maxSeats: Math.max(1, Number(draftSeats || o.license.maxSeats)),
                                      })
                                    }
                                    className="px-2 py-1 rounded bg-[#09090B] text-white text-[10px] font-bold hover:bg-zinc-800"
                                  >
                                    Set Limit
                                  </button>
                                </div>
                              </td>

                              <td className="px-4 py-3.5 text-right">
                                <div className="inline-flex flex-wrap justify-end gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busyActionId === `${o.orgId}:extend_trial`}
                                    onClick={() => void runOrgAction(o.orgId, "extend_trial", 7)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-[#FEF3C7] text-[#92400E] text-[11px] font-bold hover:bg-amber-200"
                                  >
                                    <CalendarPlus className="w-3 h-3" /> +7d Trial
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyActionId === `${o.orgId}:grant_access`}
                                    onClick={() => void runOrgAction(o.orgId, "grant_access")}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-[#DCFCE7] text-[#15803D] text-[11px] font-bold hover:bg-emerald-200"
                                  >
                                    <ShieldCheck className="w-3 h-3" /> Grant
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyActionId === `${o.orgId}:revoke_access`}
                                    onClick={() => void runOrgAction(o.orgId, "revoke_access")}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-[#FEE2E2] text-[#B91C1C] text-[11px] font-bold hover:bg-rose-200"
                                  >
                                    <Ban className="w-3 h-3" /> Revoke
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB 1.5: BUSINESS OWNER FEATURE REQUESTS & PRODUCT FEEDBACK */}
            {activeTab === "feedback" && (
              <div
                data-testid="admin-feedback-panel"
                className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden shadow-xs"
              >
                <div className="p-4 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-full sm:max-w-md min-w-0">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={feedbackSearch}
                      onChange={(e) => setFeedbackSearch(e.target.value)}
                      data-testid="admin-feedback-search"
                      placeholder={tx(
                        "Search feature requests by company, email, or keyword...",
                        "按公司名、客户邮箱或需求关键词搜索...",
                        "按公司名、客戶信箱或需求關鍵字搜尋..."
                      )}
                      className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs focus:border-[#FF6600] outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px] font-bold">
                    {(["all", "new", "planned", "in_progress", "shipped", "archived"] as FeedbackFilter[]).map(
                      (st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setFeedbackFilter(st)}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg border uppercase whitespace-nowrap shrink-0 ${
                            feedbackFilter === st
                              ? "bg-[#09090B] text-white border-[#09090B]"
                              : "bg-white text-zinc-700 border-[#E5E7EB] hover:border-[#FF6600]"
                          }`}
                        >
                          {st.replace("_", " ")}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {filteredFeedback.length === 0 ? (
                  <div className="p-10 text-center text-xs text-zinc-500 space-y-1">
                    <MessageSquareText className="w-6 h-6 text-zinc-400 mx-auto mb-1" />
                    <div className="font-bold text-[#09090B]">
                      {tx("No feature requests match this filter", "当前筛选条件下暂无功能需求记录", "目前篩選條件下尚無功能需求紀錄")}
                    </div>
                    <div>
                      {tx(
                        "Requests submitted by business owners in the dashboard chatbox appear here automatically.",
                        "企业主在控制台聊天通知框提交的功能建议会实时汇总在此处。",
                        "企業主於控制台聊天通知框提交的功能建議會即時彙總於此處。"
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-[#E5E7EB]">
                    {filteredFeedback.map((fb) => {
                      const draftStatus = fbStatusDrafts[fb.id] ?? fb.status;
                      const draftNote = fbNoteDrafts[fb.id] ?? fb.adminReply ?? "";
                      const prioBadge =
                        fb.priority === "critical"
                          ? "bg-[#FEE2E2] text-[#B91C1C]"
                          : fb.priority === "important"
                            ? "bg-[#FEF3C7] text-[#92400E]"
                            : "bg-zinc-100 text-zinc-700";
                      return (
                        <div key={fb.id} className="p-4 sm:p-5 space-y-3 text-xs">
                          <div className="flex items-start justify-between gap-3 flex-wrap">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-black text-sm text-[#09090B]">{fb.orgName}</span>
                                <span className="px-2 py-0.5 rounded bg-[#FFF3EB] text-[#FF6600] font-mono text-[10px] font-bold uppercase">
                                  {fb.category.replace("_", " ")}
                                </span>
                                <span className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${prioBadge}`}>
                                  {fb.priority}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 font-mono text-[10px]">
                                  {fb.plan.toUpperCase()} · {fb.memberCount} seats · {fb.lang}
                                </span>
                              </div>
                              <div className="text-[11px] text-zinc-500 font-mono">
                                {fb.authorName} ({fb.authorEmail || fb.authorRole}) · Org {fb.orgId}
                                {fb.pagePath ? ` · from ${fb.pagePath}` : ""} · {formatDateTime(fb.createdAt)}
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={busyActionId === `fb-del:${fb.id}`}
                              onClick={() => void deleteAdminFeedback(fb.id)}
                              className="p-2 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50"
                              title="Delete feedback"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="p-3.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#09090B] whitespace-pre-wrap leading-relaxed">
                            {fb.message}
                          </div>

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <select
                              aria-label={`Status for ${fb.id}`}
                              value={draftStatus}
                              onChange={(e) =>
                                setFbStatusDrafts((prev) => ({
                                  ...prev,
                                  [fb.id]: e.target.value as FeedbackStatus,
                                }))
                              }
                              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-white font-bold uppercase text-xs"
                            >
                              <option value="new">Status: NEW</option>
                              <option value="planned">Status: PLANNED</option>
                              <option value="in_progress">Status: IN PROGRESS</option>
                              <option value="shipped">Status: SHIPPED</option>
                              <option value="archived">Status: ARCHIVED</option>
                            </select>

                            <input
                              type="text"
                              value={draftNote}
                              onChange={(e) =>
                                setFbNoteDrafts((prev) => ({ ...prev, [fb.id]: e.target.value }))
                              }
                              placeholder={tx(
                                "Write developer reply visible to business owner in their chatbox...",
                                "输入给该企业主的回复（客户在控制台通知框可直接看到进展）...",
                                "輸入給該企業主的回覆（客戶於控制台通知框可直接看到進展）..."
                              )}
                              className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-white text-xs"
                            />

                            <button
                              type="button"
                              disabled={busyActionId === `fb:${fb.id}`}
                              onClick={() => void saveAdminFeedbackUpdate(fb)}
                              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#FF6600] text-white font-bold text-xs hover:bg-[#E55A00] inline-flex items-center justify-center gap-1.5 shrink-0"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>{tx("Save & Reply", "保存并回复", "儲存並回覆")}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: LICENSE KEYS */}
            {activeTab === "licenses" && (
              <div className="bg-white border border-[#E5E7EB] rounded-xl p-4 sm:p-5 space-y-4">
                <h2 className="font-bold text-sm text-[#09090B] flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#FF6600]" />
                  {tx("Generate Gumroad / Client License Key (金鑰ID)", "生成订阅金鑰ID", "產生訂閱金鑰ID")}
                </h2>
                <form onSubmit={(e) => void createLicenseKey(e)} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs">
                  <input
                    type="text"
                    autoCapitalize="characters"
                    value={customKey}
                    onChange={(e) => setCustomKey(e.target.value.toUpperCase())}
                    placeholder="Custom Key (optional)"
                    aria-label="Custom License Key"
                    className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs font-mono uppercase sm:col-span-2"
                  />
                  <select
                    aria-label="License Plan Tier"
                    value={newPlan}
                    onChange={(e) => setNewPlan(e.target.value as "free" | "pro" | "enterprise")}
                    className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs bg-white"
                  >
                    <option value="pro">Pro</option>
                    <option value="enterprise">Enterprise</option>
                    <option value="free">Free</option>
                  </select>
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="Maximum Seats"
                    value={newSeats}
                    onChange={(e) => setNewSeats(e.target.value)}
                    placeholder="Max Seats"
                    className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs tabular-nums"
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="Valid Days"
                    value={newDays}
                    onChange={(e) => setNewDays(e.target.value)}
                    placeholder="Days (365)"
                    className="min-h-[44px] sm:min-h-[38px] px-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs tabular-nums"
                  />
                  <button
                    type="submit"
                    data-testid="generate-license-btn"
                    className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl sm:rounded-lg bg-[#FF6600] text-white font-bold hover:bg-[#E55A00]"
                  >
                    <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> Issue Key
                  </button>
                </form>

                {licenses.length > 0 && (
                  <>
                    {/* Mobile License Cards (< md) */}
                    <div className="md:hidden divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-xl">
                      {licenses.map((l) => (
                        <div key={l.keyId} className="p-4 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-[#09090B] break-all">{l.keyId}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                                l.status === "active"
                                  ? "bg-[#DCFCE7] text-[#15803D]"
                                  : l.status === "revoked"
                                    ? "bg-[#FEE2E2] text-[#B91C1C]"
                                    : "bg-zinc-100 text-zinc-700"
                              }`}
                            >
                              {l.status}
                            </span>
                          </div>
                          <div className="text-zinc-600 tabular-nums">
                            <strong className="uppercase">{l.plan}</strong> · {l.maxSeats} seats ·{" "}
                            {l.assignedOrgName || "Unassigned"}
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(l.keyId);
                                setCopiedKey(l.keyId);
                                setTimeout(() => setCopiedKey(""), 1500);
                              }}
                              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] font-semibold"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              {copiedKey === l.keyId ? "Copied" : "Copy Key"}
                            </button>
                            {l.status !== "revoked" && (
                              <button
                                type="button"
                                onClick={() => void revokeLicense(l.keyId)}
                                aria-label={`Revoke license ${l.keyId}`}
                                className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-rose-200 text-rose-600 inline-flex items-center justify-center"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Desktop License Table (md+) */}
                    <div className="hidden md:block overflow-x-auto border border-[#E5E7EB] rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F8F9FC] uppercase text-zinc-600 border-b border-[#E5E7EB]">
                          <tr>
                            <th className="px-4 py-2.5">License Key (金鑰ID)</th>
                            <th className="px-4 py-2.5">Plan / Seats</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="px-4 py-2.5">Bound Company</th>
                            <th className="px-4 py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E7EB]">
                          {licenses.map((l) => (
                            <tr key={l.keyId}>
                              <td className="px-4 py-2.5 font-mono font-bold text-[#09090B]">{l.keyId}</td>
                              <td className="px-4 py-2.5 uppercase tabular-nums">
                                {l.plan} · {l.maxSeats} seats
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                    l.status === "active"
                                      ? "bg-[#DCFCE7] text-[#15803D]"
                                      : l.status === "revoked"
                                        ? "bg-[#FEE2E2] text-[#B91C1C]"
                                        : "bg-zinc-100 text-zinc-700"
                                  }`}
                                >
                                  {l.status}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 text-zinc-600">{l.assignedOrgName || "--"}</td>
                              <td className="px-4 py-2.5 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(l.keyId);
                                      setCopiedKey(l.keyId);
                                      setTimeout(() => setCopiedKey(""), 1500);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] hover:border-[#FF6600]"
                                  >
                                    <Copy className="w-3 h-3" />
                                    {copiedKey === l.keyId ? "Copied" : "Copy"}
                                  </button>
                                  {l.status !== "revoked" && (
                                    <button
                                      type="button"
                                      onClick={() => void revokeLicense(l.keyId)}
                                      aria-label={`Revoke license ${l.keyId}`}
                                      className="p-2 rounded-lg text-zinc-500 hover:text-rose-600 hover:bg-rose-50"
                                      title="Revoke"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 3: WEBHOOK & AUTH AUDIT LOG */}
            {activeTab === "audit" && (
              <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden shadow-xs">
                <div className="p-4 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-full sm:max-w-md min-w-0">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      data-testid="admin-audit-search"
                      placeholder="Filter audit events by email, orgId, or webhook type..."
                      className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 border border-[#E5E7EB] rounded-xl sm:rounded-lg text-base sm:text-xs focus:border-[#FF6600] outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar text-[11px] font-bold">
                    {(["all", "gumroad", "auth", "admin"] as AuditFilter[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setAuditFilter(c)}
                        className={`min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-0 px-3 py-1.5 rounded-xl sm:rounded-lg border uppercase whitespace-nowrap shrink-0 ${
                          auditFilter === c
                            ? "bg-[#09090B] text-white border-[#09090B]"
                            : "bg-white text-zinc-700 border-[#E5E7EB] hover:border-[#FF6600]"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Mobile Audit Card Stack (< md) */}
                <div className="md:hidden divide-y divide-[#E5E7EB]">
                  {filteredAudit.length === 0 ? (
                    <div className="px-4 py-10 text-center text-xs text-zinc-600">
                      No audit events logged yet.
                    </div>
                  ) : (
                    filteredAudit.map((ev) => (
                      <div key={ev.id} className="p-4 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              ev.category === "gumroad"
                                ? "bg-[#FFF3EB] text-[#FF6600]"
                                : ev.category === "auth"
                                  ? "bg-[#E0E7FF] text-[#4338CA]"
                                  : "bg-zinc-100 text-zinc-700"
                            }`}
                          >
                            {ev.category}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-600 tabular-nums">
                            {formatDateTime(ev.ts)}
                          </span>
                        </div>
                        <div className="font-mono font-bold text-[#09090B] break-all">{ev.event}</div>
                        <div className="font-mono text-[11px] text-zinc-600 break-all">
                          {ev.email || ev.orgId || "--"}
                        </div>
                        <div className="text-zinc-700 leading-relaxed">{ev.summary}</div>
                      </div>
                    ))
                  )}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8F9FC] uppercase text-[11px] text-zinc-500 border-b border-[#E5E7EB]">
                      <tr>
                        <th className="px-4 py-3">Timestamp</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3">Event</th>
                        <th className="px-4 py-3">Target</th>
                        <th className="px-4 py-3">Summary</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {filteredAudit.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center text-zinc-500">
                            No audit events logged yet.
                          </td>
                        </tr>
                      ) : (
                        filteredAudit.map((ev) => (
                          <tr key={ev.id} className="hover:bg-[#F8F9FC]/60">
                            <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500 tabular-nums whitespace-nowrap">
                              {formatDateTime(ev.ts)}
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  ev.category === "gumroad"
                                    ? "bg-[#FFF3EB] text-[#FF6600]"
                                    : ev.category === "auth"
                                      ? "bg-[#E0E7FF] text-[#4338CA]"
                                      : "bg-zinc-100 text-zinc-700"
                                }`}
                              >
                                {ev.category}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 font-mono font-bold text-[#09090B]">
                              {ev.event}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-600">
                              {ev.email || ev.orgId || "--"}
                            </td>
                            <td className="px-4 py-2.5 text-zinc-700">{ev.summary}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
