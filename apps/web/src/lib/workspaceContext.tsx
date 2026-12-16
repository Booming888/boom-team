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

interface WorkspaceContextValue {
  session: WorkspaceSession | null;
  members: OrgMember[];
  scopedMembers: OrgMember[];
  livePeers: PeerPresence[];
  syncStatus: "disconnected" | "connecting" | "connected" | "simulator";
  simulatorActive: boolean;
  analyticsUnlocked: boolean;
  selectedDate: string;
  selectedEmployeeId: string;
  setSelectedDate: (d: string) => void;
  setSelectedEmployeeId: (id: string) => void;
  toggleSimulator: () => Promise<void>;
  enterDemoMode: () => Promise<void>;
  completeWorkspaceSetup: () => Promise<void>;
  signOutWorkspace: () => Promise<void>;
  refreshVault: () => Promise<void>;
  vaultVersion: number;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<WorkspaceSession | null>(null);
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [livePeers, setLivePeers] = useState<PeerPresence[]>([]);
  const [syncStatus, setSyncStatus] = useState<WorkspaceContextValue["syncStatus"]>("disconnected");
  const [simulatorActive, setSimulatorActive] = useState<boolean>(false);
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>("ALL");
  const [vaultVersion, setVaultVersion] = useState<number>(0);

  const refreshVault = useCallback(async () => {
    const [sess, mems] = await Promise.all([db.sessions.get("active"), db.members.toArray()]);
    setSession(sess ?? null);
    setMembers(mems);
    setVaultVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    void (async () => {
      if (isSimulatorEnabled()) {
        setSimulatorActive(true);
        setSyncStatus("simulator");
        const peers = await seedVirtualPeersIntoVault();
        setLivePeers(peers);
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
        selectedEmployeeId,
        setSelectedDate,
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
