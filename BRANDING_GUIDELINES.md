# BOOM TEAM — Global Brand & Design System Guidelines (`v2.0`)

> **Brand Promise**: Precision, transparent, privacy-first workforce intelligence built for high-trust global teams.

---

## 1. Logo Architecture: The Squared-Align `BOOM / TEAM` Mark

The canonical **BOOM TEAM** emblem (`<BoomTeamMark />` in web, `tray.tsx` header mark, and native desktop icon bundle `icon.ico` / `icon.png`) is engineered on a strict `256×256` modular grid:

1. **Squared Typographic Alignment**:
   - **Top Tier (`BOOM`)**: Set in custom geometric architectural block letterforms in Pure Signal White (`#FFFFFF`), spanning `x = 32` to `x = 224` (`192` grid units).
   - **Bottom Tier (`TEAM`)**: Set in matching geometric weight in Boom Signal Orange (`#FF6600`), spanning the exact same `x = 32` to `x = 224` (`192` grid units) so `B`/`T` align flush on the left axis and `M`/`M` align flush on the right axis.
2. **Telemetry Pulse Underline**:
   - A dual-segment precision bar (`70%` Signal Orange `#FF6600` + `25%` Muted Platinum `rgba(255,255,255,0.50)`) anchors the bottom baseline (`y = 218`), symbolizing live workstation telemetry and verified focus intervals.
3. **Container & Clear Space**:
   - Deep Obsidian Carbon squircle (`#171A23` → `#08090C` vertical gradient, `22.5%` corner radius) with a `1px` aerospace border (`rgba(255,255,255,0.18)`).
   - Maintain a minimum clear space of `0.25 × iconHeight` on all four sides. Never stretch, rotate, or recolor the `BOOM / TEAM` lockup.
4. **Cross-Platform Parity**:
   - Identical visual geometry is compiled into:
     - Web Application top-left navigation (`apps/web/src/components/BrandLogo.tsx`) and SVG Favicon (`apps/web/src/app/icon.svg`)
     - PWA Homescreen Icons (`apps/web/public/icon-192.png`, `icon-512.png`, `apple-touch-icon.png`)
     - Windows NSIS Installer, Desktop Shortcut, Taskbar & System Tray (`apps/agent/src-tauri/icons/icon.ico`, `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`)
     - macOS Universal `.dmg` / `.app` & Linux `.AppImage` / `.deb`
     - Desktop Agent Tray Window (`apps/agent/src/tray.tsx`) and Transactional OTP Emails (`apps/signaling/src/email.ts`)

---

## 2. Typography Hierarchy

| Role | Typeface | CSS Variable / Utility | Weight & Tracking | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Brand & Display** | **Space Grotesk** | `var(--font-brand)` / `.font-brand` | `600–700`, `tracking-[0.04em]` (lockup), `-0.02em` (headings) | Brand wordmark (`BOOM TEAM`), hero headlines, KPI titles |
| **Global Multilingual UI** | **Inter** (+ CJK / Thai / Vietnamese system fallbacks) | `var(--font-sans)` / `.font-sans` | `400–700`, `leading-relaxed` | Navigation, tables, forms, cards across all 8 languages (`EN`, `简中`, `繁中`, `ES`, `FR`, `日本語`, `ไทย`, `VI`) |
| **Telemetry & Data** | **JetBrains Mono** | `var(--font-mono)` / `.font-mono` | `600–800`, `tabular-nums` | Live `HH:MM:SS` timers, Focus %, Company/Employee IDs, timestamps, SemVer badges |

---

## 3. Adaptive Color System (Light Mode & Dark Mode — WCAG 2.2 AA)

| Semantic Token | Light Mode | Dark Mode | Purpose |
| :--- | :--- | :--- | :--- |
| `--canvas` | `#F8F9FC` | `#09090B` | Primary page background |
| `--surface` | `#FFFFFF` | `#12141A` | Cards, tables, modals, panels |
| `--surface-subtle` | `#F3F4F6` | `#1A1D26` | Nested metric pills, table headers, input wells |
| `--ink` | `#09090B` | `#F4F4F5` | Primary readable body & heading text |
| `--ink-muted` | `#52525B` | `#A1A1AA` | Secondary captions, axis labels, metadata |
| `--border` | `#E5E7EB` | `#272A35` | Card hairlines, dividers, input borders |
| `--yc` (Brand Accent) | `#FF6600` | `#FF6600` | Primary CTAs, active nav state, focus ring |
| **Productive** | `#22C55E` (`#DCFCE7` tint) | `#4ADE80` (`rgba(34,197,94,0.15)` tint) | Focused work (`+1`), active status |
| **In Meeting** | `#0EA5E9` (`#E0F2FE` tint) | `#38BDF8` (`rgba(14,165,233,0.16)` tint) | Smart call/audio detection |
| **Neutral** | `#818CF8` (`#E0E7FF` tint) | `#A5B4FC` (`rgba(129,140,248,0.16)` tint) | Utility / unclassified apps (`0`) |
| **Idle** | `#F59E0B` (`#FEF3C7` tint) | `#FBBF24` (`rgba(245,158,11,0.16)` tint) | Inactive HID beyond threshold |
| **Unproductive / Alert** | `#EF4444` (`#FEE2E2` tint) | `#F87171` (`rgba(239,68,68,0.16)` tint) | Distraction (`-1`) & risk alerts |

---

## 4. Glassmorphism Controls Specification

Global utility switches (`<LanguageSwitcher />` and `<ThemeToggle />`) use a unified low-footprint frosted-glass surface so utility controls never crowd primary workflows:
- **Light Glass**: `background: rgba(255, 255, 255, 0.68); backdrop-filter: blur(14px) saturate(160%); border: 1px solid rgba(9, 9, 11, 0.10);`
- **Dark Glass**: `background: rgba(24, 26, 34, 0.68); backdrop-filter: blur(14px) saturate(160%); border: 1px solid rgba(255, 255, 255, 0.14);`
- **Footprint Constraint**: Single compact dropdown trigger (`<= 76px` width on toolbar) + single icon theme toggle (`36×36px` desktop / `44×44px` touch).
