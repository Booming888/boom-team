import { z } from "zod";
import {
  AppRuleSchema,
  OrgMemberSchema,
  ProjectSchema,
  RoleSchema,
  TaskItemSchema,
  TeamSchema,
  TrackingPolicySchema,
} from "./models.js";

const EmailSchema = z.string().trim().toLowerCase().email();

export const SUPPORTED_APP_LANGS = [
  "en",
  "zh-CN",
  "zh-TW",
  "es",
  "fr",
  "ja",
  "th",
  "vi",
] as const;

export const SupportedAppLangSchema = z.enum(SUPPORTED_APP_LANGS);
export type SupportedAppLang = z.infer<typeof SupportedAppLangSchema>;

export const SendOtpReqSchema = z.object({
  email: EmailSchema,
  lang: SupportedAppLangSchema.optional().default("en"),
});

export const OrgCreateReqSchema = z.object({
  orgName: z.string().trim().min(1).max(120),
  email: EmailSchema,
  displayName: z.string().trim().max(120).optional(),
  password: z.string().min(6).max(256),
  otpCode: z.string().trim().regex(/^\d{6}$/, "Please enter the 6-digit verification code sent to your email."),
  companyId: z.string().trim().max(32).optional(),
  inviteCode: z.string().trim().max(32).optional(),
  expectedSeats: z.coerce.number().int().min(1).max(10000).optional(),
});

export const OrgJoinReqSchema = z.object({
  companyId: z.string().trim().max(32).optional(),
  inviteCode: z.string().trim().max(32).optional(),
  employeeCode: z.string().trim().max(32).optional(),
  email: EmailSchema,
  displayName: z.string().trim().max(120).optional(),
  password: z.string().min(6).max(256),
});

export const AuthLoginReqSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(256),
});

export const PairDeviceReqSchema = z.object({
  companyId: z.string().trim().max(32).optional(),
  inviteCode: z.string().trim().max(32).optional(),
  employeeCode: z.string().trim().max(64).optional(),
  identifier: z.string().trim().max(120).optional(),
  email: z.string().trim().max(120).optional(),
  deviceId: z.string().trim().max(120).optional(),
});

export const OrgConfigPutSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  setupCompleted: z.boolean().optional(),
  expectedSeats: z.coerce.number().int().min(1).max(10000).optional(),
  onboardingStep: z.coerce.number().int().min(1).max(4).optional(),
  onboardingCompletedAt: z.number().int().nullable().optional(),
  rulesVersion: z.number().int().min(1).max(1_000_000).optional(),
  policy: TrackingPolicySchema.optional(),
  /**
   * Optional plaintext manager lock password. Accepted on PUT only, hashed server-side,
   * never persisted or returned. Prefer sending this OR policy.agentLockPasswordHash.
   */
  agentLockPassword: z.string().min(1).max(256).optional(),
  clearAgentLockPassword: z.boolean().optional(),
  teams: z.array(TeamSchema).min(1).max(200).optional(),
  members: z.array(OrgMemberSchema).min(1).max(5000).optional(),
  projects: z.array(ProjectSchema).max(2000).optional(),
  tasks: z.array(TaskItemSchema).max(10000).optional(),
  appRules: z.array(AppRuleSchema).max(5000).optional(),
});

export const ActivateLicenseReqSchema = z.object({
  keyId: z.string().trim().min(3).max(128),
});

export const MemberRolePatchSchema = z.object({
  memberId: z.string().trim().min(1).max(128),
  role: RoleSchema.optional(),
  teamId: z.string().trim().min(1).max(64).optional(),
});

export const AdminLicenseCreateSchema = z.object({
  keyId: z.string().trim().max(128).optional(),
  plan: z.enum(["free", "pro", "enterprise"]).optional().default("pro"),
  maxSeats: z.coerce.number().int().min(1).max(10000).optional().default(25),
  daysValid: z.coerce.number().int().min(0).max(3650).nullable().optional().default(null),
  note: z.string().trim().max(500).optional(),
  gumroadOrderId: z.string().trim().max(128).optional(),
});

export const AdminOrgSubPatchSchema = z.object({
  orgId: z.string().trim().min(1).max(128),
  plan: z.enum(["free", "pro", "enterprise"]).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  subscriptionStatus: z.enum(["trial", "active", "past_due", "cancelled"]).optional(),
  maxSeats: z.coerce.number().int().min(1).max(10000).optional(),
  paidSeats: z.coerce.number().int().min(0).max(10000).optional(),
  trialEndsAt: z.number().int().nullable().optional(),
  keyId: z.string().trim().max(128).optional(),
});

export const AdminOrgActionSchema = z.object({
  orgId: z.string().trim().min(1).max(128),
  action: z.enum([
    "extend_trial",
    "force_verify",
    "resend_otp",
    "grant_access",
    "revoke_access",
  ]),
  days: z.coerce.number().int().min(1).max(365).optional().default(7),
});

export const FeedbackCategorySchema = z.enum([
  "feature_request",
  "workflow_ai",
  "ux_improvement",
  "bug_report",
]);
export type FeedbackCategory = z.infer<typeof FeedbackCategorySchema>;

export const FeedbackPrioritySchema = z.enum(["normal", "important", "critical"]);
export type FeedbackPriority = z.infer<typeof FeedbackPrioritySchema>;

export const FeedbackStatusSchema = z.enum([
  "new",
  "planned",
  "in_progress",
  "shipped",
  "archived",
]);
export type FeedbackStatus = z.infer<typeof FeedbackStatusSchema>;

export const FeedbackSubmitReqSchema = z.object({
  category: FeedbackCategorySchema.optional().default("feature_request"),
  priority: FeedbackPrioritySchema.optional().default("normal"),
  message: z.string().trim().min(3).max(2000),
  pagePath: z.string().trim().max(160).optional(),
  lang: SupportedAppLangSchema.optional().default("en"),
});

export const AdminFeedbackPatchSchema = z.object({
  id: z.string().trim().min(1).max(128),
  status: FeedbackStatusSchema.optional(),
  adminReply: z.string().trim().max(1500).nullable().optional(),
});

export interface FeedbackItemRecord {
  id: string;
  orgId: string;
  orgName: string;
  inviteCode: string;
  plan: "free" | "pro" | "enterprise";
  memberCount: number;
  authorId: string;
  authorName: string;
  authorEmail: string;
  authorRole: z.infer<typeof RoleSchema>;
  category: FeedbackCategory;
  priority: FeedbackPriority;
  message: string;
  pagePath?: string;
  lang: SupportedAppLang;
  status: FeedbackStatus;
  adminReply?: string | null;
  repliedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}
