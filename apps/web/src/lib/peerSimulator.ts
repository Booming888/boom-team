import { PeerPresence } from "@pulselite/protocol";
import {
  buildDemoSandbox,
  isDemoSandboxPersisted,
  resetDemoSandbox,
  setDemoSandboxPersisted,
} from "./demoSandbox";

export function isSimulatorEnabled(): boolean {
  return isDemoSandboxPersisted();
}

export async function seedVirtualPeersIntoVault(): Promise<PeerPresence[]> {
  setDemoSandboxPersisted(true);
  const sandbox = buildDemoSandbox();
  return sandbox.peers;
}

export async function disableVirtualSimulator(): Promise<void> {
  setDemoSandboxPersisted(false);
  resetDemoSandbox();
}

export function getSimulatedLivePeers(): PeerPresence[] {
  return buildDemoSandbox().peers;
}
