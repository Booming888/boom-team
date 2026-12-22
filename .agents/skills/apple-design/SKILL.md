---
name: apple-design
description: Apple Human Interface Guidelines translated to this repo's web stack (Next.js 15 + Tailwind v3 + lucide-react + ECharts). Use when restyling any screen, nav, tab, card, table, chart, button, modal, or motion in apps/web.
---

# Apple Design for BOOM TEAM Web (Tailwind v3)

Use ONLY existing libraries: Tailwind v3 utilities, `globals.css`, `lucide-react`, ECharts. No new UI or animation dependencies. Always obey `.agents/rules/preserve-workflow.md` (logic lock).

## 1. Principles (web-native, not OS imitation)
- **Deference / content over chrome**: neutral layered surfaces, hairline separators, almost no decorative borders or heavy shadows.
- **One disciplined accent**: BOOM Orange (`--accent-primary`) only for primary actions, active/selected states, focus rings, and key brand moments. Never for large passive areas.
- **Clarity**: strong type hierarchy (size + weight + color), generous whitespace, 4/8px grid.
- **Depth**: elevation via soft layered shadows in light mode and lighter surfaces + inner top highlight in dark mode.
- **Don't fake macOS**: no traffic lights, no fake window chrome, no OS-specific widgets.

## 2. Semantic tokens (source of truth)
Defined in `apps/web/src/app/globals.css`, exposed in `tailwind.config.ts`, mirrored for canvas charts in `src/lib/designTokens.ts`.

| Token | Tailwind | Light | Dark |
| --- | --- | --- | --- |
| `--bg-canvas` | `bg-canvas` | `#F5F5F7` | `#0B0B0D` |
| `--bg-elevated` | `bg-elevated` | `#FFFFFF` | `#161618` |
| `--bg-secondary` | `bg-fill` | `#F2F2F7` | `#2C2C2E` |
| `--bg-tertiary` | `bg-fill-2` | `#E8E8ED` | `#3A3A3C` |
| `--label-primary` | `text-label` | `#1D1D1F` | `#F5F5F7` |
| `--label-secondary` | `text-label-2` | `#6E6E73` | `#98989D` |
| `--label-tertiary` | `text-label-3` | `#86868B` (icons only) | `#8E8E93` |
| `--separator-hairline` | `border-separator` | `rgba(0,0,0,.08)` | `rgba(255,255,255,.10)` |
| `--accent-primary` | `bg-accent` | `#FF4D00` | `#FF4D00` |
| `--accent-fill` | `bg-accent-fill` | `#D13F00` (white text 4.75:1) | `#E04400` |
| `--accent-label` | `text-accent-label` | `#C2410C` (AA text) | `#FF7A40` |
| `--accent-tint` | `bg-accent-tint` | 10% orange | 16% orange |
| `--status-success/warning/error` | `text-success` etc. | `#15803D/#A15C00/#C92A2F` | `#34D399/#FCD34D/#FF6B6F` |

Rules: never write raw hex in components; use these utilities or `var(--token)`. Text on orange fill is always white on `--accent-fill`. Orange used as *text* must use `--accent-label` (≥4.5:1). `--label-tertiary` is for icons/decorative glyphs only.

## 3. Typography
- Stack: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", Geist, "Inter", system-ui, CJK fallbacks`.
- Antialiased. Headings `tracking-tight` (-0.02em) to `-0.03em` for display sizes.
- Every number (KPIs, durations, %, table numerics) uses `tabular-nums`.
- Scale: caption 11px/600 uppercase tracking 0.04em (labels), body 13–14px, title 17–20px/600, KPI 28–34px/700.

## 4. Surfaces & depth utilities (globals.css)
- `.surface-card` – elevated bg, hairline border, `--radius-card` (16px), `--shadow-card`.
- `.glass-bar` – `backdrop-filter: blur(20px) saturate(180%)` + translucent canvas + bottom hairline.
- `.glass-popover` – frosted floating panels/tooltips.
- Shadows: `shadow-elev-1` (cards), `shadow-elev-2` (hover / popovers), `shadow-elev-3` (modals). Dark mode adds `inset 0 1px 0 rgba(255,255,255,.06)`.

## 5. Navigation
- Sticky headers use `.glass-bar` with 1px bottom hairline; icon stroke 1.75; 44px touch targets on mobile.
- Sidebar adapts to theme (no fixed dark rail): active item = `bg-fill` pill + accent icon + semibold label.
- Mobile bottom bar = frosted glass, icon above 10–11px label, active = accent label color.

## 6. Tabs / segmented controls
- `.segmented` track (`bg-fill`, radius 10–12, padding 2–3px) + `.segmented-item`; active item = `bg-elevated` + `shadow-elev-1` + label color, inactive = `text-label-2`.
- Fixed font-weight across states (use `font-semibold` always) to guarantee **zero layout shift**.
- Keep existing ARIA (`role=tablist/tab`, `aria-selected`, `aria-pressed`, `aria-current`) and keyboard behavior untouched.

## 7. Dashboard
- Bento grid: card padding 20–24px, gaps 16–24px (`gap-4 lg:gap-6`), equal heights per row.
- KPI 3-tier: (1) caption label + monochrome 16px icon in `text-label-3`; (2) 28–32px bold `tabular-nums` figure; (3) soft tinted delta pill (`bg-success-tint text-success`).
- Tables: row height 52px, horizontal hairline dividers only, header caption style on `bg-canvas`-ish fill, hover `bg-fill/60`, numeric columns right-aligned + `tabular-nums`.
- Charts: palette from `chartTokens()`, split lines at ultra-low opacity, frosted tooltip, `tabular-nums`. Never change series data.

## 8. Controls & shapes
- Concentric radii: outer = inner + padding (e.g. track 12px with 3px padding → item 9px).
- Heights: 44px mobile, 36–40px desktop. Hierarchy: `.btn-primary` (accent), `.btn-secondary` (fill), `.btn-ghost`, `.btn-destructive`.
- Press feedback `active:scale-[0.97]`; `focus-visible` ring = 2px accent with 2px offset.

## 9. Motion
- Easing `cubic-bezier(0.22, 1, 0.36, 1)` (`ease-apple`), durations 150–280ms.
- Utilities: `.anim-fade-in`, `.anim-sheet-up`, `.anim-scale-in`, `.anim-slide-in-right`.
- Animate only `transform`/`opacity`. Always wrapped by the global `prefers-reduced-motion: reduce` fallback.

## 10. Accessibility checklist
- Text contrast ≥ 4.5:1 (≥ 3:1 for ≥ 18px bold); verify both themes.
- Visible `focus-visible` on all interactive elements; never remove outlines without replacement.
- Touch targets ≥ 44px on < 1024px.
- Respect `prefers-reduced-motion`.
