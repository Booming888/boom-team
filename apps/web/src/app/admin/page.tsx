"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Building2,
  Copy,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";

const SIGNALING_URL =
  process.env.NEXT_PUBLIC_SIGNALING_URL ||
  "https://pulselite-signaling.bentleyhsh88.workers.dev";

interface AdminOrgSummary {
  orgId: string;
  name: string;
  inviteCode: string;
  setupCompleted: boolean;
  rulesVersion: number;
  rulesCount: number;
  memberCount: number;
  pairedDeviceCount: number;
  ownerEmail: string;
  license: {
    keyId: string;
    plan: "free" | "pro" | "enterprise";
    status: "active" | "suspended";
    maxSeats: number;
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

export default function MasterAdminPage() {
  const { tx } = useI18n();
  const [adminSecret, setAdminSecret] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  const [orgs, setOrgs] = useState<AdminOrgSummary[]>([]);
  const [licenses, setLicenses] = useState<IssuedLicense[]>([]);

  // New License Key generator state
  const [customKey, setCustomKey] = useState("");
  const [newPlan, setNewPlan] = useState<"free" | "pro" | "enterprise">("pro");
  const [newSeats, setNewSeats] = useState("25");
  const [newDays, setNewDays] = useState("365");
  const [newNote, setNewNote] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  async function loadOverview(secret: string) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${SIGNALING_URL.replace(/\/$/, "")}/api/admin/overview`, {
        headers: { "X-Admin-Secret": secret },
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        organizations?: AdminOrgSummary[];
        licenses?: IssuedLicense[];
      };
      if (!res.ok || !json.ok) {
        setError(json.error || "Invalid Master Admin Key");
        return;
      }
      setOrgs(json.organizations ?? []);
      setLicenses(json.licenses ?? []);
      setUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    await loadOverview(adminSecret.trim());
  }

  async function createLicenseKey(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg("");
    const res = await fetch(`${SIGNALING_URL.replace(/\/$/, "")}/api/admin/licenses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Secret": adminSecret.trim(),
      },
      body: JSON.stringify({
        keyId: customKey.trim().toUpperCase() || undefined,
        plan: newPlan,
        maxSeats: Number(newSeats || 25),
        daysValid: Number(newDays || 0) || null,
        note: newNote.trim(),
      }),
    });
    const json = (await res.json()) as { ok?: boolean; license?: IssuedLicense; error?: string };
    if (!res.ok || !json.ok || !json.license) {
      setStatusMsg(json.error || "Failed to issue key");
      return;
    }
    setCustomKey("");
    setNewNote("");
    setStatusMsg(`Issued Key (金鑰ID): ${json.license.keyId}`);
    await loadOverview(adminSecret.trim());
  }

  async function revokeLicense(keyId: string) {
    await fetch(
      `${SIGNALING_URL.replace(/\/$/, "")}/api/admin/licenses?keyId=${encodeURIComponent(keyId)}`,
      {
        method: "DELETE",
        headers: { "X-Admin-Secret": adminSecret.trim() },
      }
    );
    setStatusMsg(`Revoked ${keyId}`);
    await loadOverview(adminSecret.trim());
  }

  async function updateOrgPlan(
    orgId: string,
    patch: { plan?: "free" | "pro" | "enterprise"; status?: "active" | "suspended" }
  ) {
    await fetch(`${SIGNALING_URL.replace(/\/$/, "")}/api/admin/org-subscription`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "X-Admin-Secret": adminSecret.trim(),
      },
      body: JSON.stringify({ orgId, ...patch }),
    });
    setStatusMsg(`Updated subscription for ${orgId}`);
    await loadOverview(adminSecret.trim());
  }

  const totalMembers = orgs.reduce((a, o) => a + o.memberCount, 0);
  const totalPaired = orgs.reduce((a, o) => a + o.pairedDeviceCount, 0);

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#09090B]">
      <header className="h-16 bg-[#09090B] text-white border-b-2 border-[#FF6600] px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#FF6600] text-white grid place-items-center font-black text-xs">
              BT
            </div>
            <span className="font-extrabold text-sm">BOOM TEAM</span>
          </Link>
          <span className="px-2 py-0.5 rounded bg-zinc-800 text-[#FF6600] text-[11px] font-mono font-bold">
            MASTER ADMIN CONSOLE
          </span>
        </div>
        <div className="flex items-center gap-3">
          <LanguageSwitcher dark />
          <Link href="/" className="text-xs text-zinc-300 hover:text-white">
            &larr; {tx("Home", "返回首页", "返回首頁")}
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6">
        {!unlocked ? (
          <div className="max-w-md mx-auto mt-12 bg-white border border-[#E4E4E7] rounded-2xl p-6 space-y-4 shadow-sm">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-[#09090B] text-[#FF6600] grid place-items-center">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-black text-base text-[#09090B]">
                  {tx("Developer Master Admin Login", "开发者总后台登录", "開發者總後台登入")}
                </h1>
                <p className="text-xs text-zinc-500">
                  {tx(
                    "Manage all client companies, usage seats, and Gumroad subscription keys (金鑰ID).",
                    "管理所有注册公司用量、订阅状态与 Gumroad 金鑰ID 授权。",
                    "管理所有註冊公司用量、訂閱狀態與 Gumroad 金鑰ID 授權。"
                  )}
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleUnlock(e)} className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">
                  {tx("Master Admin Secret", "管理员密钥", "管理員密鑰")}
                </label>
                <input
                  type="password"
                  value={adminSecret}
                  onChange={(e) => setAdminSecret(e.target.value)}
                  data-testid="admin-secret-input"
                  placeholder="Enter ADMIN_SECRET"
                  className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm font-mono"
                  required
                />
              </div>
              {error && (
                <div className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                data-testid="admin-unlock-btn"
                className="w-full py-2.5 rounded-lg bg-[#FF6600] text-white text-sm font-bold hover:bg-[#E55A00]"
              >
                {loading ? "Verifying..." : tx("Open Master Admin", "解锁管理后台", "解鎖管理後台")}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h1 className="text-xl font-black text-[#09090B]">
                  {tx("Platform Companies & Subscription Keys (金鑰ID)", "全平台客户公司用量与金鑰ID 订阅管理", "全平台客戶公司用量與金鑰ID 訂閱管理")}
                </h1>
                <p className="text-xs text-zinc-500">
                  {tx(
                    "Track active companies, paired seats, and issue Gumroad subscription keys.",
                    "实时查看所有开通企业、已配对电脑数量，并生成或吊销订阅金鑰ID。",
                    "即時查看所有開通企業、已配對電腦數，並生成或撤銷訂閱金鑰ID。"
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadOverview(adminSecret.trim())}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-semibold hover:border-[#FF6600]"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            {statusMsg && (
              <div className="bg-[#FFF3EB] border border-[#FFD5B8] text-[#09090B] rounded-xl px-4 py-2.5 text-xs font-semibold">
                {statusMsg}
              </div>
            )}

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
                <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500">
                  <span>COMPANIES</span>
                  <Building2 className="w-4 h-4 text-[#FF6600]" />
                </div>
                <div className="text-2xl font-black mt-2 tabular-nums">{orgs.length}</div>
              </div>
              <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
                <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500">
                  <span>REGISTERED SEATS</span>
                  <Users className="w-4 h-4 text-zinc-700" />
                </div>
                <div className="text-2xl font-black mt-2 tabular-nums">{totalMembers}</div>
              </div>
              <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
                <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500">
                  <span>PAIRED COMPUTERS</span>
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="text-2xl font-black mt-2 tabular-nums">{totalPaired}</div>
              </div>
              <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
                <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500">
                  <span>ISSUED KEYS (金鑰ID)</span>
                  <KeyRound className="w-4 h-4 text-[#FF6600]" />
                </div>
                <div className="text-2xl font-black mt-2 tabular-nums">{licenses.length}</div>
              </div>
            </div>

            {/* Issue New License Key (金鑰ID) */}
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-5 space-y-4">
              <h2 className="font-bold text-sm text-[#09090B] flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#FF6600]" />
                {tx("Generate Gumroad / Client License Key (金鑰ID)", "生成订阅金鑰ID", "產生訂閱金鑰ID")}
              </h2>
              <form onSubmit={(e) => void createLicenseKey(e)} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs">
                <input
                  type="text"
                  value={customKey}
                  onChange={(e) => setCustomKey(e.target.value.toUpperCase())}
                  placeholder="Custom Key (optional)"
                  className="px-3 py-2 border border-[#E4E4E7] rounded-lg font-mono uppercase sm:col-span-2"
                />
                <select
                  value={newPlan}
                  onChange={(e) => setNewPlan(e.target.value as "free" | "pro" | "enterprise")}
                  className="px-3 py-2 border border-[#E4E4E7] rounded-lg"
                >
                  <option value="pro">Pro</option>
                  <option value="enterprise">Enterprise</option>
                  <option value="free">Free</option>
                </select>
                <input
                  type="number"
                  value={newSeats}
                  onChange={(e) => setNewSeats(e.target.value)}
                  placeholder="Max Seats"
                  className="px-3 py-2 border border-[#E4E4E7] rounded-lg"
                />
                <input
                  type="number"
                  value={newDays}
                  onChange={(e) => setNewDays(e.target.value)}
                  placeholder="Days (365)"
                  className="px-3 py-2 border border-[#E4E4E7] rounded-lg"
                />
                <button
                  type="submit"
                  data-testid="generate-license-btn"
                  className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-lg bg-[#FF6600] text-white font-bold hover:bg-[#E55A00]"
                >
                  <Plus className="w-3.5 h-3.5" /> Issue Key
                </button>
              </form>

              {licenses.length > 0 && (
                <div className="overflow-x-auto border border-[#E4E4E7] rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#FAFAFA] uppercase text-zinc-500 border-b border-[#E4E4E7]">
                      <tr>
                        <th className="px-4 py-2.5">License Key (金鑰ID)</th>
                        <th className="px-4 py-2.5">Plan / Seats</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">Bound Company</th>
                        <th className="px-4 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E7]">
                      {licenses.map((l) => (
                        <tr key={l.keyId}>
                          <td className="px-4 py-2.5 font-mono font-bold text-[#09090B]">{l.keyId}</td>
                          <td className="px-4 py-2.5 uppercase">
                            {l.plan} · {l.maxSeats} seats
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                l.status === "active"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : l.status === "revoked"
                                    ? "bg-rose-50 text-rose-700"
                                    : "bg-zinc-100 text-zinc-700"
                              }`}
                            >
                              {l.status}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-zinc-600">{l.assignedOrgName || "--"}</td>
                          <td className="px-4 py-2.5 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(l.keyId);
                                setCopiedKey(l.keyId);
                                setTimeout(() => setCopiedKey(""), 1500);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E4E4E7] hover:border-[#FF6600]"
                            >
                              <Copy className="w-3 h-3" />
                              {copiedKey === l.keyId ? "Copied" : "Copy"}
                            </button>
                            {l.status !== "revoked" && (
                              <button
                                type="button"
                                onClick={() => void revokeLicense(l.keyId)}
                                className="p-1 text-zinc-400 hover:text-rose-600"
                                title="Revoke"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Companies Usage Table */}
            <div className="bg-white border border-[#E4E4E7] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E4E4E7] font-bold text-sm text-[#09090B]">
                Registered Companies &amp; Seat Usage ({orgs.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFAFA] uppercase text-zinc-500 border-b border-[#E4E4E7]">
                    <tr>
                      <th className="px-5 py-3">Company</th>
                      <th className="px-5 py-3">Company ID</th>
                      <th className="px-5 py-3">Owner</th>
                      <th className="px-5 py-3">Seats / Paired</th>
                      <th className="px-5 py-3">Rules</th>
                      <th className="px-5 py-3">Subscription Plan</th>
                      <th className="px-5 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {orgs.map((o) => (
                      <tr key={o.orgId} className="hover:bg-[#FAFAFA]">
                        <td className="px-5 py-3 font-bold text-[#09090B]">{o.name}</td>
                        <td className="px-5 py-3 font-mono font-bold text-[#FF6600]">{o.inviteCode}</td>
                        <td className="px-5 py-3 text-zinc-600">{o.ownerEmail || "--"}</td>
                        <td className="px-5 py-3 font-mono">
                          {o.memberCount} seats · <strong>{o.pairedDeviceCount}</strong> paired
                        </td>
                        <td className="px-5 py-3 font-mono">
                          v{o.rulesVersion} ({o.rulesCount})
                        </td>
                        <td className="px-5 py-3">
                          <select
                            value={o.license.plan}
                            onChange={(e) =>
                              void updateOrgPlan(o.orgId, {
                                plan: e.target.value as "free" | "pro" | "enterprise",
                              })
                            }
                            className="px-2 py-1 border border-[#E4E4E7] rounded bg-white uppercase font-semibold"
                          >
                            <option value="free">free</option>
                            <option value="pro">pro</option>
                            <option value="enterprise">enterprise</option>
                          </select>
                        </td>
                        <td className="px-5 py-3">
                          <select
                            value={o.license.status}
                            onChange={(e) =>
                              void updateOrgPlan(o.orgId, {
                                status: e.target.value as "active" | "suspended",
                              })
                            }
                            className={`px-2 py-1 border border-[#E4E4E7] rounded font-semibold ${
                              o.license.status === "active"
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-rose-50 text-rose-700"
                            }`}
                          >
                            <option value="active">active</option>
                            <option value="suspended">suspended</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
