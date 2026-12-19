# UI Elevation Blueprint — Apple HIG Release

Branch: `release/apple-ui-elevation` (base: `main` @ `cf433e6`)

## 1. Detected Tech Stack

| Layer | Detected |
| --- | --- |
| Monorepo | pnpm 9 workspaces + Turborepo 2 (`apps/web`, `apps/signaling`, `apps/agent`, `packages/protocol`) |
| Framework | Next.js 15.5 App Router, static export (`out/`), React 19, TypeScript 5.7 |
| Styling | Tailwind CSS **v3.4** (`darkMode: "class"`), single global stylesheet `globals.css` with a legacy hex-class harmonization layer |
| Fonts | `next/font/google` Geist + Geist Mono (`--font-geist-sans`, `--font-geist-mono`) |
| Icons | `lucide-react` 0.475 |
| Charts | Apache ECharts 5 (tree-shaken `echarts/core`, Canvas renderer) |
| Animation | None (CSS transitions only) — no new dependency will be added |
| Component libs | None (no MUI/Radix/Shadcn) — all primitives are hand-rolled Tailwind |
| Theme | `lib/theme.tsx` toggles `html.dark` + `data-theme` |
| Lint | Custom AST linter `scripts/lint-workspace.mjs` (no `any`, no suppressions, no TODO) |
| Tests | `node --test` suites in `packages/protocol` and `apps/signaling` (35 tests) |

## 2. Design System Inventory

| Area | File(s) | Selection criteria / notes |
| --- | --- | --- |
| Global styles & tokens | `apps/web/src/app/globals.css` | All CSS variables, harmonization layer that remaps legacy hex classes for light/dark |
| Theme config | `apps/web/tailwind.config.ts` | Tailwind color/radius/font extensions |
| Font imports | `apps/web/src/app/layout.tsx` | Geist via `next/font` |
| Chart tokens (new) | `apps/web/src/lib/designTokens.ts` | Canvas charts can't read CSS vars → mirrored token values |
| Sidebar (desktop rail + mobile drawer) | `apps/web/src/components/AppShell.tsx` | `aside[data-testid=app-sidebar]`, `renderLinks()` |
| Mobile top header | `apps/web/src/components/AppShell.tsx` | `<header className="lg:hidden sticky ...">` |
| Mobile bottom tab bar | `apps/web/src/components/AppShell.tsx` | `nav[aria-label="Mobile Primary Navigation"]` |
| Desktop top toolbar (nav bar) | `apps/web/src/components/TopFilterBar.tsx` | `<header>` with date presets segmented control, filters, sync status pill |
| Main tabs (sub-navigation) | `apps/web/src/components/SectionTabs.tsx` | Activity / Workspace route tabs (`aria-current`) |
| Settings hub tabs | `apps/web/src/app/settings/page.tsx` L621–655 | `role="tablist"` / `role="tab"` / `aria-selected` |
| Date preset segmented control | `apps/web/src/components/TopFilterBar.tsx` L133–154 | `role="group"`, `aria-pressed` |
| Dashboard layout & KPI cards | `apps/web/src/app/dashboard/page.tsx` L917–1009 | 4 KPI cards (`section[data-widget=kpis]`) |
| Dashboard roster table | `apps/web/src/app/dashboard/page.tsx` L1472–1640 | `roster-table-view` |
| Charts | `components/TeamComparisonChart.tsx`, `components/ActivityTimelineChart.tsx` | ECharts option objects (colors, gridlines, tooltips) |
| Skeletons & empty states | `components/StatePrimitives.tsx` | KPI/table/card skeletons, `EmptyStateCard` |
| Buttons / inputs / selects | Inline Tailwind across pages + global `button`/`a`/`input` rules in `globals.css` | No shared Button component exists → elevate via global primitives + `.btn-*` utility classes |
| Modals & drawers | `ScreenshotLightbox.tsx`, `EmployeeQuickPeekDrawer.tsx`, `AddEmployeeModal.tsx`, `ManualTimeModal.tsx`, `CommandPalette.tsx`, `SubscriptionReminderPopup.tsx` | Elevate via shared `.sheet-in` / `.fade-in` motion utilities |
| Popovers | `lib/i18n.tsx` `LanguageSwitcher`, `.glass-popover` | Frosted glass |
| Toasts | `components/ToastProvider.tsx` | Motion + surface |

## 3. High-Risk Files (logic + styling tightly coupled)

| File | Risk | Handling |
| --- | --- | --- |
| `app/dashboard/page.tsx` (87 KB) | Memoized analytics, widget layout state, inline class strings computed from state | Only edit `className` strings in KPI + table markup |
| `app/settings/page.tsx` (61 KB) | Rule editors, policy saves | Only hub tab class strings |
| `components/TopFilterBar.tsx` | Date range + filter state, `webrtcSync.syncNow()` | Only class strings |
| `components/AppShell.tsx` | Route matching, demo mode, sign-out flows | Only class strings + presentational `tone`/`dark` props |
| `components/EmployeePulseCard.tsx`, `AiSummaryChatbot.tsx` | Large, many conditional styles | Re-skinned via global token remap (no direct edits) |
| ECharts components | Series data built from analytics | Only palette/grid/tooltip style values |

## 4. Deployment Target (Step 5.1)

| Item | Value |
| --- | --- |
| Web hosting | **Cloudflare Pages** (two projects): `pulselite-web` → https://pulselite-web.pages.dev, `boomteam-web` → https://boomteam-web.pages.dev |
| API / signaling | Cloudflare Worker `pulselite-signaling` (`apps/signaling/wrangler.toml`) — not touched by this release |
| Trigger | **CLI-triggered** via Wrangler: `pnpm --filter @pulselite/web run deploy:pages` and `deploy:pages:boomteam` (static `out/` + `functions/`) |
| CI | `.github/workflows/*` builds the desktop agent release only (no web auto-deploy) |
| Production branch | `main` (Pages `--branch main`) |
| Release flow | Push `release/apple-ui-elevation` → open PR → merge to `main` after gates → CLI deploy both Pages projects |
