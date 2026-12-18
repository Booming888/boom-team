"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  AiSummaryHorizon,
  OrgMember,
  PeerPresence,
  WorkingHoursCalcScope,
  WorkScheduleOptions,
} from "@pulselite/protocol";
import {
  bumpDbMutationEpoch,
  clearFastBootSnapshot,
  computeScheduledShiftHours,
  db,
  detectLocalTimeZone,
  formatLocalDateIso,
  getPreviousDateRange,
  offsetCalendarDateIso,
  readFastBootSnapshot,
  readSessionStorageBackup,
  resetOrgConfigFreshness,
  resolveEffectiveTimeZone,
  scopedMembersForViewer,
  writeFastBootSnapshot,
  writeSessionStorageBackup,
  WorkspaceSession,
} from "./db";
import {
  buildDemoSandbox,
  DemoSandboxData,
  isDemoSandboxPersisted,
  resetDemoSandbox,
  setDemoSandboxPersisted,
} from "./demoSandbox";
import { pullRemoteOrgConfig, resolveApiBaseUrl } from "./orgApi";
import { webrtcSync } from "./webrtcSync";

export type DatePreset = "today" | "week" | "month" | "custom";

export interface AiQuickSummaryRequest {
  id: number;
  horizon?: AiSummaryHorizon;
  prompt?: string;
  employeeId?: string;
  autoSend?: boolean;
  tab?: "feed" | "feedback";
}

const SIDEBAR_COLLAPSED_KEY = "boomteam_sidebar_collapsed";

interface WorkspaceContextValue {
  session: WorkspaceSession | null;
  realSession: WorkspaceSession | null;
  members: OrgMember[];
  scopedMembers: OrgMember[];
  livePeers: PeerPresence[];
  syncStatus: "disconnected" | "connecting" | "connected" | "simulator";
  simulatorActive: boolean;
  demoSandbox: DemoSandboxData | null;
  analyticsUnlocked: boolean;
  hydrated: boolean;
  selectedDate: string;
  dateFrom: string;
  dateTo: string;
  datePreset: DatePreset;
  compareEnabled: boolean;
  previousDateRange: { from: string; to: string; daySpan: number } | null;
  selectedEmployeeId: string;
  calcScope: WorkingHoursCalcScope;
  workSchedule: WorkScheduleOptions;
  effectiveTimeZone: string;
  scheduledShiftHours: number;
  sidebarCollapsed: boolean;
  commandPaletteOpen: boolean;
  aiChatOpen: boolean;
  aiQuickRequest: AiQuickSummaryRequest | null;
  setSelectedDate: (d: string) => void;
  setDatePreset: (p: DatePreset) => void;
  setDateRange: (from: string, to: string) => void;
  setCompareEnabled: (v: boolean) => void;
  setSelectedEmployeeId: (id: string) => void;
  setCalcScope: (scope: WorkingHoursCalcScope) => void;
  toggleSidebarCollapsed: () => void;
  setCommandPaletteOpen: (v: boolean) => void;
  setAiChatOpen: (v: boolean) => void;
  openAiSummaryChat: (opts?: Omit<AiQuickSummaryRequest, "id">) => void;
  toggleSimulator: () => Promise<void>;
  enterDemoMode: () => Promise<void>;
  exitDemoMode: () => Promise<void>;
  completeWorkspaceSetup: () => Promise<void>;
  activateAuthenticatedSession: (session: WorkspaceSession, members: OrgMember[]) => void;
  signOutWorkspace: () => Promise<void>;
  refreshVault: () => Promise<void>;
  bumpDemoVersion: () => void;
  vaultVersion: number;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);
const LivePeersContext = createContext<PeerPresence[]>([]);

function arePeersEquivalent(a: PeerPresence[], b: PeerPresence[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i];
    const p2 = b[i];
    if (
      p1.peerId !== p2.peerId ||
      p1.employeeId !== p2.employeeId ||
      p1.state !== p2.state ||
      p1.currentApp !== p2.currentApp ||
      p1.currentDomain !== p2.currentDomain ||
      p1.currentTitle !== p2.currentTitle ||
      p1.todayActiveSec !== p2.todayActiveSec
    ) {
      return false;
    }
  }
  return true;
}

function todayIsoInTz(tz?: string | null): string {
  return formatLocalDateIso(Math.floor(Date.now() / 1000), tz);
}

function offsetDateIsoInTz(daysDelta: number, tz?: string | null): string {
  return offsetCalendarDateIso(todayIsoInTz(tz), daysDelta);
}

function todayIso(): string {
  return todayIsoInTz(null);
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [realSession, setRealSession] = useState<WorkspaceSession | null>(null);
  const [realMembers, setRealMembers] = useState<OrgMember[]>([]);
  const [realPeers, setRealPeers] = useState<PeerPresence[]>([]);
  const [realSyncStatus, setRealSyncStatus] = useState<"disconnected" | "connecting" | "connected">("disconnected");

  const [simulatorActive, setSimulatorActive] = useState<boolean>(false);
  const [demoPeers, setDemoPeers] = useState<PeerPresence[]>([]);
  const [demoVersion, setDemoVersion] = useState<number>(0);
  const [hydrated, setHydrated] = useState<boolean>(false);

  const [selectedDate, setSelectedDateState] = useState<string>(todayIso);
  const [dateFrom, setDateFrom] = useState<string>(todayIso);
  const [dateTo, setDateTo] = useState<string>(todayIso);
  const [datePreset, setDatePresetState] = useState<DatePreset>("today");
  const [compareEnabled, setCompareEnabled] = useState<boolean>(false);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("ALL");
  const [calcScopeOverride, setCalcScopeOverride] = useState<WorkingHoursCalcScope | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [aiChatOpen, setAiChatOpen] = useState<boolean>(false);
  const [aiQuickRequest, setAiQuickRequest] = useState<AiQuickSummaryRequest | null>(null);
  const [vaultVersion, setVaultVersion] = useState<number>(0);

  const openAiSummaryChat = useCallback((opts?: Omit<AiQuickSummaryRequest, "id">) => {
    setCommandPaletteOpen(false);
    setAiChatOpen(true);
    if (opts && (opts.horizon || opts.prompt || opts.employeeId || opts.autoSend)) {
      setAiQuickRequest({
        id: Date.now() + Math.floor(Math.random() * 1000),
        ...opts,
      });
    }
  }, []);

  const demoSandbox = useMemo<DemoSandboxData | null>(
    () => (simulatorActive ? buildDemoSandbox() : null),
    [simulatorActive, demoVersion]
  );

  const bumpDemoVersion = useCallback(() => {
    setDemoVersion((v) => v + 1);
    setVaultVersion((v) => v + 1);
  }, []);

  const activePolicyTz = useMemo(() => {
    const sess = simulatorActive ? null : realSession;
    return resolveEffectiveTimeZone(sess?.policy?.timezone);
  }, [simulatorActive, realSession]);

  const setSelectedDate = useCallback(
    (d: string) => {
      setSelectedDateState(d);
      setDateFrom(d);
      setDateTo(d);
      setDatePresetState(d === todayIsoInTz(activePolicyTz) ? "today" : "custom");
    },
    [activePolicyTz]
  );

  const setDateRange = useCallback((from: string, to: string) => {
    setDateFrom(from);
    setDateTo(to);
    setSelectedDateState(to || from);
    setDatePresetState("custom");
  }, []);

  const setDatePreset = useCallback(
    (p: DatePreset) => {
      setDatePresetState(p);
      const tod = todayIsoInTz(activePolicyTz);
      if (p === "today") {
        setDateFrom(tod);
        setDateTo(tod);
        setSelectedDateState(tod);
      } else if (p === "week") {
        setDateFrom(offsetDateIsoInTz(-6, activePolicyTz));
        setDateTo(tod);
        setSelectedDateState(tod);
      } else if (p === "month") {
        setDateFrom(offsetDateIsoInTz(-29, activePolicyTz));
        setDateTo(tod);
        setSelectedDateState(tod);
      }
    },
    [activePolicyTz]
  );

  // Keep preset date range aligned when company timezone loads or changes
  useEffect(() => {
    if (datePreset === "custom") return;
    const tod = todayIsoInTz(activePolicyTz);
    if (datePreset === "today") {
      setDateFrom(tod);
      setDateTo(tod);
      setSelectedDateState(tod);
    } else if (datePreset === "week") {
      setDateFrom(offsetDateIsoInTz(-6, activePolicyTz));
      setDateTo(tod);
      setSelectedDateState(tod);
    } else if (datePreset === "month") {
      setDateFrom(offsetDateIsoInTz(-29, activePolicyTz));
      setDateTo(tod);
      setSelectedDateState(tod);
    }
  }, [activePolicyTz, datePreset]);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const activateAuthenticatedSession = useCallback(
    (nextSession: WorkspaceSession, nextMembers: OrgMember[]) => {
      setDemoSandboxPersisted(false);
      resetDemoSandbox();
      setSimulatorActive(false);
      setDemoPeers([]);
      setRealSession(nextSession);
      setRealMembers(nextMembers);
      writeSessionStorageBackup(nextSession, nextMembers);
      writeFastBootSnapshot(nextSession, nextMembers);
      setVaultVersion((v) => v + 1);
    },
    []
  );

  const refreshVault = useCallback(async () => {
    try {
      const idbRead = Promise.all([db.sessions.get("active"), db.members.toArray()]);
      const timed = await Promise.race([
        idbRead,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
      ]);
      if (!timed) {
        const backup = readSessionStorageBackup();
        if (backup) {
          setRealSession(backup.session);
          setRealMembers(backup.members);
        }
        setVaultVersion((v) => v + 1);
        return;
      }
      const [sess, mems] = timed;
      // Defensively ignore any legacy sim-jwt-token left from v1.1.4 or earlier
      if (sess && sess.token === "sim-jwt-token") {
        setRealSession(null);
        setRealMembers([]);
      } else if (sess) {
        setRealSession(sess);
        setRealMembers(mems);
        writeFastBootSnapshot(sess, mems);
        writeSessionStorageBackup(sess, mems);
      } else {
        const backup = readSessionStorageBackup();
        if (backup) {
          setRealSession(backup.session);
          setRealMembers(backup.members);
        } else {
          setRealSession(null);
          setRealMembers([]);
        }
      }
    } catch {
      const backup = readSessionStorageBackup();
      if (backup) {
        setRealSession(backup.session);
        setRealMembers(backup.members);
      }
    }
    setVaultVersion((v) => v + 1);
  }, []);

  // Hydrate initial state + persisted preferences (0 ms synchronous fast-boot + async IndexedDB verification)
  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1") {
        setSidebarCollapsed(true);
      }
    } catch {
      // Ignore storage error
    }

    const demoPersisted = isDemoSandboxPersisted();
    if (demoPersisted) {
      const sb = buildDemoSandbox();
      setSimulatorActive(true);
      setDemoPeers(sb.peers);
      setHydrated(true);
    } else {
      const fastBoot = readSessionStorageBackup() ?? readFastBootSnapshot();
      if (fastBoot) {
        setRealSession(fastBoot.session);
        setRealMembers(fastBoot.members);
        setHydrated(true);
      }
    }

    void (async () => {
      try {
        const existingSess = await Promise.race([
          db.sessions.get("active"),
          new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 2000)),
        ]);
        const hasLegacySimSession = existingSess?.token === "sim-jwt-token";
        if (demoPersisted || hasLegacySimSession) {
          const sb = buildDemoSandbox();
          setSimulatorActive(true);
          setDemoPeers(sb.peers);
          setDemoSandboxPersisted(true);
        } else if (!existingSess && !readSessionStorageBackup()) {
          clearFastBootSnapshot();
        }
        await refreshVault();
      } finally {
        setHydrated(true);
      }
    })();
  }, [refreshVault]);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette and Cmd+J / Ctrl+J for Free Local AI Summary Chatbot
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setAiChatOpen((v) => !v);
      } else if (e.key === "Escape") {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Live WebRTC / Edge sync for real production workspace (never runs in demo mode)
  useEffect(() => {
    if (
      simulatorActive ||
      !realSession?.signalingUrl ||
      !realSession?.orgId ||
      !realSession?.token ||
      realSession.token === "sim-jwt-token"
    ) {
      return;
    }
    const effectiveSigUrl = resolveApiBaseUrl(realSession.signalingUrl);
    if (effectiveSigUrl !== realSession.signalingUrl) {
      void db.sessions.update("active", { signalingUrl: effectiveSigUrl });
    }
    webrtcSync.setListeners({
      onPeers: (peers) =>
        setRealPeers((prev) => (arePeersEquivalent(prev, peers) ? prev : peers)),
      onSyncStatus: (st) => {
        if (st === "connected" || st === "connecting" || st === "disconnected") {
          setRealSyncStatus((prev) => (prev === st ? prev : st));
        }
      },
      onDataCommitted: () => {
        void refreshVault();
      },
    });
    webrtcSync.connect(effectiveSigUrl, realSession.orgId, realSession.token);
    void pullRemoteOrgConfig()
      .then((cfg) => {
        if (cfg) void refreshVault();
      })
      .catch(() => {
        // Keep local IndexedDB vault intact when offline
      });
    return () => {
      webrtcSync.disconnect();
    };
  }, [simulatorActive, realSession?.signalingUrl, realSession?.orgId, realSession?.token, refreshVault]);

  // Low-overhead visibility-aware timers while in Isolated Sample Demo Mode (10s cadence, paused when tab hidden)
  useEffect(() => {
    if (!simulatorActive) return;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setDemoPeers((prev) =>
        (prev.length ? prev : buildDemoSandbox().peers).map((p) => ({
          ...p,
          todayActiveSec: p.state === "idle" ? p.todayActiveSec : p.todayActiveSec + 10,
          lastSeenAt: Math.floor(Date.now() / 1000),
        }))
      );
    }, 10_000);
    return () => clearInterval(timer);
  }, [simulatorActive]);

  // Non-destructive Isolated Demo Mode: NEVER mutates real production IndexedDB!
  const enterDemoMode = useCallback(async () => {
    webrtcSync.disconnect();
    setDemoSandboxPersisted(true);
    const sb = buildDemoSandbox();
    setSimulatorActive(true);
    setDemoPeers(sb.peers);
    setSelectedEmployeeId("ALL");
    setDemoVersion((v) => v + 1);
    setVaultVersion((v) => v + 1);
  }, []);

  // Exits Demo Mode cleanly without deleting real customer production data!
  const exitDemoMode = useCallback(async () => {
    setDemoSandboxPersisted(false);
    resetDemoSandbox();
    setSimulatorActive(false);
    setDemoPeers([]);
    setSelectedEmployeeId("ALL");
    await refreshVault();
  }, [refreshVault]);

  const completeWorkspaceSetup = useCallback(async () => {
    if (simulatorActive) return;
    const cur = await db.sessions.get("active");
    if (!cur) return;
    await db.sessions.update("active", { setupCompleted: true });
    await refreshVault();
  }, [simulatorActive, refreshVault]);

  const signOutWorkspace = useCallback(async () => {
    webrtcSync.disconnect();
    setDemoSandboxPersisted(false);
    resetDemoSandbox();
    clearFastBootSnapshot();
    resetOrgConfigFreshness();
    await db.transaction(
      "rw",
      [db.sessions, db.members, db.projects, db.tasks, db.intervals, db.screenshots, db.manualRequests, db.watermarks],
      async () => {
        await db.sessions.clear();
        await db.members.clear();
        await db.projects.clear();
        await db.tasks.clear();
        await db.intervals.clear();
        await db.screenshots.clear();
        await db.manualRequests.clear();
        await db.watermarks.clear();
      }
    );
    setSimulatorActive(false);
    setDemoPeers([]);
    setRealPeers([]);
    setRealSyncStatus("disconnected");
    setSelectedEmployeeId("ALL");
    bumpDbMutationEpoch();
    await refreshVault();
  }, [refreshVault]);

  const toggleSimulator = useCallback(async () => {
    if (simulatorActive) {
      await exitDemoMode();
    } else {
      await enterDemoMode();
    }
  }, [simulatorActive, exitDemoMode, enterDemoMode]);

  const activeSession = simulatorActive && demoSandbox ? demoSandbox.session : realSession;
  const activeMembers = simulatorActive && demoSandbox ? demoSandbox.members : realMembers;
  const activePeers = simulatorActive ? demoPeers : realPeers;
  const syncStatus: WorkspaceContextValue["syncStatus"] = simulatorActive
    ? "simulator"
    : realSyncStatus;

  const scopedMembers = useMemo(
    () => scopedMembersForViewer(activeMembers, activeSession?.currentUser ?? null),
    [activeMembers, activeSession?.currentUser]
  );

  const analyticsUnlocked = Boolean(simulatorActive || activeSession?.setupCompleted);
  const previousDateRange = useMemo(
    () => getPreviousDateRange(dateFrom, dateTo),
    [dateFrom, dateTo]
  );

  const policyApplyWorkingHours = activeSession?.policy?.applyWorkingHoursToCalculations ?? true;
  useEffect(() => {
    setCalcScopeOverride(null);
  }, [policyApplyWorkingHours, activeSession?.orgId]);

  const calcScope: WorkingHoursCalcScope =
    calcScopeOverride ?? (policyApplyWorkingHours ? "working_hours" : "all_24h");

  const setCalcScope = useCallback((scope: WorkingHoursCalcScope) => {
    setCalcScopeOverride(scope);
  }, []);

  const resolvedTz = useMemo(
    () => resolveEffectiveTimeZone(activeSession?.policy?.timezone),
    [activeSession?.policy?.timezone]
  );
  const effectiveTimeZone = useMemo(
    () => resolvedTz || detectLocalTimeZone(),
    [resolvedTz]
  );

  const workSchedule = useMemo<WorkScheduleOptions>(
    () => ({
      timezone: resolvedTz,
      workStart: activeSession?.policy?.workStart || "09:00",
      workEnd: activeSession?.policy?.workEnd || "18:00",
      breakEnabled: Boolean(activeSession?.policy?.breakEnabled),
      breakStart: activeSession?.policy?.breakStart || "12:00",
      breakEnd: activeSession?.policy?.breakEnd || "13:00",
      workDays: activeSession?.policy?.workDays ?? [1, 2, 3, 4, 5],
      scope: calcScope,
    }),
    [
      resolvedTz,
      activeSession?.policy?.workStart,
      activeSession?.policy?.workEnd,
      activeSession?.policy?.breakEnabled,
      activeSession?.policy?.breakStart,
      activeSession?.policy?.breakEnd,
      activeSession?.policy?.workDays,
      calcScope,
    ]
  );

  const scheduledShiftHours = useMemo(
    () =>
      computeScheduledShiftHours(
        workSchedule.workStart,
        workSchedule.workEnd,
        workSchedule.breakEnabled,
        workSchedule.breakStart,
        workSchedule.breakEnd
      ),
    [
      workSchedule.workStart,
      workSchedule.workEnd,
      workSchedule.breakEnabled,
      workSchedule.breakStart,
      workSchedule.breakEnd,
    ]
  );

  // Stable base peers snapshot for legacy consumers so WorkspaceContext does not thrash on counter ticks
  const basePeersSnapshot = useMemo(
    () => (simulatorActive && demoSandbox ? demoSandbox.peers : realPeers),
    [simulatorActive, demoSandbox, realPeers]
  );

  const contextValue = useMemo<WorkspaceContextValue>(
    () => ({
      session: activeSession,
      realSession,
      members: activeMembers,
      scopedMembers,
      livePeers: basePeersSnapshot,
      syncStatus,
      simulatorActive,
      demoSandbox,
      analyticsUnlocked,
      hydrated,
      selectedDate,
      dateFrom,
      dateTo,
      datePreset,
      compareEnabled,
      previousDateRange,
      selectedEmployeeId,
      calcScope,
      workSchedule,
      effectiveTimeZone,
      scheduledShiftHours,
      sidebarCollapsed,
      commandPaletteOpen,
      aiChatOpen,
      aiQuickRequest,
      setSelectedDate,
      setDatePreset,
      setDateRange,
      setCompareEnabled,
      setSelectedEmployeeId,
      setCalcScope,
      toggleSidebarCollapsed,
      setCommandPaletteOpen,
      setAiChatOpen,
      openAiSummaryChat,
      toggleSimulator,
      enterDemoMode,
      exitDemoMode,
      completeWorkspaceSetup,
      activateAuthenticatedSession,
      signOutWorkspace,
      refreshVault,
      bumpDemoVersion,
      vaultVersion,
    }),
    [
      activeSession,
      realSession,
      activeMembers,
      scopedMembers,
      basePeersSnapshot,
      syncStatus,
      simulatorActive,
      demoSandbox,
      analyticsUnlocked,
      hydrated,
      selectedDate,
      dateFrom,
      dateTo,
      datePreset,
      compareEnabled,
      previousDateRange,
      selectedEmployeeId,
      calcScope,
      workSchedule,
      effectiveTimeZone,
      scheduledShiftHours,
      sidebarCollapsed,
      commandPaletteOpen,
      aiChatOpen,
      aiQuickRequest,
      setSelectedDate,
      setDatePreset,
      setDateRange,
      setCompareEnabled,
      setSelectedEmployeeId,
      setCalcScope,
      toggleSidebarCollapsed,
      setCommandPaletteOpen,
      setAiChatOpen,
      openAiSummaryChat,
      toggleSimulator,
      enterDemoMode,
      exitDemoMode,
      completeWorkspaceSetup,
      activateAuthenticatedSession,
      signOutWorkspace,
      refreshVault,
      bumpDemoVersion,
      vaultVersion,
    ]
  );

  return (
    <WorkspaceContext.Provider value={contextValue}>
      <LivePeersContext.Provider value={activePeers}>
        {children}
      </LivePeersContext.Provider>
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}

export function useLivePeers(): PeerPresence[] {
  return useContext(LivePeersContext);
}
