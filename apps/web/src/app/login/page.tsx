"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { OrgConfig, OrgMember } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { applyOrgConfigToVault } from "@/lib/db";
import { useWorkspace } from "@/lib/workspaceContext";

type Mode = "login" | "create" | "join";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshVault, toggleSimulator } = useWorkspace();
  const [mode, setMode] = useState<Mode>("create");

  useEffect(() => {
    const m = searchParams.get("mode");
    if (m === "login" || m === "create" || m === "join") {
      setMode(m);
    }
  }, [searchParams]);
  const [signalingUrl, setSignalingUrl] = useState(
    process.env.NEXT_PUBLIC_SIGNALING_URL || "http://127.0.0.1:8787"
  );
  const [orgName, setOrgName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const endpoint =
        mode === "create"
          ? "/api/org/create"
          : mode === "join"
            ? "/api/org/join"
            : "/api/auth/login";
      const payload =
        mode === "create"
          ? { orgName, email, displayName, password }
          : mode === "join"
            ? { inviteCode, email, displayName, password }
            : { email, password };

      const res = await fetch(`${signalingUrl.replace(/\/$/, "")}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        token?: string;
        member?: OrgMember;
        config?: OrgConfig;
      };
      if (!res.ok || !json.ok || !json.token || !json.member || !json.config) {
        setError(json.error || `Request failed (HTTP ${res.status})`);
        return;
      }

      await applyOrgConfigToVault(json.config, json.token, json.member, signalingUrl);
      await refreshVault();
      router.push(mode === "create" ? "/onboarding" : "/dashboard");
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (Check Signaling Worker URL or use Virtual Peer Simulator)`
          : "Network error"
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell>
      <div className="max-w-lg mx-auto mt-6 bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Workspace Authentication</h1>
          <p className="text-xs text-slate-500 mt-1">
            Connect to your stateless Cloudflare Signaling Worker, or launch the Virtual Peer Simulator directly.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1.5 bg-[#F1F5F9] p-1 rounded-lg text-xs font-semibold">
          {(["create", "join", "login"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`py-2 rounded-md transition-colors ${
                mode === m ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-900"
              }`}
            >
              {m === "create" ? "Create Workspace" : m === "join" ? "Join with Code" : "Sign In"}
            </button>
          ))}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Signaling Worker URL
            </label>
            <input
              type="url"
              value={signalingUrl}
              onChange={(e) => setSignalingUrl(e.target.value)}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm font-mono"
              required
            />
          </div>

          {mode === "create" && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Company / Workspace Name
              </label>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="NFYO"
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                required
              />
            </div>
          )}

          {mode === "join" && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                6-Digit Team Invite Code
              </label>
              <input
                type="text"
                maxLength={6}
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="482910"
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm font-mono"
                required
              />
            </div>
          )}

          {mode !== "login" && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alice Wang"
                className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
                required
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Work Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alice@acme.io"
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-lg text-sm"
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
            className="w-full py-2.5 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
          >
            {loading
              ? "Authenticating..."
              : mode === "create"
                ? "Create Workspace & Generate Invite Code"
                : mode === "join"
                  ? "Join Workspace"
                  : "Sign In"}
          </button>
        </form>

        <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between">
          <span className="text-xs text-slate-500">Want to preview without a worker?</span>
          <button
            type="button"
            onClick={() => void toggleSimulator().then(() => router.push("/dashboard"))}
            className="text-xs font-semibold text-[#4F46E5] hover:underline"
          >
            Launch Virtual Peer Simulator &rarr;
          </button>
        </div>
      </div>
    </AppShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginContent />
    </Suspense>
  );
}
