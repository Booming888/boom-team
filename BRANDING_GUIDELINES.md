# BOOM TEAM — Brand Identity & Product Design System (`Modular Intelligence v1.0`)

> **Primary Brand Line**: **Make Every Hour Count.**
> **Positioning**: Productivity intelligence for teams and operators — making work visible, understandable, and improvable with 100% local data ownership.

---

## 1. Logo System: The Modular BT Monogram

Source of truth: Official `BOOM_TEAM_Brand_Identity_Kit` (`apps/web/public/brand/` & `apps/web/src/components/BrandLogo.tsx`).

- **Construction**: Four organic-modular quadrant units on a `2×2` grid forming an integrated negative-space **`B` / `T`** silhouette:
  1. **Upper-Left Accent Module** in **BOOM Orange (`#FF4D00`)** with sweeping inner curvature.
  2. **Connected Diagonal Bridge** uniting Upper-Right D-bowl and Lower-Left module in **Jet Black (`#111111`)** on light surfaces or **Pure White (`#FFFFFF`)** on dark surfaces.
  3. **Lower-Right D-Bowl** completing the right-hand `B` profile and central `T` negative-space channel.
- **Official Uploaded Asset Suite (`apps/web/public/brand/`)**:
  - `boom-team-symbol.svg` & `boom-team-symbol-dark.svg`
  - `boom-team-symbol-black.svg` & `boom-team-symbol-white.svg`
  - `boom-team-app-icon-dark.svg` & `boom-team-app-icon-light.svg` (`app-icon-dark-512.png`, `app-icon-light-512.png`)
  - `boom-team-horizontal.svg` & `boom-team-horizontal-dark.svg`
  - `boom-team-stacked.svg` & `boom-team-stacked-dark.svg`
  - `boom-team-tokens.css` & `BOOM_TEAM_Brand_Identity_Guidelines.pdf`
- **Desktop & PWA Native Icons**:
  - Compiled identically into `apps/agent/src-tauri/icons/` (`icon.ico`, `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`) and `apps/web/public/` (`favicon.ico`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `src/app/icon.svg`).

---

## 2. Official Color Tokens

| Token | Hex | Role |
| :--- | :--- | :--- |
| **Jet Black** (`--bt-black`) | `#111111` | Primary light-mode ink, dark app canvas, logo modules |
| **Pure White** (`--bt-white`) | `#FFFFFF` | Primary light canvas, cards, inverse dark-mode ink |
| **BOOM Orange** (`--bt-orange`) | `#FF4D00` | Brand signature, primary CTA, active nav indicator, primary chart series |
| **Dark Surface** (`--bt-dark-surface`) | `#181818` | Dark theme cards & panels (`#202020` elevated wells) |
| **Warm Neutral** (`--bt-warm-surface`) | `#F7F7F5` | Calm subtle light surfaces & panel wells |
| **Border** (`--bt-border`) | `#EAEAEA` (Light) / `#303030` (Dark) | `1px` architectural dividers & outlines |
| **Secondary / Muted Text** | `#737373` / `#A3A3A3` | Supporting labels, captions, placeholders |
| **Semantic States** | `#16A36A` (Success) · `#F2A900` (Warning) · `#E5484D` (Error) | Always paired with clear text or icons |

---

## 3. Typography (`Geist Sans` + `Geist Mono` + Fluid Screen Scaling)

- **UI & Brand Family**: **Geist Sans** (`--font-geist-sans`) — clean geometric precision across display headlines, sentence-case navigation, and dense operational controls.
- **Metrics, Timestamps & IDs**: **Geist Mono** (`--font-geist-mono`, `tabular-nums`, `-0.04em` KPI tracking).
- **Dynamic Viewport Scaling (`clamp()`)**:
  - `.fluid-hero`: `clamp(2.15rem, 4.4vw + 0.85rem, 3.75rem)` (`700`, `1.05` line-height)
  - `.fluid-display`: `clamp(1.65rem, 2.5vw + 0.85rem, 2.65rem)` (`700`, `1.1` line-height)
  - `.fluid-title`: `clamp(1.25rem, 1.1vw + 0.92rem, 1.75rem)` (`700`, `1.2` line-height)
  - `.fluid-kpi`: `clamp(1.6rem, 1.7vw + 1rem, 2.25rem)` (`Geist Mono 700`, `tabular-nums`)
  - `.fluid-body`: `clamp(0.875rem, 0.22vw + 0.81rem, 1rem)` (`1.55` line-height)
