"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AiSummaryHorizon, OrgMember, PeerPresence } from "@pulselite/protocol";
import { db, getPreviousDateRange, scopedMembersForViewer, WorkspaceSession } from "./db";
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
  sidebarCollapsed: boolean;
  commandPaletteOpen: boolean;
  aiChatOpen: boolean;
  aiQuickRequest: AiQuickSummaryRequest | null;
  setSelectedDate: (d: string) => void;
  setDatePreset: (p: DatePreset) => void;
  setDateRange: (from: string, to: string) => void;
  setCompareEnabled: (v: boolean) => void;
  setSelectedEmployeeId: (id: string) => void;
  toggleSidebarCollapsed: () => void;
  setCommandPaletteOpen: (v: boolean) => void;
  setAiChatOpen: (v: boolean) => void;
  openAiSummaryChat: (opts?: Omit<AiQuickSummaryRequest, "id">) => void;
  toggleSimulator: () => Promise<void>;
  enterDemoMode: () => Promise<void>;
  exitDemoMode: () => Promise<void>;
  completeWorkspaceSetup: () => Promise<void>;
  signOutWorkspace: () => Promise<void>;
  refreshVault: () => Promise<void>;
  bumpDemoVersion: () => void;
  vaultVersion: number;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function offsetDateIso(daysDelta: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysDelta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function todayIso(): string {
  return offsetDateIso(0);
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

  const setSelectedDate = useCallback((d: string) => {
    setSelectedDateState(d);
    setDateFrom(d);
    setDateTo(d);
    setDatePresetState(d === todayIso() ? "today" : "custom");
  }, []);

  const setDateRange = useCallback((from: string, to: string) => {
    setDateFrom(from);
    setDateTo(to);
    setSelectedDateState(to || from);
    setDatePresetState("custom");
  }, []);

  const setDatePreset = useCallback((p: DatePreset) => {
    setDatePresetState(p);
    const tod = todayIso();
    if (p === "today") {
      setDateFrom(tod);
      setDateTo(tod);
      setSelectedDateState(tod);
    } else if (p === "week") {
      setDateFrom(offsetDateIso(-6));
      setDateTo(tod);
      setSelectedDateState(tod);
    } else if (p === "month") {
      setDateFrom(offsetDateIso(-29));
      setDateTo(tod);
      setSelectedDateState(tod);
    }
  }, []);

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

  const refreshVault = useCallback(async () => {
    const [sess, mems] = await Promise.all([db.sessions.get("active"), db.members.toArray()]);
    // Defensively ignore any legacy sim-jwt-token left from v1.1.4 or earlier
    if (sess && sess.token === "sim-jwt-token") {
      setRealSession(null);
      setRealMembers([]);
    } else {
      setRealSession(sess ?? null);
      setRealMembers(mems);
    }
    setVaultVersion((v) => v + 1);
  }, []);

  // Hydrate initial state + persisted preferences
  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1") {
        setSidebarCollapsed(true);
      }
    } catch {
      // Ignore storage error
    }

    void (async () => {
      const existingSess = await db.sessions.get("active");
      const hasLegacySimSession = existingSess?.token === "sim-jwt-token";
      if (isDemoSandboxPersisted() || hasLegacySimSession) {
        const sb = buildDemoSandbox();
        setSimulatorActive(true);
        setDemoPeers(sb.peers);
        setDemoSandboxPersisted(true);
      }
      await refreshVault();
      setHydrated(true);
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
      onPeers: (peers) => setRealPeers(peers),
      onSyncStatus: (st) => {
        if (st === "connected" || st === "connecting" || st === "disconnected") {
          setRealSyncStatus(st);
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

  // Live ticking timers while in Isolated Sample Demo Mode
  useEffect(() => {
    if (!simulatorActive) return;
    const timer = setInterval(() => {
      setDemoPeers((prev) =>
        (prev.length ? prev : buildDemoSandbox().peers).map((p) => ({
          ...p,
          todayActiveSec: p.state === "idle" ? p.todayActiveSec : p.todayActiveSec + 1,
          lastSeenAt: Math.floor(Date.now() / 1000),
        }))
      );
    }, 1000);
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

  return (
    <WorkspaceContext.Provider
      value={{
        session: activeSession,
        realSession,
        members: activeMembers,
        scopedMembers,
        livePeers: activePeers,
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
        sidebarCollapsed,
        commandPaletteOpen,
        aiChatOpen,
        aiQuickRequest,
        setSelectedDate,
        setDatePreset,
        setDateRange,
        setCompareEnabled,
        setSelectedEmployeeId,
        toggleSidebarCollapsed,
        setCommandPaletteOpen,
        setAiChatOpen,
        openAiSummaryChat,
        toggleSimulator,
        enterDemoMode,
        exitDemoMode,
        completeWorkspaceSetup,
        signOutWorkspace,
        refreshVault,
        bumpDemoVersion,
        vaultVersion,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ctx;
}
