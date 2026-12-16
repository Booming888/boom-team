# PulseLite Architecture (`pulselite/`)

> Local-First, Zero-Cloud-Storage Workforce Time-Tracking & Productivity Intelligence Platform (Insightful.io Basic Plan Replica)

## 1. Zero-Cloud-Storage Invariant (3-Tier Architecture)

PulseLite keeps **100% of employee telemetry intervals and screenshot media on customer-controlled storage**, reducing SaaS operator cloud database/object-storage costs to near zero:

1. **Tier 1 — Employee Local Edge Vault (`apps/agent`)**
   - Rust + Tauri v2 background collector + `320x420` tray popover.
   - Polls foreground window/executable + privacy-stripped browser root domain (`tracker.rs`) and HID + Meeting-Aware WASAPI/CoreAudio/PulseAudio idle detection (`idle.rs`) every 5 seconds.
   - Coalesces ticks into deterministic 60-second epoch buckets (`started_at = (unix_now / 60) * 60`) with a monotonic `std::time::Instant` guard (`<= 60s` clamp) serialized through a single Tokio `mpsc` SQLite WAL writer (`~/.pulselite/vault.db`).
   - Captures randomized interval blurred WebP screenshots (`capture.rs`: `1280px` full ~45 KB + `320px` thumb ~8 KB) into `~/.pulselite/captures/{yyyy-mm-dd}/`, pruned by retention policy (`90 days` default).

2. **Tier 2 — Stateless Signaling & Auth Edge (`apps/signaling`)**
   - Cloudflare Worker + Durable Object (`SignalingRoom` per `orgId`) + Cloudflare KV (`ORG_CONFIG_KV`).
   - Stores only compact org/team/policy/project/member manifests (`< 15 KB/org`) and issues HMAC-SHA256 JWTs (`auth.ts`).
   - Relays in-memory WebSocket `PRESENCE_PING` (120B/30s) and WebRTC `RTC_SIGNAL` (SDP/ICE) messages. **Zero employee telemetry or images ever touch cloud storage.**

3. **Tier 3 — Manager Browser Vault (`apps/web`) + Optional Customer BYOS**
   - Next.js 15 static export PWA (`output: 'export'`).
   - Establishes direct encrypted WebRTC DataChannels (`label: "pulselite-sync"`) via hidden Tauri WebView bridge (`syncWorker.ts`) over public STUN (`stun:stun.l.google.com:19302`).
   - Runs a **Two-Phase ACK Delta Sync** protocol (`SYNC_DELTAS_REQ` -> `SYNC_DELTAS_RES` -> atomic Dexie IndexedDB transaction -> `SYNC_ACK`) and streams full-res screenshots into browser **OPFS** on demand (`<= 32 KB` chunks).
   - Supports 1-click `.zip` Workspace Backup/Restore (`backupZip.ts`), optional Google Drive BYOS (`driveByos.ts`), and an in-browser **Virtual Employee Peer Simulator** (`peerSimulator.ts`) for instant E2E verification.

## 2. Monorepo Layout

- `packages/protocol`: Shared TypeScript types, Zod schemas, positional tuple codecs, and 200-entry `appCatalog.ts`.
- `apps/signaling`: Cloudflare Worker, Durable Object `SignalingRoom`, KV routes, and JWT helpers.
- `apps/web`: Next.js 15 static PWA with 8 Insightful.io-replica routes, Dexie IndexedDB, OPFS, Apache ECharts timelines, CSV/PDF export, and `.zip` backup.
- `apps/agent`: Rust + Tauri v2 collector, SQLite WAL engine, tray UI (`tray.tsx`), and WebRTC worker (`syncWorker.ts`).
- `.github/workflows/release-agent.yml`: Cross-platform `.exe`, `.dmg`, `.deb`, `.AppImage` + `latest.json` release matrix.
