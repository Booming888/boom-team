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

export function getTrialStatus(
  session: WorkspaceSession | null,
  simulatorActive = false
): TrialStatus {
  const now = Math.floor(Date.now() / 1000);
  const lic = session?.license;
  const isSuspended = lic?.status === "suspended";
  const isPaid = Boolean(
    lic &&
      lic.keyId &&
      lic.status === "active" &&
      (lic.plan === "pro" || lic.plan === "enterprise") &&
      (!lic.expiresAt || lic.expiresAt > now)
  );

  // Default 7-day free trial (168 hours from workspace creation / activation)
  const anchor = lic?.activatedAt || session?.currentUser?.joinedAt || now;
  const trialEndsAt = lic?.expiresAt || anchor + 7 * 86400;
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

  return {
    isPaid,
    isSuspended,
    trialExpired,
    trialEndsAt,
    daysLeft,
    hoursLeft,
    planLabel,
    maxSeats: lic?.maxSeats ?? 25,
  };
}
