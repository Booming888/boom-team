"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { OrgMember, PeerPresence } from "@pulselite/protocol";
import { db, scopedMembersForViewer, WorkspaceSession } from "./db";
import {
  disableVirtualSimulator,
  getSimulatedLivePeers,
  isSimulatorEnabled,
  seedVirtualPeersIntoVault,
} from "./peerSimulator";
import { webrtcSync } from "./webrtcSync";

export type DatePreset = "today" | "week" | "month" | "custom";

interface WorkspaceContextValue {
  session: WorkspaceSession | null;
  members: OrgMember[];
  scopedMembers: OrgMember[];
  livePeers: PeerPresence[];
  syncStatus: "disconnected" | "connecting" | "connected" | "simulator";
  simulatorActive: boolean;
  analyticsUnlocked: boolean;
  selectedDate: string;
  dateFrom: string;
  dateTo: string;
  datePreset: DatePreset;
  selectedEmployeeId: string;
  setSelectedDate: (d: string) => void;
  setDatePreset: (p: DatePreset) => void;
  setDateRange: (from: string, to: string) => void;
  setSelectedEmployeeId: (id: string) => void;
  toggleSimulator: () => Promise<void>;
  enterDemoMode: () => Promise<void>;
  completeWorkspaceSetup: () => Promise<void>;
  signOutWorkspace: () => Promise<void>;
  refreshVault: () => Promise<void>;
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
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [livePeers, setLivePeers] = useState<PeerPresence[]>([]);
  const [syncStatus, setSyncStatus] = useState<WorkspaceContextValue["syncStatus"]>("disconnected");
  const [simulatorActive, setSimulatorActive] = useState<boolean>(false);
  const [selectedDate, setSelectedDateState] = useState<string>(todayIso);
  const [dateFrom, setDateFrom] = useState<string>(todayIso);
  const [dateTo, setDateTo] = useState<string>(todayIso);
  const [datePreset, setDatePresetState] = useState<DatePreset>("today");
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("ALL");
  const [vaultVersion, setVaultVersion] = useState<number>(0);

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

  const refreshVault = useCallback(async () => {
    const [sess, mems] = await Promise.all([db.sessions.get("active"), db.members.toArray()]);
    setSession(sess ?? null);
    setMembers(mems);
    setVaultVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    void (async () => {
      const existingSess = await db.sessions.get("active");
      const hasRealSession = Boolean(existingSess && existingSess.token !== "sim-jwt-token");
      if (isSimulatorEnabled() && !hasRealSession) {
        setSimulatorActive(true);
        setSyncStatus("simulator");
        const peers = await seedVirtualPeersIntoVault();
        setLivePeers(peers);
      } else if (hasRealSession && isSimulatorEnabled()) {
        await disableVirtualSimulator();
      }
      await refreshVault();
    })();
  }, [refreshVault]);

  useEffect(() => {
    if (simulatorActive || !session?.signalingUrl || !session?.orgId || !session?.token || session.token === "sim-jwt-token") {
      return;
    }
    const effectiveSigUrl = session.signalingUrl.includes(".workers.dev")
      ? "https://pulselite-web.pages.dev"
      : session.signalingUrl;
    if (effectiveSigUrl !== session.signalingUrl) {
      void db.sessions.update("active", { signalingUrl: effectiveSigUrl });
    }
    webrtcSync.setListeners({
      onPeers: (peers) => setLivePeers(peers),
      onSyncStatus: (st) => setSyncStatus(st),
      onDataCommitted: () => {
        void refreshVault();
      },
    });
    webrtcSync.connect(effectiveSigUrl, session.orgId, session.token);
    return () => {
      webrtcSync.disconnect();
    };
  }, [simulatorActive, session?.signalingUrl, session?.orgId, session?.token, refreshVault]);

  useEffect(() => {
    if (!simulatorActive) return;
    const timer = setInterval(() => {
      setLivePeers((prev) =>
        (prev.length ? prev : getSimulatedLivePeers()).map((p) => ({
          ...p,
          todayActiveSec: p.state === "idle" ? p.todayActiveSec : p.todayActiveSec + 1,
          lastSeenAt: Math.floor(Date.now() / 1000),
        }))
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [simulatorActive]);

  const enterDemoMode = useCallback(async () => {
    const existingSess = await db.sessions.get("active");
    if (existingSess && existingSess.token !== "sim-jwt-token") {
      // Preserve real company account data; never overwrite a signed-in workspace with sample demo data
      await refreshVault();
      return;
    }
    webrtcSync.disconnect();
    const peers = await seedVirtualPeersIntoVault();
    setSimulatorActive(true);
    setLivePeers(peers);
    setSyncStatus("simulator");
    await refreshVault();
  }, [refreshVault]);

  const completeWorkspaceSetup = useCallback(async () => {
    const cur = await db.sessions.get("active");
    if (!cur) return;
    await db.sessions.update("active", { setupCompleted: true });
    await refreshVault();
  }, [refreshVault]);

  const signOutWorkspace = useCallback(async () => {
    webrtcSync.disconnect();
    await disableVirtualSimulator();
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
    setLivePeers([]);
    setSyncStatus("disconnected");
    await refreshVault();
  }, [refreshVault]);

  const toggleSimulator = useCallback(async () => {
    if (simulatorActive) {
      await signOutWorkspace();
    } else {
      await enterDemoMode();
    }
  }, [simulatorActive, signOutWorkspace, enterDemoMode]);

  const scopedMembers = scopedMembersForViewer(members, session?.currentUser ?? null);
  const analyticsUnlocked = Boolean(simulatorActive || session?.setupCompleted);

  return (
    <WorkspaceContext.Provider
      value={{
        session,
        members,
        scopedMembers,
        livePeers,
        syncStatus,
        simulatorActive,
        analyticsUnlocked,
        selectedDate,
        dateFrom,
        dateTo,
        datePreset,
        selectedEmployeeId,
        setSelectedDate,
        setDatePreset,
        setDateRange,
        setSelectedEmployeeId,
        toggleSimulator,
        enterDemoMode,
        completeWorkspaceSetup,
        signOutWorkspace,
        refreshVault,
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
