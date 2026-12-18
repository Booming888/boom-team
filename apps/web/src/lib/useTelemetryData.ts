"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  AppRule,
  DEFAULT_APP_CATALOG,
  ManualTimeRequest,
  Project,
  ScreenshotMeta,
  TaskItem,
} from "@pulselite/protocol";
import {
  db,
  getDbMutationEpoch,
  parseLocalDateBounds,
  StoredInterval,
  SyncWatermark,
} from "./db";
import { DemoSandboxData } from "./demoSandbox";
import { useWorkspace } from "./workspaceContext";

export interface TelemetryDataState {
  loading: boolean;
  intervals: StoredInterval[];
  screenshots: ScreenshotMeta[];
  intervalsByEmployee: ReadonlyMap<string, StoredInterval[]>;
  screenshotsByEmployee: ReadonlyMap<string, ScreenshotMeta[]>;
  manualRequests: ManualTimeRequest[];
  projects: Project[];
  tasks: TaskItem[];
  appRules: AppRule[];
  watermarks: SyncWatermark[];
}

const EMPTY_INTERVALS_MAP: ReadonlyMap<string, StoredInterval[]> = new Map();
const EMPTY_SCREENSHOTS_MAP: ReadonlyMap<string, ScreenshotMeta[]> = new Map();

function buildIntervalsByEmployeeMap(
  intervals: ReadonlyArray<StoredInterval>
): ReadonlyMap<string, StoredInterval[]> {
  const map = new Map<string, StoredInterval[]>();
  for (let i = 0; i < intervals.length; i++) {
    const iv = intervals[i]!;
    const bucket = map.get(iv.employeeId);
    if (bucket) {
      bucket.push(iv);
    } else {
      map.set(iv.employeeId, [iv]);
    }
  }
  return map;
}

function buildScreenshotsByEmployeeMap(
  screenshots: ReadonlyArray<ScreenshotMeta>
): ReadonlyMap<string, ScreenshotMeta[]> {
  const map = new Map<string, ScreenshotMeta[]>();
  for (let i = 0; i < screenshots.length; i++) {
    const s = screenshots[i]!;
    const bucket = map.get(s.employeeId);
    if (bucket) {
      bucket.push(s);
    } else {
      map.set(s.employeeId, [s]);
    }
  }
  return map;
}

const INITIAL_TELEMETRY_STATE: TelemetryDataState = {
  loading: true,
  intervals: [],
  screenshots: [],
  intervalsByEmployee: EMPTY_INTERVALS_MAP,
  screenshotsByEmployee: EMPTY_SCREENSHOTS_MAP,
  manualRequests: [],
  projects: [],
  tasks: [],
  appRules: DEFAULT_APP_CATALOG,
  watermarks: [],
};

const EMPTY_READY_TELEMETRY_STATE: TelemetryDataState = {
  ...INITIAL_TELEMETRY_STATE,
  loading: false,
};

let storeState: TelemetryDataState = INITIAL_TELEMETRY_STATE;
let loadedKey = "";
let loadedIvRange = { start: Number.POSITIVE_INFINITY, end: 0 };
let loadedShotRange = { start: Number.POSITIVE_INFINITY, end: 0 };
let inFlightSignature = "";
const subscribers = new Set<() => void>();

function notifySubscribers(): void {
  for (const listener of subscribers) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

function getSnapshot(): TelemetryDataState {
  return storeState;
}

function getServerSnapshot(): TelemetryDataState {
  return INITIAL_TELEMETRY_STATE;
}

function ensureEmptyGuestSnapshot(targetKey: string): void {
  if (loadedKey === targetKey) return;
  loadedKey = targetKey;
  loadedIvRange = { start: Number.POSITIVE_INFINITY, end: 0 };
  loadedShotRange = { start: Number.POSITIVE_INFINITY, end: 0 };
  inFlightSignature = "";
  storeState = EMPTY_READY_TELEMETRY_STATE;
  notifySubscribers();
}

function ensureDemoSnapshot(demoSandbox: DemoSandboxData, targetKey: string): void {
  if (loadedKey === targetKey) return;
  loadedKey = targetKey;
  loadedIvRange = { start: 0, end: Number.POSITIVE_INFINITY };
  loadedShotRange = { start: 0, end: Number.POSITIVE_INFINITY };
  inFlightSignature = "";
  const ivCopy = [...demoSandbox.intervals];
  const shotCopy = [...demoSandbox.screenshots];
  storeState = {
    loading: false,
    intervals: ivCopy,
    screenshots: shotCopy,
    intervalsByEmployee: buildIntervalsByEmployeeMap(ivCopy),
    screenshotsByEmployee: buildScreenshotsByEmployeeMap(shotCopy),
    manualRequests: [...demoSandbox.manualRequests],
    projects: [...demoSandbox.projects],
    tasks: [...demoSandbox.tasks],
    appRules: [...demoSandbox.appRules],
    watermarks: [...demoSandbox.watermarks],
  };
  notifySubscribers();
}

interface IndexedWindowRequest {
  ivStartSec: number;
  ivEndSec: number;
  shotStartSec: number;
  shotEndSec: number;
}

function computeRequestedWindow(
  dateFrom: string,
  dateTo: string,
  compareEnabled: boolean,
  previousFrom: string | null,
  timeZone?: string | null
): IndexedWindowRequest {
  const nowSec = Math.floor(Date.now() / 1000);
  const earliestIso =
    compareEnabled && previousFrom && previousFrom < dateFrom ? previousFrom : dateFrom;
  const startBounds = parseLocalDateBounds(earliestIso, timeZone);
  const endBounds = parseLocalDateBounds(dateTo, timeZone);

  const rawStartSec = startBounds ? startBounds.startSec : nowSec - 14 * 86400;
  const rawEndSec = endBounds ? endBounds.endExclusiveSec : nowSec + 86400;
  const upperBoundSec = Math.max(rawEndSec, nowSec) + 2 * 86400;

  return {
    // Always preload at least 32 days of lightweight intervals (covers Today, 7d, 30d, Sparklines, & Interval Reports)
    ivStartSec: Math.max(0, Math.min(rawStartSec - 9 * 86400, nowSec - 32 * 86400)),
    ivEndSec: upperBoundSec,
    // Strictly scope heavy base64 WebP screenshots to the active date window (+2d timezone safety buffer)
    shotStartSec: Math.max(0, rawStartSec - 2 * 86400),
    shotEndSec: upperBoundSec,
  };
}

function ensureRealSnapshot(targetKey: string, reqWindow: IndexedWindowRequest): void {
  const sameVaultEpoch = loadedKey === targetKey;
  const ivCovered =
    sameVaultEpoch &&
    reqWindow.ivStartSec >= loadedIvRange.start &&
    reqWindow.ivEndSec <= loadedIvRange.end;
  const shotCovered =
    sameVaultEpoch &&
    reqWindow.shotStartSec >= loadedShotRange.start &&
    reqWindow.shotEndSec <= loadedShotRange.end;

  if (ivCovered && shotCovered) {
    return;
  }

  const nextIvStart = sameVaultEpoch
    ? Math.min(loadedIvRange.start, reqWindow.ivStartSec)
    : reqWindow.ivStartSec;
  const nextIvEnd = sameVaultEpoch
    ? Math.max(loadedIvRange.end, reqWindow.ivEndSec)
    : reqWindow.ivEndSec;
  const nextShotStart = sameVaultEpoch
    ? Math.min(loadedShotRange.start, reqWindow.shotStartSec)
    : reqWindow.shotStartSec;
  const nextShotEnd = sameVaultEpoch
    ? Math.max(loadedShotRange.end, reqWindow.shotEndSec)
    : reqWindow.shotEndSec;

  const sig = `${targetKey}|${nextIvStart}:${nextIvEnd}|${nextShotStart}:${nextShotEnd}`;
  if (inFlightSignature === sig) return;
  inFlightSignature = sig;

  void (async () => {
    try {
      if (sameVaultEpoch) {
        // Same vault epoch (user expanded date filter): skip re-reading static config/watermark tables
        const [intervals, screenshots] = await Promise.all([
          ivCovered
            ? Promise.resolve(storeState.intervals)
            : db.intervals
                .where("startedAt")
                .between(nextIvStart, nextIvEnd, true, true)
                .toArray(),
          shotCovered
            ? Promise.resolve(storeState.screenshots)
            : db.screenshots
                .where("capturedAt")
                .between(nextShotStart, nextShotEnd, true, true)
                .toArray(),
        ]);
        if (inFlightSignature !== sig) return;
        loadedIvRange = { start: nextIvStart, end: nextIvEnd };
        loadedShotRange = { start: nextShotStart, end: nextShotEnd };
        inFlightSignature = "";
        storeState = {
          ...storeState,
          loading: false,
          intervals,
          screenshots,
          intervalsByEmployee: ivCovered
            ? storeState.intervalsByEmployee
            : buildIntervalsByEmployeeMap(intervals),
          screenshotsByEmployee: shotCovered
            ? storeState.screenshotsByEmployee
            : buildScreenshotsByEmployeeMap(screenshots),
        };
        notifySubscribers();
        return;
      }

      const [intervals, screenshots, manualRequests, projects, tasks, rules, watermarks] =
        await Promise.all([
          db.intervals
            .where("startedAt")
            .between(nextIvStart, nextIvEnd, true, true)
            .toArray(),
          db.screenshots
            .where("capturedAt")
            .between(nextShotStart, nextShotEnd, true, true)
            .toArray(),
          db.manualRequests.toArray(),
          db.projects.toArray(),
          db.tasks.toArray(),
          db.appRules.toArray(),
          db.watermarks.toArray(),
        ]);
      if (inFlightSignature !== sig) return;
      loadedKey = targetKey;
      loadedIvRange = { start: nextIvStart, end: nextIvEnd };
      loadedShotRange = { start: nextShotStart, end: nextShotEnd };
      inFlightSignature = "";
      storeState = {
        loading: false,
        intervals,
        screenshots,
        intervalsByEmployee: buildIntervalsByEmployeeMap(intervals),
        screenshotsByEmployee: buildScreenshotsByEmployeeMap(screenshots),
        manualRequests,
        projects,
        tasks,
        appRules: rules.length ? rules : DEFAULT_APP_CATALOG,
        watermarks,
      };
      notifySubscribers();
    } catch {
      if (inFlightSignature === sig) {
        inFlightSignature = "";
      }
    }
  })();
}

/**
 * Shared singleton telemetry hook with B-tree indexed date-window loading:
 * - Complexity is O(Active Date Window) instead of O(All-Time History), scaling cleanly to 50+ employees & multi-year vaults.
 * - Switching Today <-> 7 Days <-> 30 Days reuses the preloaded interval envelope in 0 ms.
 * - Unauthenticated guests skip IndexedDB completely.
 */
export function useTelemetryData(): TelemetryDataState {
  const {
    session,
    hydrated,
    simulatorActive,
    demoSandbox,
    vaultVersion,
    dateFrom,
    dateTo,
    compareEnabled,
    previousDateRange,
    workSchedule,
  } = useWorkspace();
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const mutationEpoch = getDbMutationEpoch();
  const isGuest = hydrated && !simulatorActive && !session;
  const targetKey =
    simulatorActive && demoSandbox
      ? `sim:${vaultVersion}`
      : isGuest
        ? "guest:empty"
        : `real:${vaultVersion}:${mutationEpoch}`;

  const prevFrom = previousDateRange?.from ?? null;
  const tz = workSchedule.timezone;

  useEffect(() => {
    if (simulatorActive && demoSandbox) {
      ensureDemoSnapshot(demoSandbox, targetKey);
      return;
    }
    if (isGuest) {
      ensureEmptyGuestSnapshot(targetKey);
      return;
    }
    if (!session && !hydrated) {
      return;
    }
    const reqWindow = computeRequestedWindow(dateFrom, dateTo, compareEnabled, prevFrom, tz);
    ensureRealSnapshot(targetKey, reqWindow);
  }, [
    simulatorActive,
    demoSandbox,
    isGuest,
    session,
    hydrated,
    targetKey,
    dateFrom,
    dateTo,
    compareEnabled,
    prevFrom,
    tz,
  ]);

  if (simulatorActive && demoSandbox && loadedKey !== targetKey) {
    return {
      loading: false,
      intervals: demoSandbox.intervals,
      screenshots: demoSandbox.screenshots,
      intervalsByEmployee: buildIntervalsByEmployeeMap(demoSandbox.intervals),
      screenshotsByEmployee: buildScreenshotsByEmployeeMap(demoSandbox.screenshots),
      manualRequests: demoSandbox.manualRequests,
      projects: demoSandbox.projects,
      tasks: demoSandbox.tasks,
      appRules: demoSandbox.appRules,
      watermarks: demoSandbox.watermarks,
    };
  }

  return state;
}
