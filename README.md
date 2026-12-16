# PulseLite — Zero-Cloud-Storage Workforce Intelligence Platform

**PulseLite** replicates the **Insightful.io Basic Plan** (Real-Time Pulse, 24-Hour Color-Coded Timelines, Time & Attendance + Manual Time Approvals, Blurred Visual Proof Screenshots, Projects & Auto-Tagging, 200-App Classification Matrix, RBAC, and CSV/PDF Exports) while incurring **near-zero cloud database or media storage costs**.

---

## Architecture Overview

1. **Tier 1 — Employee Local Edge Vault (`apps/agent`)**:
   - Rust + Tauri v2 background collector and `320×420` tray popover.
   - Polls foreground app + privacy-stripped root domain (`tracker.rs`) and HID + WASAPI/CoreAudio/PulseAudio Meeting-Aware idle state (`idle.rs`) every 5 seconds.
   - Coalesces samples into 60-second buckets in `~/.pulselite/vault.db` (SQLite WAL via single Tokio `mpsc` writer) with randomized blurred WebP captures (`capture.rs`).
2. **Tier 2 — Stateless Signaling Edge (`apps/signaling`)**:
   - Cloudflare Worker + Durable Object (`SignalingRoom`) + Cloudflare KV (`ORG_CONFIG_KV`).
   - Stores only compact org/policy/member manifests (`< 15 KB/org`) and relays WebSocket presence/WebRTC signals. **Zero employee telemetry or screenshots ever touch cloud storage.**
3. **Tier 3 — Manager Browser Vault (`apps/web`)**:
   - Next.js 15 static export (`output: 'export'`).
   - Connects via WebRTC DataChannels (`pulselite-sync`) with Two-Phase ACK delta commits into **Dexie IndexedDB** + **OPFS** image cache, plus 1-click `.zip` Workspace Backup/Restore and optional **Google Drive BYOS**.

---

## Local Development

```bash
# 1. Install all workspace dependencies
pnpm install

# 2. Build shared protocol & 200-app catalog
pnpm --filter @pulselite/protocol build

# 3. Start Cloudflare Signaling Worker (optional for local simulator)
pnpm --filter @pulselite/signaling dev

# 4. Start Manager Web PWA (Next.js)
pnpm --filter @pulselite/web dev
```

### Testing End-to-End Without Native Daemons
Open `http://localhost:3000/dashboard` and click **Run Virtual Peer Simulator** in the top navigation bar. This seeds 5 virtual workstations across 2 teams into IndexedDB + OPFS with live ticking timers, full-day intervals, blurred WebP screenshots, and pending manual time claims.

---

## Free-Tier Cloudflare Deployment

1. **Signaling Worker + Durable Object + KV (`apps/signaling`):**
   ```bash
   cd apps/signaling
   npx wrangler kv namespace create ORG_CONFIG_KV
   # Paste returned KV id into apps/signaling/wrangler.toml
   npx wrangler secret put JWT_SECRET
   npx wrangler deploy
   ```
2. **Static Web PWA (`apps/web`):**
   ```bash
   pnpm --filter @pulselite/web build
   npx wrangler pages deploy apps/web/out --project-name pulselite-web
   ```

---

## Desktop Agent Builds

- **Local Rust + Tauri Check:**
  ```bash
  cd apps/agent/src-tauri
  cargo check
  cd ..
  pnpm tauri build
  ```
- **CI Cross-Platform Matrix:** Push tag `agent-v*` to trigger `.github/workflows/release-agent.yml` for Windows (`PulseLite-Setup.exe`), macOS universal (`PulseLite.dmg`), and Linux (`PulseLite.deb` / `.AppImage`) + `latest.json`.

---

## Optional Google Drive BYOS Setup

1. Create a Google Cloud OAuth 2.0 Web Client ID (`drive.file` scope).
2. Open `/settings` in PulseLite, enter your Client ID and shared Drive Folder ID, authorize client-side OAuth, and click **Pull Sync Bundles**.
