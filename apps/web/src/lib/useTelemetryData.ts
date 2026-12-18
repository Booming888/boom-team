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
import { db, getDbMutationEpoch, StoredInterval, SyncWatermark } from "./db";
import { DemoSandboxData } from "./demoSandbox";
import { useWorkspace } from "./workspaceContext";

export interface TelemetryDataState {
  loading: boolean;
  intervals: StoredInterval[];
  screenshots: ScreenshotMeta[];
  manualRequests: ManualTimeRequest[];
  projects: Project[];
  tasks: TaskItem[];
  appRules: AppRule[];
  watermarks: SyncWatermark[];
}

const INITIAL_TELEMETRY_STATE: TelemetryDataState = {
  loading: true,
  intervals: [],
  screenshots: [],
  manualRequests: [],
  projects: [],
  tasks: [],
  appRules: DEFAULT_APP_CATALOG,
  watermarks: [],
};

let storeState: TelemetryDataState = INITIAL_TELEMETRY_STATE;
let loadedKey = "";
let inFlightKey = "";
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

function ensureDemoSnapshot(demoSandbox: DemoSandboxData, targetKey: string): void {
  if (loadedKey === targetKey) return;
  loadedKey = targetKey;
  inFlightKey = "";
  storeState = {
    loading: false,
    intervals: [...demoSandbox.intervals],
    screenshots: [...demoSandbox.screenshots],
    manualRequests: [...demoSandbox.manualRequests],
    projects: [...demoSandbox.projects],
    tasks: [...demoSandbox.tasks],
    appRules: [...demoSandbox.appRules],
    watermarks: [...demoSandbox.watermarks],
  };
  notifySubscribers();
}

function ensureRealSnapshot(targetKey: string): void {
  if (loadedKey === targetKey || inFlightKey === targetKey) return;
  inFlightKey = targetKey;

  void (async () => {
    try {
      const [intervals, screenshots, manualRequests, projects, tasks, rules, watermarks] =
        await Promise.all([
          db.intervals.toArray(),
          db.screenshots.toArray(),
          db.manualRequests.toArray(),
          db.projects.toArray(),
          db.tasks.toArray(),
          db.appRules.toArray(),
          db.watermarks.toArray(),
        ]);
      if (inFlightKey !== targetKey) return;
      loadedKey = targetKey;
      inFlightKey = "";
      storeState = {
        loading: false,
        intervals,
        screenshots,
        manualRequests,
        projects,
        tasks,
        appRules: rules.length ? rules : DEFAULT_APP_CATALOG,
        watermarks,
      };
      notifySubscribers();
    } catch {
      if (inFlightKey === targetKey) {
        inFlightKey = "";
      }
    }
  })();
}

/**
 * Shared singleton telemetry hook: deduplicates IndexedDB reads across TopFilterBar,
 * Interval Summary Chat Box, and the active route into ONE single read & shared reference,
 * and makes route-to-route navigation 0 ms instant when vaultVersion is unchanged.
 */
export function useTelemetryData(): TelemetryDataState {
  const { simulatorActive, demoSandbox, vaultVersion } = useWorkspace();
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const mutationEpoch = getDbMutationEpoch();
  const targetKey =
    simulatorActive && demoSandbox
      ? `sim:${vaultVersion}`
      : `real:${vaultVersion}:${mutationEpoch}`;

  useEffect(() => {
    if (simulatorActive && demoSandbox) {
      ensureDemoSnapshot(demoSandbox, targetKey);
    } else {
      ensureRealSnapshot(targetKey);
    }
  }, [simulatorActive, demoSandbox, targetKey]);

  if (simulatorActive && demoSandbox && loadedKey !== targetKey) {
    return {
      loading: false,
      intervals: demoSandbox.intervals,
      screenshots: demoSandbox.screenshots,
      manualRequests: demoSandbox.manualRequests,
      projects: demoSandbox.projects,
      tasks: demoSandbox.tasks,
      appRules: demoSandbox.appRules,
      watermarks: demoSandbox.watermarks,
    };
  }

  return state;
}
