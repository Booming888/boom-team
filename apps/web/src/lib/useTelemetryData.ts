"use client";

import { useEffect, useState } from "react";
import {
  AppRule,
  DEFAULT_APP_CATALOG,
  ManualTimeRequest,
  Project,
  ScreenshotMeta,
  TaskItem,
} from "@pulselite/protocol";
import { db, StoredInterval, SyncWatermark } from "./db";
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

export function useTelemetryData(): TelemetryDataState {
  const { simulatorActive, demoSandbox, vaultVersion } = useWorkspace();
  const [state, setState] = useState<TelemetryDataState>({
    loading: true,
    intervals: [],
    screenshots: [],
    manualRequests: [],
    projects: [],
    tasks: [],
    appRules: DEFAULT_APP_CATALOG,
    watermarks: [],
  });

  useEffect(() => {
    let active = true;

    if (simulatorActive && demoSandbox) {
      setState({
        loading: false,
        intervals: [...demoSandbox.intervals],
        screenshots: [...demoSandbox.screenshots],
        manualRequests: [...demoSandbox.manualRequests],
        projects: [...demoSandbox.projects],
        tasks: [...demoSandbox.tasks],
        appRules: [...demoSandbox.appRules],
        watermarks: [...demoSandbox.watermarks],
      });
      return () => {
        active = false;
      };
    }

    void (async () => {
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
      if (!active) return;
      setState({
        loading: false,
        intervals,
        screenshots,
        manualRequests,
        projects,
        tasks,
        appRules: rules.length ? rules : DEFAULT_APP_CATALOG,
        watermarks,
      });
    })();

    return () => {
      active = false;
    };
  }, [simulatorActive, demoSandbox, vaultVersion]);

  return state;
}
