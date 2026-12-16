"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { OrgConfig, OrgMember } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { applyOrgConfigToVault } from "@/lib/db";
import { useWorkspace } from "@/lib/workspaceContext";

type Mode = "login" | "create" | "join";

const DEFAULT_SIGNALING_URL =
  process.env.NEXT_PUBLIC_SIGNALING_URL ||
  "https://pulselite-signaling.bentleyhsh88.workers.dev";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshVault, enterDemoMode } = useWorkspace();
  const [mode, setMode] = useState<Mode>("create");

  useEffect(() => {
    const m = searchParams.get("mode");
    if (m === "login" || m === "create" || m === "join") {
      setMode(m);
    }
  }, [searchParams]);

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

      const res = await fetch(`${DEFAULT_SIGNALING_URL.replace(/\/$/, "")}${endpoint}`, {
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

      await applyOrgConfigToVault(json.config, json.token, json.member, DEFAULT_SIGNALING_URL);
      await refreshVault();
      router.push(mode === "create" ? "/onboarding" : "/dashboard");
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (Please check your internet connection and retry)`
          : "Network error"
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell>
      <div className="max-w-md mx-auto mt-8 bg-white border border-[#E4E4E7] rounded-2xl p-6 space-y-5 shadow-sm">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#FFF3EB] text-[#FF6600] text-[11px] font-bold">
            FREE MVP · NO CREDIT CARD
          </span>
          <h1 className="text-xl font-black text-[#09090B] mt-2">
            {mode === "create"
              ? "Create Your Company Account"
              : mode === "join"
                ? "Join Your Company"
                : "Sign In to PulseLite"}
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            {mode === "create"
              ? "Step 1 of setting up tracking for your company (e.g. NFYO)."
              : "Access your company dashboard and live employee activity."}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1 bg-zinc-100 p-1 rounded-lg text-xs font-semibold">
          {(["create", "login", "join"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`py-2 rounded-md transition-colors ${
                mode === m ? "bg-[#09090B] text-white shadow-sm" : "text-zinc-600 hover:text-[#09090B]"
              }`}
            >
              {m === "create" ? "New Company" : m === "login" ? "Sign In" : "Join Team"}
            </button>
          ))}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
          {mode === "create" && (
            <div>
              <label className="block text-xs font-bold text-[#09090B] mb-1">Company Name</label>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="NFYO"
                className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm focus:border-[#FF6600] focus:outline-none"
                required
              />
            </div>
          )}

          {mode === "join" && (
            <div>
              <label className="block text-xs font-bold text-[#09090B] mb-1">
                6-Digit Company Code
              </label>
              <input
                type="text"
                maxLength={6}
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="482910"
                className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm font-mono focus:border-[#FF6600] focus:outline-none"
                required
              />
            </div>
          )}

          {mode !== "login" && (
            <div>
              <label className="block text-xs font-bold text-[#09090B] mb-1">Your Full Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alex Chen"
                className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm focus:border-[#FF6600] focus:outline-none"
                required
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#09090B] mb-1">Work Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ceo@nfyo.com"
              className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm focus:border-[#FF6600] focus:outline-none"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-[#09090B] mb-1">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm focus:border-[#FF6600] focus:outline-none"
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
            className="w-full py-2.5 rounded-lg bg-[#FF6600] text-white text-sm font-bold hover:bg-[#E55A00]"
          >
            {loading
              ? "Please wait..."
              : mode === "create"
                ? "Create Company & Continue Setup ->"
                : mode === "join"
                  ? "Join Company Workspace"
                  : "Sign In"}
          </button>
        </form>

        <div className="pt-3 border-t border-[#E4E4E7] flex items-center justify-between text-xs">
          <Link href="/" className="text-zinc-500 hover:text-[#09090B]">
            &larr; Back to Home
          </Link>
          <button
            type="button"
            onClick={() => void enterDemoMode().then(() => router.push("/dashboard"))}
            className="font-semibold text-[#FF6600] hover:underline"
          >
            View Sample Demo &rarr;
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
