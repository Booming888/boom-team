"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Mail, RefreshCw } from "lucide-react";
import { OrgConfig, OrgMember } from "@pulselite/protocol";
import { AppShell } from "@/components/AppShell";
import { BrandLogo } from "@/components/BrandLogo";
import { GuidedArrow } from "@/components/GuidedArrow";
import { OtpSixBoxInput } from "@/components/OtpSixBoxInput";
import { applyOrgConfigToVault } from "@/lib/db";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";
import { resolveApiBaseUrl, smartEdgeFetch } from "@/lib/orgApi";
import { ThemeToggle } from "@/lib/theme";
import { useWorkspace } from "@/lib/workspaceContext";

type Mode = "login" | "create" | "join";

const DEFAULT_SIGNALING_URL = resolveApiBaseUrl();

function makeRandomCompanyId(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { tx, lang } = useI18n();
  const { realSession, simulatorActive, activateAuthenticatedSession, enterDemoMode } = useWorkspace();
  const [mode, setMode] = useState<Mode>("login");

  useEffect(() => {
    const m = searchParams.get("mode");
    if (m === "login" || m === "create" || m === "join") {
      setMode(m);
    }
  }, [searchParams]);

  // Warm target workspace bundles while the user types credentials so post-login transition is instant
  useEffect(() => {
    router.prefetch("/dashboard");
    router.prefetch("/onboarding");
  }, [router]);

  const [orgName, setOrgName] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [employeeCode, setEmployeeCode] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpPreviewHint, setOtpPreviewHint] = useState("");
  const [sendingOtp, setSendingOtp] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [redirectingTo, setRedirectingTo] = useState<string | null>(null);

  // If an authenticated real session is already active (and not in Demo Mode), jump straight into the workspace
  // so mobile users are never left sitting on /login
  useEffect(() => {
    if (!realSession?.token || realSession.token === "sim-jwt-token" || simulatorActive) return;
    const dest = realSession.setupCompleted ? "/dashboard" : "/onboarding";
    router.replace(dest);
  }, [realSession?.token, realSession?.setupCompleted, simulatorActive, router]);

  useEffect(() => {
    if (mode === "create" && !companyId) {
      setCompanyId(makeRandomCompanyId());
    }
  }, [mode, companyId]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  async function handleSendOtp() {
    setError("");
    setOtpPreviewHint("");
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError(
        tx(
          "Please enter a valid work email first.",
          "请先输入有效的管理员邮箱地址。",
          "請先輸入有效的管理員信箱地址。"
        )
      );
      return;
    }
    setSendingOtp(true);
    try {
      const { res } = await smartEdgeFetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, lang }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        delivery?: "resend" | "preview";
        previewCode?: string;
        cooldownSec?: number;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || `HTTP ${res.status}`);
        return;
      }
      setOtpSent(true);
      setOtpCooldown(json.cooldownSec ?? 60);
      if (json.previewCode) {
        setOtpPreviewHint(json.previewCode);
      }
    } catch {
      setError(tx("Network error sending verification code.", "发送验证码时网络错误。", "發送驗證碼時網路錯誤。"));
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (mode === "create" && !/^\d{6}$/.test(otpCode.trim())) {
      setError(
        tx(
          "Please click 'Send 6-Digit Code' and enter the 6-digit code sent to your email.",
          "请先点击“发送 6 位验证码”，并输入邮箱收到的 6 位数字验证码。",
          "請先點擊「發送 6 位驗證碼」，並輸入信箱收到的 6 位數字驗證碼。"
        )
      );
      return;
    }
    setLoading(true);
    let succeeded = false;
    try {
      const cleanEmail = email.trim().toLowerCase();
      const normalizedCompanyId = companyId.trim().toUpperCase().replace(/\s+/g, "-");
      const endpoint =
        mode === "create"
          ? "/api/org/create"
          : mode === "join"
            ? "/api/org/join"
            : "/api/auth/login";
      const payload =
        mode === "create"
          ? {
              orgName: orgName.trim(),
              companyId: normalizedCompanyId,
              email: cleanEmail,
              displayName: displayName.trim(),
              password,
              otpCode: otpCode.trim(),
            }
          : mode === "join"
            ? {
                companyId: normalizedCompanyId,
                employeeCode: employeeCode.trim().toUpperCase(),
                email: cleanEmail,
                displayName: displayName.trim(),
                password,
              }
            : { email: cleanEmail, password };

      const { res, baseUrl } = await smartEdgeFetch(endpoint, {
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

      const nextSession = await applyOrgConfigToVault(
        json.config,
        json.token,
        json.member,
        baseUrl || DEFAULT_SIGNALING_URL
      );
      // Activate session immediately in React memory & clear Demo Mode so mobile navigation unlocks in 0 ms
      activateAuthenticatedSession(nextSession, json.config.members);

      const targetPath =
        mode === "create" ? "/onboarding" : json.config.setupCompleted ? "/dashboard" : "/onboarding";
      succeeded = true;
      setRedirectingTo(targetPath);
      router.replace(targetPath);

      // Mobile Safari / WebView safety net: if Next.js soft RSC navigation stalls on a cached tab after a deploy,
      // perform a clean hard navigation after 850 ms so the phone NEVER gets stuck on /login.
      if (typeof window !== "undefined") {
        window.setTimeout(() => {
          if (window.location.pathname.startsWith("/login")) {
            window.location.assign(targetPath);
          }
        }, 850);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (${tx("Please check your internet connection and retry", "请检查网络连接后重试", "請檢查網路連線後重試")})`
          : tx("Network error", "网络错误", "網路錯誤")
      );
    } finally {
      if (!succeeded) {
        setLoading(false);
      }
    }
  }

  return (
    <AppShell>
      <div className="max-w-md mx-auto mt-2 sm:mt-8 bg-white dark:bg-[#181818] border border-[#EAEAEA] dark:border-[#303030] rounded-[14px] p-4 sm:p-6 space-y-4 shadow-xs">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <BrandLogo iconSize={28} tone="adaptive" showSubtitle subtitle="Make Every Hour Count." />
          <div className="hidden lg:flex items-center gap-1.5">
            <ThemeToggle />
            <LanguageSwitcher />
          </div>
        </div>

        <div>
          <h1 className="fluid-title text-[#111111] dark:text-white">
            {mode === "create"
              ? tx("Create Your Company Account", "创建您的公司管理账号", "建立您的公司管理帳號")
              : mode === "join"
                ? tx("Join Your Company", "加入已有公司", "加入已有公司")
                : tx("Sign In to BOOM TEAM", "登录 BOOM TEAM 控制台", "登入 BOOM TEAM 控制台")}
          </h1>
          <p className="text-sm text-zinc-600 mt-1 leading-relaxed">
            {mode === "create"
              ? tx(
                  "Step 1: Verify your email with a 6-digit code to launch your 7-day free workspace.",
                  "第 1 步：通过 6 位邮箱验证码验证身份，立即开启 7 天免费试用。",
                  "第 1 步：透過 6 位信箱驗證碼驗證身分，立即開啟 7 天免費試用。"
                )
              : mode === "join"
                ? tx(
                    "Enter your Company Account ID and Employee ID assigned by your manager.",
                    "请输入管理员分配给您的公司账号 ID 与员工编号。",
                    "請輸入管理員分配給您的公司帳號 ID 與員工編號。"
                  )
                : tx(
                    "Sign in to view live team activity, timelines, and employee reports.",
                    "登录查看团队实时看板、工作轨迹与员工深度分析。",
                    "登入查看團隊即時看板、工作軌跡與員工深度分析。"
                  )}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 bg-[#FAFAFA] p-1 rounded-xl border border-[#E4E4E7] text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setMode("create");
              setError("");
            }}
            className={`min-h-[44px] py-2 rounded-lg transition-colors ${
              mode === "create" ? "bg-[#09090B] text-white" : "text-zinc-700 hover:text-[#09090B]"
            }`}
          >
            {tx("New Company", "创建公司", "建立公司")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
            }}
            className={`min-h-[44px] py-2 rounded-lg transition-colors ${
              mode === "login" ? "bg-[#09090B] text-white" : "text-zinc-700 hover:text-[#09090B]"
            }`}
          >
            {tx("Sign In", "账号登录", "帳號登入")}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("join");
              setError("");
            }}
            className={`min-h-[44px] py-2 rounded-lg transition-colors ${
              mode === "join" ? "bg-[#09090B] text-white" : "text-zinc-700 hover:text-[#09090B]"
            }`}
          >
            {tx("Join Team", "加入团队", "加入團隊")}
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {mode === "create" && (
            <>
              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">
                  {tx("Company Name", "公司名称", "公司名稱")}
                </label>
                <input
                  type="text"
                  required
                  autoComplete="organization"
                  enterKeyHint="next"
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder={tx("e.g. Acme Trading Ltd.", "例如：星辰贸易有限公司", "例如：星辰貿易有限公司")}
                  className="w-full min-h-[44px] px-3.5 py-2.5 border border-[#E4E4E7] rounded-xl text-base sm:text-sm bg-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-bold text-zinc-700">
                    {tx("Company Account ID (For Employee Pairing)", "公司账号 ID（员工配对用）", "公司帳號 ID（員工配對用）")}
                  </label>
                  <button
                    type="button"
                    onClick={() => setCompanyId(makeRandomCompanyId())}
                    className="min-h-[44px] sm:min-h-[28px] inline-flex items-center gap-1 px-2 -mr-2 text-[11px] font-semibold text-[#FF6600] hover:underline shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" /> {tx("Generate New", "重新生成", "重新產生")}
                  </button>
                </div>
                <input
                  type="text"
                  required
                  autoCapitalize="characters"
                  autoComplete="off"
                  enterKeyHint="next"
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value.toUpperCase())}
                  placeholder="e.g. 482910"
                  className="w-full min-h-[44px] px-3.5 py-2.5 border border-[#E4E4E7] rounded-xl text-base sm:text-sm font-mono uppercase bg-[#FAFAFA]"
                />
              </div>
            </>
          )}

          {mode === "join" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">
                  {tx("Company Account ID", "公司账号 ID", "公司帳號 ID")}
                </label>
                <input
                  type="text"
                  required
                  autoCapitalize="characters"
                  autoComplete="off"
                  enterKeyHint="next"
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value.toUpperCase())}
                  placeholder="482910"
                  className="w-full min-h-[44px] px-3.5 py-2.5 border border-[#E4E4E7] rounded-xl text-base sm:text-sm font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">
                  {tx("Your Employee ID", "您的员工编号", "您的員工編號")}
                </label>
                <input
                  type="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  enterKeyHint="next"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                  placeholder="EMP-001"
                  className="w-full min-h-[44px] px-3.5 py-2.5 border border-[#E4E4E7] rounded-xl text-base sm:text-sm font-mono uppercase"
                />
              </div>
            </div>
          )}

          {(mode === "create" || mode === "join") && (
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                {tx("Your Full Name", "您的姓名", "您的姓名")}
              </label>
              <input
                type="text"
                required
                autoComplete="name"
                enterKeyHint="next"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={tx("e.g. Alex Chen", "例如：陈经理", "例如：陳經理")}
                className="w-full min-h-[44px] px-3.5 py-2.5 border border-[#E4E4E7] rounded-xl text-base sm:text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1">
              {tx("Work Email", "工作邮箱", "工作信箱")}
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="login-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint={mode === "create" ? "send" : "next"}
                required
                data-testid="login-email-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@company.com"
                className="flex-1 min-h-[44px] px-3.5 py-2.5 border border-[#E4E4E7] rounded-xl text-base sm:text-sm"
              />
              {mode === "create" && (
                <button
                  type="button"
                  data-testid="send-otp-btn"
                  disabled={sendingOtp || otpCooldown > 0}
                  onClick={() => void handleSendOtp()}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#09090B] text-white text-xs font-bold hover:bg-zinc-800 disabled:opacity-60 whitespace-nowrap"
                >
                  <Mail className="w-3.5 h-3.5 text-[#FF6600]" />
                  {sendingOtp
                    ? tx("Sending...", "发送中...", "發送中...")
                    : otpCooldown > 0
                      ? `${otpCooldown}s`
                      : otpSent
                        ? tx("Resend Code", "重发验证码", "重發驗證碼")
                        : tx("Send 6-Digit Code", "发送 6 位验证码", "發送 6 位驗證碼")}
                </button>
              )}
            </div>
            {mode === "create" && !otpSent && (
              <div className="mt-2">
                <GuidedArrow
                  direction="up"
                  label={tx(
                    "Click 'Send 6-Digit Code' to verify your email",
                    "请点击“发送 6 位验证码”验证邮箱",
                    "請點擊「發送 6 位驗證碼」驗證信箱"
                  )}
                />
              </div>
            )}
          </div>

          {mode === "create" && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold text-zinc-700">
                  {tx("6-Digit Email Verification Code", "6 位邮箱验证码", "6 位信箱驗證碼")}
                </label>
                {otpCooldown > 0 && (
                  <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                    {tx(`Resend in ${otpCooldown}s`, `${otpCooldown} 秒后可重发`, `${otpCooldown} 秒後可重發`)}
                  </span>
                )}
              </div>
              <OtpSixBoxInput
                value={otpCode}
                onChange={setOtpCode}
                disabled={loading}
                ariaLabel={tx("6-Digit Email Verification Code", "6 位邮箱验证码", "6 位信箱驗證碼")}
              />
              {otpSent && (
                <div className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {otpPreviewHint
                      ? tx(
                          `Code generated (Preview Mode): ${otpPreviewHint}`,
                          `验证码已生成（预览模式）：${otpPreviewHint}`,
                          `驗證碼已產生（預覽模式）：${otpPreviewHint}`
                        )
                      : tx(
                          "6-digit code sent! Check your inbox or spam folder (expires in 10 min).",
                          "6 位验证码已发送！请查收您的邮箱（含垃圾邮件，10 分钟内有效）。",
                          "6 位驗證碼已發送！請查收您的信箱（含垃圾郵件，10 分鐘內有效）。"
                        )}
                  </span>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1">
              {tx("Password (min 6 characters)", "登录密码（至少 6 位）", "登入密碼（至少 6 位）")}
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="done"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full min-h-[44px] px-3.5 py-2.5 border border-[#E4E4E7] rounded-xl text-base sm:text-sm"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          {mode === "create" && otpSent && otpCode.length === 6 && (
            <div>
              <GuidedArrow
                direction="down"
                label={tx("Ready! Click below to launch", "已就绪！点击下方开启试用", "已就緒！點擊下方開啟試用")}
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            data-testid="login-submit-btn"
            className="w-full min-h-[48px] py-3 rounded-xl bg-[#FF6600] text-white text-sm font-bold hover:bg-[#e55b00] disabled:opacity-60 shadow-sm"
          >
            {redirectingTo
              ? tx("Opening Workspace...", "登录成功，正在进入控制台...", "登入成功，正在進入控制台...")
              : loading
                ? tx("Signing in...", "正在验证登录...", "正在驗證登入...")
                : mode === "create"
                  ? tx("Verify & Start 7-Day Free Trial", "验证并开启 7 天免费试用", "驗證並開啟 7 天免費試用")
                  : mode === "join"
                    ? tx("Join Company Workspace", "加入公司工作区", "加入公司工作區")
                    : tx("Sign In to Dashboard", "登录管理控制台", "登入管理控制台")}
          </button>
        </form>

        <div className="pt-3 border-t border-[#E4E4E7] flex items-center justify-between gap-2 text-xs text-zinc-600">
          <button
            type="button"
            onClick={() => {
              void enterDemoMode().then(() => router.push("/dashboard"));
            }}
            className="font-semibold text-[#09090B] hover:text-[#FF6600] underline min-h-[44px] px-1"
          >
            {tx("Explore Interactive Demo", "先体验交互式演示", "先體驗互動式展示")}
          </button>
          <Link href="/" className="hover:underline min-h-[44px] px-1 inline-flex items-center">
            ← {tx("Back to Home", "返回首页", "返回首頁")}
          </Link>
        </div>
      </div>
    </AppShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-zinc-500">Loading...</div>}>
      <LoginContent />
    </Suspense>
  );
}
