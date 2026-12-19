"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Clock, CreditCard, ShieldCheck, X } from "lucide-react";
import { buildGumroadCheckoutUrl } from "@/lib/db";
import { useI18n } from "@/lib/i18n";
import { getTrialStatus, GUMROAD_CHECKOUT_URL } from "@/lib/subscription";
import { useWorkspace } from "@/lib/workspaceContext";

const STORAGE_PREFIX = "boomteam_sub_popup_v1_";
const MAX_SHOWS_PER_DAY = 2;
const MIN_COOLDOWN_MS = 6 * 60 * 60 * 1000; // Minimum 6 hours between morning & afternoon reminders
const AFTERNOON_SLOT_HOUR = 14; // Second daily reminder waits until afternoon (14:00+) & >= 6h gap
const SETTLE_DELAY_TRIAL_MS = 18_000; // Wait 18s after workspace entry so page load is never interrupted
const SETTLE_DELAY_EXPIRED_MS = 8_000; // Wait 8s when trial has already expired
const LONG_SESSION_CHECK_MS = 15 * 60 * 1000; // Re-evaluate every 15m for all-day open dashboard tabs

const SUPPRESSED_PATHS = new Set([
  "/",
  "/login",
  "/billing",
  "/onboarding",
  "/download",
  "/glossary",
]);

interface DailyPopupRecord {
  dateKey: string;
  shownCount: number;
  lastShownAtMs: number;
  lastClosedAtMs: number;
}

function getLocalDateKey(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function readPopupRecord(orgId: string, todayKey: string): DailyPopupRecord {
  const empty: DailyPopupRecord = {
    dateKey: todayKey,
    shownCount: 0,
    lastShownAtMs: 0,
    lastClosedAtMs: 0,
  };
  if (typeof window === "undefined") return empty;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${orgId}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<DailyPopupRecord>;
    if (!parsed || parsed.dateKey !== todayKey) {
      return empty;
    }
    return {
      dateKey: todayKey,
      shownCount:
        typeof parsed.shownCount === "number" && Number.isFinite(parsed.shownCount)
          ? Math.max(0, Math.floor(parsed.shownCount))
          : 0,
      lastShownAtMs:
        typeof parsed.lastShownAtMs === "number" && Number.isFinite(parsed.lastShownAtMs)
          ? parsed.lastShownAtMs
          : 0,
      lastClosedAtMs:
        typeof parsed.lastClosedAtMs === "number" && Number.isFinite(parsed.lastClosedAtMs)
          ? parsed.lastClosedAtMs
          : 0,
    };
  } catch {
    return empty;
  }
}

function writePopupRecord(orgId: string, record: DailyPopupRecord): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${orgId}`, JSON.stringify(record));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function canShowReminderNow(record: DailyPopupRecord, now: Date): boolean {
  if (record.shownCount >= MAX_SHOWS_PER_DAY) {
    return false;
  }
  if (record.shownCount === 0) {
    return true;
  }
  // Second daily popup: require both afternoon/evening window (>= 14:00) AND >= 6 hours since last reminder
  const nowMs = now.getTime();
  const anchorMs = Math.max(record.lastShownAtMs, record.lastClosedAtMs);
  const elapsedMs = nowMs - anchorMs;
  if (elapsedMs < MIN_COOLDOWN_MS) {
    return false;
  }
  return now.getHours() >= AFTERNOON_SLOT_HOUR || elapsedMs >= 8 * 60 * 60 * 1000;
}

export function SubscriptionReminderPopup() {
  const pathname = usePathname();
  const { tx } = useI18n();
  const { session, members, simulatorActive } = useWorkspace();
  const [open, setOpen] = useState(false);

  const trial = getTrialStatus(session, simulatorActive);
  const orgId = session?.orgId ?? "";

  const suppressedOnRoute = SUPPRESSED_PATHS.has(pathname);
  const eligible = Boolean(session && orgId && !simulatorActive && !trial.isPaid && !suppressedOnRoute);

  const handleClose = useCallback(() => {
    setOpen(false);
    if (!orgId) return;
    const now = new Date();
    const todayKey = getLocalDateKey(now);
    const current = readPopupRecord(orgId, todayKey);
    writePopupRecord(orgId, {
      ...current,
      dateKey: todayKey,
      lastClosedAtMs: now.getTime(),
    });
  }, [orgId]);

  // Close automatically if user navigates to /billing or becomes paid
  useEffect(() => {
    if (!eligible && open) {
      setOpen(false);
    }
  }, [eligible, open]);

  // Allow closing with Escape key
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleClose]);

  // Smart twice-daily scheduling with settle delay + visibility awareness
  useEffect(() => {
    if (!eligible || !orgId || open) return;

    const tryTrigger = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      const now = new Date();
      const todayKey = getLocalDateKey(now);
      const record = readPopupRecord(orgId, todayKey);
      if (!canShowReminderNow(record, now)) {
        return;
      }
      writePopupRecord(orgId, {
        dateKey: todayKey,
        shownCount: record.shownCount + 1,
        lastShownAtMs: now.getTime(),
        lastClosedAtMs: record.lastClosedAtMs,
      });
      setOpen(true);
    };

    const settleMs = trial.trialExpired ? SETTLE_DELAY_EXPIRED_MS : SETTLE_DELAY_TRIAL_MS;
    const initialTimer = window.setTimeout(tryTrigger, settleMs);
    const periodicTimer = window.setInterval(tryTrigger, LONG_SESSION_CHECK_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        window.setTimeout(tryTrigger, 3_000);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(periodicTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [eligible, orgId, open, trial.trialExpired]);

  if (!open || !eligible) {
    return null;
  }

  const seatCount = Math.max(
    1,
    session?.expectedSeats ?? 0,
    members.filter((m) => m.role !== "owner" || Boolean(m.deviceId)).length || 5
  );
  const gumroadUrl = buildGumroadCheckoutUrl({
    productUrl: GUMROAD_CHECKOUT_URL,
    quantity: seatCount,
    email: session?.currentUser?.email,
    workspaceId: session?.orgId,
  });

  const totalHoursRemaining = Math.max(0, trial.daysLeft * 24 + trial.hoursLeft);
  const trialProgressPct = trial.trialExpired
    ? 100
    : Math.min(100, Math.max(6, Math.round(((168 - totalHoursRemaining) / 168) * 100)));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sub-reminder-title"
      data-testid="subscription-reminder-popup"
      onClick={handleClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px] no-print animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[420px] rounded-2xl bg-white dark:bg-[#181818] text-[#111111] dark:text-white border border-[#EAEAEA] dark:border-[#303030] shadow-2xl overflow-hidden"
      >
        {/* Top Brand Accent Line */}
        <div
          className={`h-1 w-full ${
            trial.trialExpired ? "bg-[#E5484D]" : "bg-[#FF4D00]"
          }`}
        />

        <div className="p-5 sm:p-6 space-y-4">
          {/* Header Row with Instant Close Button */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl grid place-items-center shrink-0 border ${
                  trial.trialExpired
                    ? "bg-rose-500/10 border-rose-500/25 text-[#E5484D]"
                    : "bg-[#FF4D00]/10 border-[#FF4D00]/25 text-[#FF4D00]"
                }`}
              >
                <CreditCard className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wider ${
                      trial.trialExpired
                        ? "bg-rose-500/10 text-[#E5484D]"
                        : "bg-[#FF4D00]/10 text-[#FF4D00]"
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    {trial.trialExpired
                      ? tx("Trial Ended", "试用已到期", "試用已到期")
                      : tx(
                          `${trial.daysLeft}d ${trial.hoursLeft}h Left`,
                          `剩余 ${trial.daysLeft}天 ${trial.hoursLeft}小时`,
                          `剩餘 ${trial.daysLeft}天 ${trial.hoursLeft}小時`
                        )}
                  </span>
                  <span className="text-[11px] text-[#737373] dark:text-[#A3A3A3] font-mono tabular-nums">
                    {session?.orgName}
                  </span>
                </div>
                <h2
                  id="sub-reminder-title"
                  className="text-base font-bold tracking-tight text-[#111111] dark:text-white mt-0.5"
                >
                  {trial.trialExpired
                    ? tx(
                        "Activate Your Workspace Plan",
                        "激活您的团队正式订阅",
                        "啟用您的團隊正式訂閱"
                      )
                    : tx(
                        "7-Day Free Trial Status",
                        "7 天免费试用进度提醒",
                        "7 天免費試用進度提醒"
                      )}
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClose}
              data-testid="sub-popup-close-btn"
              aria-label={tx("Close reminder", "关闭提醒", "關閉提醒")}
              className="w-9 h-9 rounded-xl bg-[#F7F7F5] dark:bg-[#222222] border border-[#EAEAEA] dark:border-[#303030] grid place-items-center text-[#737373] dark:text-[#A3A3A3] hover:text-[#111111] dark:hover:text-white hover:border-[#111111] dark:hover:border-zinc-500 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Concise Status Summary + Progress Bar */}
          <div className="p-3.5 rounded-xl bg-[#F7F7F5] dark:bg-[#111111] border border-[#EAEAEA] dark:border-[#262626] space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#525252] dark:text-[#A3A3A3]">
                {trial.trialExpired
                  ? tx(
                      "Upgrade to keep real-time desktop sync active.",
                      "升级正式版即可持续保持员工端实时同步。",
                      "升級正式版即可持續保持員工端即時同步。"
                    )
                  : tx(
                      "Full team analytics unlocked during your 7-day trial.",
                      "试用期内已解锁全部实时监控与本地 AI 报表。",
                      "試用期內已解鎖全部即時監控與本地 AI 報表。"
                    )}
              </span>
            </div>

            <div className="w-full h-1.5 rounded-full bg-[#E5E5E5] dark:bg-[#262626] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  trial.trialExpired ? "bg-[#E5484D]" : "bg-[#FF4D00]"
                }`}
                style={{ width: `${trialProgressPct}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#A3A3A3]">
              <span>
                {tx(`${seatCount} team seats`, `${seatCount} 个团队席位`, `${seatCount} 個團隊席位`)}
              </span>
              <span className="inline-flex items-center gap-1 text-[#111111] dark:text-zinc-200 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-[#16A36A]" />
                {tx("Zero-Cloud Privacy", "零云端隐私架构", "零雲端隱私架構")}
              </span>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              data-testid="sub-popup-later-btn"
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#EAEAEA] dark:border-[#303030] bg-transparent text-xs font-semibold text-[#525252] dark:text-[#A3A3A3] hover:text-[#111111] dark:hover:text-white hover:bg-[#F7F7F5] dark:hover:bg-[#222222] transition-colors"
            >
              {tx("Remind Me Later", "稍后提醒", "稍後提醒")}
            </button>

            <div className="flex items-center gap-2">
              <Link
                href="/billing"
                onClick={handleClose}
                className="min-h-[40px] inline-flex items-center px-3.5 py-2 rounded-xl bg-[#F7F7F5] dark:bg-[#222222] border border-[#EAEAEA] dark:border-[#303030] text-xs font-semibold text-[#111111] dark:text-white hover:border-[#FF4D00] transition-colors"
              >
                {tx("Plan Details", "查看方案", "查看方案")}
              </Link>
              <a
                href={gumroadUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleClose}
                data-testid="sub-popup-upgrade-cta"
                className="min-h-[40px] inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#FF4D00] text-white text-xs font-bold hover:bg-[#E04400] transition-colors shadow-sm"
              >
                <span>
                  {tx(
                    `Upgrade (${seatCount})`,
                    `立即订阅 (${seatCount}席)`,
                    `立即訂閱 (${seatCount}席)`
                  )}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
