"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { OrgConfig, OrgMember } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { applyOrgConfigToVault } from "@/lib/db";
import { useWorkspace } from "@/lib/workspaceContext";

type Mode = "login" | "create" | "join";

const DEFAULT_SIGNALING_URL =
  process.env.NEXT_PUBLIC_SIGNALING_URL ||
  "https://pulselite-signaling.bentleyhsh88.workers.dev";

function makeRandomCompanyId(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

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
  const [companyId, setCompanyId] = useState("");
  const [employeeCode, setEmployeeCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (mode === "create" && !companyId) {
      setCompanyId(makeRandomCompanyId());
    }
  }, [mode, companyId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const normalizedCompanyId = companyId.trim().toUpperCase().replace(/\s+/g, "-");
      const endpoint =
        mode === "create"
          ? "/api/org/create"
          : mode === "join"
            ? "/api/org/join"
            : "/api/auth/login";
      const payload =
        mode === "create"
          ? { orgName, companyId: normalizedCompanyId, email, displayName, password }
          : mode === "join"
            ? {
                companyId: normalizedCompanyId,
                employeeCode: employeeCode.trim().toUpperCase(),
                email,
                displayName,
                password,
              }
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
      router.push(mode === "create" ? "/onboarding" : json.config.setupCompleted ? "/dashboard" : "/onboarding");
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
              ? "Step 1: Choose your Company Name and unique Company Account ID."
              : "Access your company workspace and team console."}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1 bg-zinc-100 p-1 rounded-lg text-xs font-semibold">
          {(["create", "login", "join"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setError("");
                if (m !== "create") setCompanyId("");
              }}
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
            <>
              <div>
                <label className="block text-xs font-bold text-[#09090B] mb-1">Company Name</label>
                <input
                  type="text"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="e.g. Northstar Logistics"
                  className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm focus:border-[#FF6600] focus:outline-none"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-[#09090B]">
                    Company Account ID (For Employee Computer Pairing)
                  </label>
                  <button
                    type="button"
                    onClick={() => setCompanyId(makeRandomCompanyId())}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FF6600] hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" /> Randomize
                  </button>
                </div>
                <input
                  type="text"
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value.toUpperCase())}
                  placeholder="e.g. 880100 or NORTHSTAR"
                  maxLength={24}
                  className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm font-mono uppercase focus:border-[#FF6600] focus:outline-none"
                  required
                />
                <p className="text-[11px] text-zinc-500 mt-1">
                  Customize or keep this ID (3-24 letters/numbers). Employees enter this ID when connecting their computer.
                </p>
              </div>
            </>
          )}

          {mode === "join" && (
            <>
              <div>
                <label className="block text-xs font-bold text-[#09090B] mb-1">
                  Company Account ID
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value.toUpperCase())}
                  placeholder="Enter ID set by your company owner"
                  className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm font-mono uppercase focus:border-[#FF6600] focus:outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#09090B] mb-1">
                  Employee ID (Optional)
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                  placeholder="e.g. EMP-001"
                  className="w-full px-3 py-2 border border-[#E4E4E7] rounded-lg text-sm font-mono uppercase focus:border-[#FF6600] focus:outline-none"
                />
              </div>
            </>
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
            <label className="block text-xs font-bold text-[#09090B] mb-1">
              {mode === "create" ? "Manager Login Email" : "Account Email"}
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="manager@company.com"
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
                ? "Create Company & Start Setup ->"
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
