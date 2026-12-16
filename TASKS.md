# PulseLite Implementation Checklist (`TASKS.md`)

- [x] **Phase 1 — Workspace Scaffold & Shared Protocol (`packages/protocol`)**
  - Create `ARCHITECTURE.md`, `TASKS.md`, root `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.base.json`.
  - Implement `packages/protocol`: `models.ts`, `messages.ts`, `appCatalog.ts` (200 pre-classified apps/root domains), `index.ts`.
  - Gate: `pnpm --filter @pulselite/protocol build` (Passed; `DEFAULT_APP_CATALOG.length === 200`).

- [x] **Phase 2 — Stateless Signaling Worker (`apps/signaling`)**
  - Implement `wrangler.toml`, `auth.ts`, `orgRoutes.ts`, `signalingRoom.ts`, `index.ts`.
  - Gate: `pnpm --filter @pulselite/signaling typecheck` (Passed; exit `0`).

- [x] **Phase 3 — Manager Web PWA & Zero-Storage Sync Engine (`apps/web`)**
  - Implement `db.ts`, `opfs.ts`, `webrtcSync.ts`, `backupZip.ts`, `driveByos.ts`, `peerSimulator.ts`.
  - Implement `AppShell.tsx`, `TopFilterBar.tsx`, `ActivityTimelineChart.tsx`, `ScreenshotLightbox.tsx`, `ManualTimeModal.tsx`, and all 8 routes (`/login`, `/dashboard`, `/timeline`, `/timesheets`, `/screenshots`, `/projects`, `/download`, `/settings`).
  - Gate: `pnpm --filter @pulselite/web build` + headless Playwright verification with Virtual Employee Peer Simulator across all 8 routes (Passed; zero console/page/HTTP errors).

- [x] **Phase 4 — Rust + Tauri v2 Desktop Agent (`apps/agent`)**
  - Implement `db.rs`, `tracker.rs`, `idle.rs`, `capture.rs`, `commands.rs`, `main.rs`, `tray.tsx`, `syncWorker.ts`.
  - Gate: `pnpm --filter @pulselite/agent build` passed (exit `0`). Note: `cargo check` inside `apps/agent/src-tauri` could not be executed locally because `rustc`/`cargo` is not installed on this Windows host.

- [x] **Phase 5 — Cross-Platform Installer CI Workflow**
  - Configure `.github/workflows/release-agent.yml` for `.exe`, `.dmg`, `.deb`, `.AppImage`, and `latest.json`.

- [x] **Phase 6 — Documentation & Final Monorepo Gate**
  - Write `README.md` covering local dev, Cloudflare Pages + Workers free tier, desktop builds, and Google Drive BYOS.
  - Gate: `pnpm typecheck && pnpm build` (Passed; exit `0`).
