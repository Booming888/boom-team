---
trigger: always_on
description: Logic-lock guardrails for the Apple HIG UI elevation release. Applies to every edit in apps/web.
---

# Preserve Workflow — Logic Lock (Non-Negotiable)

These rules apply to every pass of the `release/apple-ui-elevation` work and any future visual refactor.

1. **100% logic preservation.** Never modify, refactor, or remove API calls, data-fetching hooks, state management, routing paths, URL parameters, authentication flows, form validation, or business logic.
2. **Event & binding integrity.** Preserve every existing `onClick`, `onSubmit`, `onChange`, `onKeyDown`, `href`, `to`, `ref`, `name`, `id`, `key`, `aria-*`, `role`, and `data-testid` attribute verbatim.
3. **Presentational scope only.** Edits are limited to styling, semantic design tokens, CSS/Tailwind classes, layout containers, visual hierarchy, icon sizing/alignment, and non-blocking animations. Presentational-only props (for example `tone`, `darkSurface`, `dark`) may change; data props may not.
4. **No raw hex drift.** After the semantic token layer exists (`apps/web/src/app/globals.css`, `apps/web/tailwind.config.ts`, `apps/web/src/lib/designTokens.ts`), never hardcode raw hex/RGB in components. Reference tokens (`bg-elevated`, `text-label`, `border-separator`, `var(--accent-primary)`, `chartTokens()`). Legacy hex classes on untouched lines are remapped centrally by the harmonization layer in `globals.css`.
5. **Log deviations, don't hack.** If logic is too coupled to restyle safely, or a rule conflicts with an existing constraint, leave the logic untouched and record file + reason in `.agents/DESIGN_DEVIATIONS.md`.
6. **Hard deployment gate.** Never merge, push, or deploy if typecheck, lint, tests, production build, or live browser verification fail, or if `git diff` shows unintended logic changes.

## Verification commands (PowerShell 5.1)

```powershell
pnpm lint; pnpm typecheck; pnpm test; pnpm --filter @pulselite/web build
git diff main --stat
```
