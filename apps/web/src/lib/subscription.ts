import { WorkspaceSession } from "./db";

export const GUMROAD_CHECKOUT_URL =
  process.env.NEXT_PUBLIC_GUMROAD_PRODUCT_URL || "https://gumroad.com";

export interface TrialStatus {
  isPaid: boolean;
  isSuspended: boolean;
  trialExpired: boolean;
  trialEndsAt: number;
  daysLeft: number;
  hoursLeft: number;
  planLabel: "trial" | "pro" | "enterprise" | "expired";
  maxSeats: number;
}

function safePositiveEpoch(val: number | null | undefined, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? Math.floor(val) : fallback;
}

export function getTrialStatus(
  session: WorkspaceSession | null,
  simulatorActive = false,
  nowOverrideSec?: number
): TrialStatus {
  const now =
    typeof nowOverrideSec === "number" && Number.isFinite(nowOverrideSec)
      ? Math.floor(nowOverrideSec)
      : Math.floor(Date.now() / 1000);
  const lic = session?.license;
  const isSuspended = lic?.status === "suspended";
  const expiresAtValid =
    typeof lic?.expiresAt === "number" && Number.isFinite(lic.expiresAt) && lic.expiresAt > 0
      ? Math.floor(lic.expiresAt)
      : null;

  const isPaid = Boolean(
    lic &&
      lic.keyId &&
      lic.status === "active" &&
      (lic.plan === "pro" || lic.plan === "enterprise") &&
      (!expiresAtValid || expiresAtValid > now)
  );

  // Default 7-day free trial (168 hours from workspace creation / activation)
  const anchor = safePositiveEpoch(
    lic?.activatedAt,
    safePositiveEpoch(session?.currentUser?.joinedAt, now)
  );
  const trialEndsAt = expiresAtValid ?? anchor + 7 * 86400;
  const remainingSec = Math.max(0, trialEndsAt - now);
  const daysLeft = Math.floor(remainingSec / 86400);
  const hoursLeft = Math.floor((remainingSec % 86400) / 3600);
  const trialExpired =
    Boolean(session) && !simulatorActive && !isPaid && (isSuspended || remainingSec === 0);

  const planLabel: TrialStatus["planLabel"] = isPaid
    ? lic?.plan === "enterprise"
      ? "enterprise"
      : "pro"
    : trialExpired
      ? "expired"
      : "trial";

  const rawMaxSeats = lic?.maxSeats;
  const maxSeats =
    typeof rawMaxSeats === "number" && Number.isFinite(rawMaxSeats) && rawMaxSeats >= 1
      ? Math.floor(rawMaxSeats)
      : 25;

  return {
    isPaid,
    isSuspended,
    trialExpired,
    trialEndsAt,
    daysLeft,
    hoursLeft,
    planLabel,
    maxSeats,
  };
}
