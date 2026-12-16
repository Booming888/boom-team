# BOOM TEAM — FEATURE MAP, DOMAIN GLOSSARY & EXECUTION QUEUE

> **Single Source of Truth** for branch `autopilot/10x-live-sales-20261217`.
> Re-read before every phase to guarantee zero regression, exact math, and native terminology integrity.

---

## 1. Native Domain Glossary (LOCKED)

All UI copy, analytics formulas, tests, and exports **must** use this repository's native vocabulary (supported across `en`, `zh-CN`, `zh-TW` via `tx()`):

| Domain Term | Native Code Identifier / Route | Exact Meaning in BOOM TEAM |
|---|---|---|
| **Product Brand** | `BOOM TEAM` (`by BOOM TECH`) | Cross-platform workforce productivity & activity intelligence SaaS (local-first, near-zero cloud storage). |
| **Company Workspace** | `OrgConfig` (`orgId`, `name`, `inviteCode`) | Top-level tenant in Cloudflare KV (`org:{orgId}`). `inviteCode` is user-facing **Company Account ID** (`3–24` chars `[A-Z0-9_-]`). |
| **Member / Employee** | `OrgMember` (`id`, `employeeCode`, `displayName`, `email`, `role`, `teamId`, `deviceId`) | Company person tracked or managing the workspace. Pairing uses `Company Account ID` + `Employee ID` (`employeeCode`), email optional. |
| **Roles (RBAC)** | `Role`: `"owner" \| "admin" \| "team_manager" \| "employee"` | `owner`/`admin`: full workspace; `team_manager`: strictly `teamId`-scoped; `employee`: self-only (`id === sub`). |
| **Team / Department** | `Team` (`id`, `name`) | Organizational grouping inside `OrgConfig.teams`. |
| **Activity Interval** | `ActivityInterval` / `StoredInterval` (`startedAt`, `durationSec`, `state`, `processName`, `domain`, `productivityScore`, `projectId`, `taskId`, `windowTitle`, `fullUrl`, `idleSec`) | Atomic tracked time slice (default 60s bucket) stored in employee SQLite `vault.db`, DO relay buffer (`synced_intervals`), and manager Dexie IndexedDB (`intervals`). |
| **Interval States** | `IntervalState`: `"active" \| "meeting" \| "idle" \| "manual_approved"` | `active`: normal foreground work; `meeting`: HID-idle overridden by active audio/conferencing call; `idle`: HID idle >= `idleThresholdSec`; `manual_approved`: manager-approved offline time claim. |
| **Productivity Score** | `ProductivityScore`: `1 \| 0 \| -1` | `1` = Productive, `0` = Neutral / Unclassified, `-1` = Unproductive (distraction). |
| **App & Website Rule** | `AppRule` (`pattern`, `displayName`, `category`, `productivityScore`) | Exact or `*.domain.com` wildcard classification rule (200-item `DEFAULT_APP_CATALOG` + custom / AI-classified rules; tracked via `rulesVersion`). |
| **Tracking Policy** | `TrackingPolicy` (`mode`, `idleThresholdSec`, `screenshotIntervalSec`, `blurEnabled`, `retentionDays`, `workStart`, `workEnd`) | Company-wide agent policy. Defaults: `mode: "silent"`, `idleThresholdSec: 300`, `screenshotIntervalSec: 900`, `blurEnabled: false`, `retentionDays: 90`, `09:00–18:00`. |
| **Visual Proof Screenshot** | `ScreenshotMeta` (`id`, `employeeId`, `capturedAt`, `activeApp`, `activeDomain`, `isBlurred`, `thumbBase64`) | Periodic (15m default) or procrastination-triggered WebP capture; 7d/200-cap DO relay, persistent browser IndexedDB + OPFS full-res cache. |
| **Manual / Offline Time** | `ManualTimeRequest` (`id`, `employeeId`, `startAt`, `endAt`, `projectId`, `reason`, `status`, `reviewedBy`) | Offline claim with `status`: `"pending" \| "approved" \| "rejected"`. Approval creates a `manual_approved` interval. |
| **Project & Task** | `Project` (`id`, `name`, `billable`, `hourlyRate`, `autoMatchPattern`), `TaskItem` (`id`, `projectId`, `title`, `status`) | Billable/non-billable work buckets with wildcard auto-tagging rules pushed to agents. |
| **Live Peer Presence** | `PeerPresence` (`state`: `"active" \| "meeting" \| "idle" \| "paused" \| "offline"`, `clientKind`: `"agent" \| "web" \| "simulator"`) | Ephemeral real-time status from desktop agent heartbeats + DO presence. |
| **Subscription & License Key** | `LicenseInfo` (`keyId`, `plan`: `"free" \| "pro" \| "enterprise"`, `status`: `"active" \| "suspended"`, `maxSeats`, `expiresAt`, `activatedAt`) | 7-day free trial (`7 * 86400s`), followed by per-employee Gumroad subscription (`$10/employee/mo` monthly or `$8/employee/mo` annual, owners/admins free). `keyId` = License Key (`金鑰ID`). |
| **Procrastination Alert** | `ProcrastinationAlert` (`risk`: `"high" \| "medium"`, `unproductiveSec`, `idleSec`, `totalSec`, `sharePct`, `topDistractions`) | Deterministic risk alert based on unproductive + idle durations & share. |

### Locked Application Routes (ALL MUST REMAIN FUNCTIONAL — ZERO REGRESSION)
- Public / Auth: `/`, `/login`, `/glossary`, `/download`, `/admin`
- Guided Setup & Org: `/onboarding`, `/team`, `/projects`, `/settings`, `/billing`
- Monitoring & Analytics: `/dashboard`, `/employee` (`?id=...`), `/timeline`, `/timesheets`, `/screenshots`

### Locked Signaling / API Routes (`apps/signaling`)
- `GET /health`, `GET /ws?orgId=...`
- `POST /api/auth/send-otp`, `POST /api/auth/login`
- `POST /api/org/create`, `POST /api/org/join`, `POST /api/org/pair-device`
- `GET /api/org/config`, `PUT /api/org/config`, `PATCH /api/org/member-role`
- `POST /api/agent/sync`, `GET /api/org/live-sync`
- `POST /api/org/activate-license`, `POST /api/org/refresh-license`, `POST /api/webhooks/gumroad`
- `GET /api/admin/overview`, `POST /api/admin/licenses`, `DELETE /api/admin/licenses`, `PATCH /api/admin/org-subscription`

---

## 2. Locked Design Tokens (BOOM TEAM Brand + Insightful Structural Precision)

Brand primary `#FF6600` (explicitly defined in `apps/web/src/app/globals.css`) is preserved and paired with crisp high-density B2B SaaS surfaces:

| Token | Value | Usage |
|---|---|---|
| `--canvas` | `#F8F9FC` | Cool alabaster application background canvas |
| `--surface` | `#FFFFFF` | Pure white elevated cards, modals, headers |
| `--rail-bg` | `#09090B` | Obsidian collapsible left sidebar (`244px` expanded / `72px` collapsed) |
| `--ink` | `#09090B` | Primary high-contrast foreground text |
| `--ink-muted` | `#52525B` | Secondary labels & metadata |
| `--border` | `#E5E7EB` | Crisp `1px` structural dividers & card borders |
| `--hover` | `#F3F4F6` | Subtle table row & control hover fill |
| `--brand` | `#FF6600` | Primary brand accent (YC Orange) |
| `--brand-hover` | `#E55A00` | Primary CTA hover |
| `--brand-soft` | `#FFF3EB` | Soft brand active tint & badges |
| `--semantic-productive` | `#22C55E` / `#DCFCE7` | Productive focus & online active status |
| `--semantic-meeting` | `#0EA5E9` / `#E0F2FE` | Meeting / active audio override |
| `--semantic-neutral` | `#818CF8` / `#E0E7FF` | Neutral / core tools & manual approved (`#8B5CF6`) |
| `--semantic-idle` | `#F59E0B` / `#FEF3C7` | HID idle, trial / demo top status banner (`#92400E` text) |
| `--semantic-alert` | `#EF4444` / `#FEE2E2` | Unproductive distraction & high-risk procrastination alerts |
| **Radii & Padding** | `rounded-xl` (`12px`), `p-5`–`p-6` (`20px–24px`) | Standard cards, modals, and metric containers |
| **Typography** | `Inter` + `JetBrains Mono` + `tabular-nums` | Universal `font-variant-numeric: tabular-nums` on every KPI, timer, duration, `%`, `$`, and timestamp |

---

## 3. Prioritized Task Queue

### P0 — Data Continuity, Math Exactness, API Hardening & Verification Gates
- [VERIFIED] **P0-1: Centralize Pure Analytics & Math Engine (`packages/protocol/src/analytics.ts`)**
  - Unify `summarizeIntervals()`, `buildTimesheetRows()`, `buildDailyBreakdown()`, `computeProcrastinationAlerts()`, `computePeriodComparison()`, `parseLocalDateBounds()` (DST-safe local midnight bounds, no `+ 86400` drift), `compareSemver()`, and `calculateSubscriptionPricing()`.
  - Eliminate cross-page divergence between `/dashboard`, `/employee`, `/timesheets`, `/timeline`, and `TeamComparisonChart` (same `totalTrackedSec`, `activeWorkedSec`, `productiveSec`, `meetingSec`, `manualSec`, `idleSec`, `unproductiveSec`, `neutralSec`, `shiftSpanSec`, `offlineGapSec`, and `productivityPct` everywhere; zero `NaN%`, `Infinity`, division-by-zero, or overlapping interval double-counting).
  - Defensive sanitization for legacy/null/negative/corrupted DB fields (`durationSec`, `startedAt`, `idleSec`, `productivityScore`).
- [VERIFIED] **P0-2: API Input Hardening, Zod Validation, CORS Fix & Tenant Isolation (`apps/signaling`)**
  - Bind `req` on all `jsonResponse` calls in `orgRoutes.ts` so CORS headers accurately match allowed origins.
  - Enforce strict Zod validation schemas on all mutating endpoints (`/api/org/create`, `/api/org/join`, `/api/auth/login`, `/api/auth/send-otp`, `/api/org/pair-device`, `/api/org/config`, `/api/org/member-role`, `/api/org/activate-license`, `/api/admin/licenses`, `/api/admin/org-subscription`), returning clean `400` JSON errors instead of uncaught `500`s.
  - Prevent removing the last workspace `owner` via `PUT /api/org/config` or demoting via `PATCH /api/org/member-role`; sanitize Gumroad webhook `quantity` bounds.
  - Centralize `resolveApiBaseUrl()` across frontend (`orgApi.ts`, `billing/page.tsx`, `team/page.tsx`, `workspaceContext.tsx`) so legacy `.workers.dev` sessions never break.
- [VERIFIED] **P0-3: Deterministic Unit Test Suite & Non-Interactive Workspace Linter**
  - Add `pnpm test` across monorepo using Node 24's built-in `node:test` covering: math exactness, legacy/null rows, zero-data ranges, overlapping intervals, DST/midnight boundaries, RBAC member scoping, SemVer comparison, pricing math, and Worker API route validation/tenant isolation.
  - Fix `pnpm lint` with a real TypeScript Compiler API static linter (`scripts/lint-workspace.mjs`) enforcing zero `@ts-ignore`, zero explicit `any`, zero `TODO` stubs, and clean hygiene across all packages.

### P1 — Competing Architectures & 10x Core Workflows
- [VERIFIED] **P1-1: Unified App Shell Upgrade (`AppShell`, `TopFilterBar`, `CommandPalette`, `ToastProvider`, `AppErrorBoundary`)**
  - Conditional `36px` top status banner (Isolated Demo Mode banner OR 7-day trial status/expiry banner).
  - Collapsible desktop left sidebar (`244px` / `72px` persisted in `localStorage`) preserving all existing routes.
  - Sticky contextual header with Date Range presets + **Compare Previous Period** toggle, Employee Filter, **Global Search `⌘K` Command Palette**, **Notifications Popover** (live Procrastination Alerts + Pending Manual Claims + Unclassified Apps), and Language Switcher.
  - Global Toast notification provider & React Error Boundary with Retry button.
- [VERIFIED] **P1-2: Journey 1 — 10x Executive Dashboard & Live Pulse (`/dashboard`, `TeamComparisonChart`)**
  - Period-over-period delta indicators (`+X%` / `-Xm`) on KPIs when comparison toggle is active.
  - Target benchmark line (8h workday / focus benchmark) on `TeamComparisonChart`.
  - Searchable, sortable, status-filterable Live Employee Workstations table (`All`, `Active`, `Meeting`, `Idle`, `Offline`, `Pending Setup`), proper SemVer badge comparison (`>= 1.1.4`), unified `boomteam://pair` links, and real CSV + JSON export.
- [VERIFIED] **P1-3: Journey 2 — Exact Activity, 24h Timeline, Timesheets, Screenshots & Employee Deep Analytics (`/timeline`, `/timesheets`, `/screenshots`, `/employee`)**
  - Single-source analytics formulas across all 4 screens (100% consistent durations & productivity %).
  - Searchable & sortable Attendance Matrix + real CSV and JSON export; RBAC-scoped Manual Time Queue + strict `endAt > startAt` validation in `ManualTimeModal`.
  - `/timeline`: direct date selector synced with range + responsive ECharts tooltip & benchmark summary strip.
  - `/screenshots`: search/filter by employee, app/domain, and distraction/procrastination captures; accurate copy (clear screenshots default, optional blur).
  - `/employee`: unified exact KPIs, JSON + CSV evidence export, clean empty states.
- [VERIFIED] **P1-4: Journey 3 — 2-Minute Commercial Onboarding, Team Roster, Modular Settings Hub & Billing/Plans (`/onboarding`, `/team`, `/download`, `/settings`, `/billing`)**
  - Fix stale `v1.1.0` macOS/Linux installer URLs & `PulseLite` copy across `onboarding/page.tsx` and `download/page.tsx` -> consistent `v1.1.4` `BOOM TEAM`.
  - Add search, sort, and CSV export on `/team` roster + full tri-lingual (`tx()`) coverage across `/team`, `/onboarding`, `/timesheets`, `/settings`.
  - Organize `/settings` into a clean modular tab/section hub (`AI Rules & Classification Matrix`, `Tracking Policy`, `Backup & Cloud Sync`, `Roles & Access`) preserving 100% of existing settings & backup/restore functionality.
  - Polish `/billing` pricing & seat calculator with transparent monthly vs annual savings breakdown, live seat utilization bar, add-on/enterprise callout, and reliable Gumroad checkout + license key activation/sync.

### P2 — UI Polish, State Integrity & Isolated Live-Sales Demo Mode
- [VERIFIED] **P2-1: Zero-Pollution Isolated Live-Sales Sample Demo Mode (`demoSandbox.ts` + `workspaceContext.tsx`)**
  - Refactor Demo Mode to run from an **isolated in-memory sandbox dataset** (never overwriting or mutating real customer IndexedDB tables `sessions`, `intervals`, `screenshots`, `members`, `projects`), so sales reps or signed-in managers can toggle **Live Sales Demo** safely anytime and return to their real workspace with 100% data preserved.
  - Update sample dataset to native BOOM TEAM terminology (`BOOM TEAM`, `v1.1.4`, `900s` interval, realistic multi-day & previous-period intervals so period comparison, timelines, screenshots, procrastination alerts, unclassified apps, and manual time requests all shine out of the box).
- [VERIFIED] **P2-2: Intentional Skeleton Loaders, Empty States & Zero Dead Controls Audit**
  - Geometry-matched skeleton loaders while IndexedDB hydrates, minimalist empty states with actionable CTAs, consistent `focus-visible` rings, loading spinners, and toast confirmations on every button/modal.
  - Verify `1440px`, `1024px`, and `390px` viewports with zero horizontal overflow or clipped modals.
- [VERIFIED] **P2-3: Adversarial E2E Verification, Proof Dossier & Branch Push**
  - Crawl all 15 routes with headless Playwright Chromium, test critical flows + adversarial edge cases (empty inputs, zero-record dates, double-clicks, invalid URL params, unauthorized guards, legacy/null rows), pass all static + unit + E2E gates, and push `autopilot/10x-live-sales-20261217`.


---

## 4. V3 100X Live-Sales Expansion Backlog (Branch: `autopilot/100x-live-sales-20261217`)

### V3 P0 — Additive Schemas, 6-Digit Email OTP, Super Admin Control Panel & Gumroad Engine
- [VERIFIED] **V3-P0-1: Additive Protocol & KV Schemas + `.env.example` Templates**
  - Add strictly additive optional fields (`emailVerifiedAt`, `isSuperAdmin`, `expectedSeats`, `onboardingStep`, `onboardingCompletedAt`, `subscriptionStatus`, `trialEndsAt`, `paidSeats`, `gumroadSubscriptionId`) with backward-compatible grandfathering for existing accounts.
  - Add `.env.example` (root), `apps/signaling/.dev.vars.example`, and `apps/web/.env.example` covering `RESEND_API_KEY`, `EMAIL_FROM`, `GUMROAD_SELLER_ID`, `GUMROAD_PRODUCT_ID`, `NEXT_PUBLIC_GUMROAD_PRODUCT_URL`, `TRIAL_DAYS`, `ADMIN_EMAILS`, `ADMIN_SECRET`, `JWT_SECRET`.
- [VERIFIED] **V3-P0-2: Production 6-Digit Email OTP + Modular Transactional Email Service (`apps/signaling/src/email.ts`)**
  - Cryptographically secure 6-digit OTP (10-minute expiry, max 5 attempts, 60-second resend cooldown), branded Resend email delivery with `EMAIL_FROM` / `RESEND_FROM_EMAIL`, safe console-log + preview fallback when `RESEND_API_KEY` is absent, plus 6-box auto-advancing OTP input UI on `/login`.
- [VERIFIED] **V3-P0-3: Super Admin Database Control Panel (`/admin` + `/api/admin/*`)**
  - Dual-gated protection: `ADMIN_EMAILS` / `isSuperAdmin` JWT **OR** `X-Admin-Secret`.
  - Searchable All Companies / Accounts table with verification status + 1-click `Force Verify` / `Resend OTP`, Subscription/Trial controls (`Extend Trial +7 Days`, `Override Seat Limit`, `Grant/Revoke Access`), and rolling **Webhook & Auth Audit Log**.
- [VERIFIED] **V3-P0-4: Full Lifecycle Gumroad Webhook (`/api/webhooks/gumroad`), `TRIAL_DAYS` Engine & Centralized Card/Billing Math**
  - Parse both `application/x-www-form-urlencoded` and `application/json`; validate `GUMROAD_SELLER_ID`; match workspace by `workspace_id`, `license_key`, or buyer `email`; handle `sale`, `subscription_updated`, `payment_failed`, `subscription_cancelled`, `subscription_ended`, `refunded`; log all webhook events to audit trail.
  - Add `buildGumroadCheckoutUrl()` and `summarizeEmployeeCardMetrics()` (daily total, 7-day weekly total, Mon–Sun sparkline series, stacked `Productive | Neutral | Unproductive | Idle` breakdown & `Utilization %`) to `@pulselite/protocol/src/analytics.ts` with deterministic unit tests.

### V3 P1 — Rectangular Employee Card View + Table Toggle (`/dashboard`)
- [IN_PROGRESS] **V3-P1-1: Competing Card Architecture Analysis & Rectangular `EmployeePulseCard` Grid + Persistent `Cards` (Default) / `Table` Toggle**
  - Default `Cards` view (`grid-cols-1 md:grid-cols-2 xl:grid-cols-3`) with header row (avatar, name, role/team, pulsing live state pill, right-aligned `Utilization %`), live current activity strip, Daily vs Weekly totals + Mon–Sun sparkline mini-bars, proportional stacked productivity bar with interactive hover tooltips (`#22C55E` | `#818CF8` | `#EF4444` | `#D1D5DB`), and click-through to `/employee?id=...`.
  - Secondary high-density `Table` view toggle persisted in `localStorage` with identical centralized metrics, search, sort, filters, and CSV/JSON export.

### V3 P1 — Guided Onboarding Launchpad, Hybrid Reverse-Trial & Billing UI
- [ ] **V3-P1-2: 4-Step Commercial Onboarding Launchpad (`/onboarding`) with Persisted Progress & Animated Arrows**
  - Step 1: Workspace Name & Expected Team Size `N` (persisted `expectedSeats`, `onboardingStep`).
  - Step 2: Add / Invite First Employee & Install v1.1.4 Desktop Tracker (copyable invite kit + direct installers).
  - Step 3: Verify Live Data Flowing (live heartbeat detector + 1-click "Preview with Sample Data").
  - Step 4: Activate Gumroad Subscription (seat selector pre-filled with `N`, dynamic Gumroad checkout URL with `wanted=true&quantity=N&email=...&workspace_id=...`).
  - Animated hinting arrows that disappear automatically once each step completes.
- [ ] **V3-P1-3: Hybrid Reverse-Trial Countdown Banner, Dynamic Gumroad `/billing` & Graceful Trial-End Paywall (`AnalyticsGate`)**
  - Pre-filled dynamic Gumroad checkout button (`quantity`, `email`, `workspace_id`) on Onboarding Step 4, Top Trial Banner / Trial-End Paywall, and `/billing`, plus manual License Key sync fallback preserving 100% of stored user data when trial expires.

### V3 P2 — Global UI Polish, Adversarial Verification & Branch Push
- [ ] **V3-P2-1: Full Zero-Dead-Controls Audit & Responsive Verification (`1440px`, `1024px`, `390px`)**
- [ ] **V3-P2-2: Adversarial E2E Crawl (6-Digit OTP, `/admin`, Cards/Table Toggle, Onboarding, Gumroad Webhooks, Expired Trial Paywall) & Push `autopilot/100x-live-sales-20261217`**
