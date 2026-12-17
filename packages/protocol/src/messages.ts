import { z } from "zod";
import {
  ActivityInterval,
  AppRuleSchema,
  IntervalTuple,
  IntervalTupleSchema,
  ManualTimeRequestSchema,
  PeerPresenceSchema,
  ProjectSchema,
  ScreenshotMetaSchema,
  TaskItemSchema,
  TrackingPolicySchema,
} from "./models.js";

// ---- Ephemeral WebSocket Signaling Messages (Tier 2) ----

export const WsAuthHelloSchema = z.object({
  type: z.literal("AUTH_HELLO"),
  token: z.string().min(1),
  clientKind: z.enum(["agent", "web"]),
  currentApp: z.string().nullable().optional(),
  currentDomain: z.string().nullable().optional(),
});

export const WsPresencePingSchema = z.object({
  type: z.literal("PRESENCE_PING"),
  state: z.enum(["active", "meeting", "idle", "paused", "offline"]),
  currentApp: z.string().nullable(),
  currentDomain: z.string().nullable(),
  projectId: z.string().nullable(),
  todayActiveSec: z.number().int().nonnegative(),
});

export const WsPeerListSchema = z.object({
  type: z.literal("PEER_LIST"),
  peers: z.array(PeerPresenceSchema),
});

export const WsRtcSignalSchema = z.object({
  type: z.literal("RTC_SIGNAL"),
  fromPeerId: z.string().optional(),
  targetPeerId: z.string().min(1),
  signalType: z.enum(["offer", "answer", "ice"]),
  payload: z.unknown(),
});

export const SignalingMessageSchema = z.discriminatedUnion("type", [
  WsAuthHelloSchema,
  WsPresencePingSchema,
  WsPeerListSchema,
  WsRtcSignalSchema,
]);
export type SignalingMessage = z.infer<typeof SignalingMessageSchema>;

// ---- Direct WebRTC DataChannel RPC Protocol (label: "pulselite-sync") ----

export const DcSyncDeltasReqSchema = z.object({
  reqId: z.string().min(1),
  action: z.literal("SYNC_DELTAS_REQ"),
  sinceTimestamp: z.number().int().nonnegative(),
  includeThumbnails: z.boolean().default(true),
});

export const DcSyncDeltasResSchema = z.object({
  reqId: z.string().min(1),
  action: z.literal("SYNC_DELTAS_RES"),
  employeeId: z.string().min(1),
  hasMore: z.boolean(),
  intervals: z.array(IntervalTupleSchema),
  thumbnails: z.array(ScreenshotMetaSchema),
  manualRequests: z.array(ManualTimeRequestSchema),
});

export const DcSyncAckSchema = z.object({
  reqId: z.string().min(1),
  action: z.literal("SYNC_ACK"),
  committedThroughTimestamp: z.number().int().nonnegative(),
});

export const DcFetchFullScreenshotReqSchema = z.object({
  reqId: z.string().min(1),
  action: z.literal("FETCH_FULL_SCREENSHOT_REQ"),
  screenshotId: z.string().min(1),
});

export const DcFetchFullScreenshotResSchema = z.object({
  reqId: z.string().min(1),
  action: z.literal("FETCH_FULL_SCREENSHOT_RES"),
  screenshotId: z.string().min(1),
  chunkIndex: z.number().int().nonnegative(),
  totalChunks: z.number().int().positive(),
  data: z.string(),
  mimeType: z.literal("image/webp").default("image/webp"),
});

export const DcPushOrgConfigSchema = z.object({
  reqId: z.string().min(1),
  action: z.literal("PUSH_ORG_CONFIG"),
  policy: TrackingPolicySchema,
  projects: z.array(ProjectSchema),
  tasks: z.array(TaskItemSchema),
  appRules: z.array(AppRuleSchema),
  manualDecisions: z
    .array(
      z.object({
        id: z.string(),
        status: z.enum(["approved", "rejected"]),
        reviewedBy: z.string(),
      })
    )
    .default([]),
});

export const DcPushOrgConfigAckSchema = z.object({
  reqId: z.string().min(1),
  action: z.literal("PUSH_ORG_CONFIG_ACK"),
  ok: z.boolean(),
  error: z.string().optional(),
});

export const DataChannelMessageSchema = z.discriminatedUnion("action", [
  DcSyncDeltasReqSchema,
  DcSyncDeltasResSchema,
  DcSyncAckSchema,
  DcFetchFullScreenshotReqSchema,
  DcFetchFullScreenshotResSchema,
  DcPushOrgConfigSchema,
  DcPushOrgConfigAckSchema,
]);
export type DataChannelMessage = z.infer<typeof DataChannelMessageSchema>;

export function toIntervalTuple(interval: ActivityInterval): IntervalTuple {
  return [
    interval.startedAt,
    interval.durationSec,
    interval.state,
    interval.processName,
    interval.domain,
    interval.productivityScore,
    interval.projectId,
    interval.taskId,
    interval.windowTitle ?? null,
    interval.fullUrl ?? null,
    interval.idleSec ?? 0,
  ];
}

export function fromIntervalTuple(
  employeeId: string,
  tuple: IntervalTuple
): ActivityInterval {
  return {
    employeeId,
    startedAt: tuple[0],
    durationSec: tuple[1],
    state: tuple[2],
    processName: tuple[3],
    domain: tuple[4],
    productivityScore: tuple[5],
    projectId: tuple[6],
    taskId: tuple[7],
    windowTitle: tuple[8] ?? null,
    fullUrl: tuple[9] ?? null,
    idleSec: tuple[10] ?? 0,
  };
}
