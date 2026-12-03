# Sport Type Icons & Labeling Guide

**Status:** Step 1 complete; remaining surface wiring is tracked below
**Last Updated:** 2026-11-26
**Related Docs:** [DESIGN.md](./DESIGN.md) | [dashboard-sports-data-sources.md](./dashboard-sports-data-sources.md)

## Purpose

Track the icon mapping, display-label rules, and UI surfaces for sport types across Personal News so custom SVG sport icons can be dropped in cleanly and kept consistent across the Sports widget, standalone Sports page, Settings, and Onboarding.

---

## Decisions & Conventions

- **General UI chrome:** Continues to use `lucide-react` (`Trophy` remains the generic "Sports" icon in the sidebar and Sports page header).
- **Sport-specific icons:** Will use **custom SVG icons** (rather than Lucide stand-ins or a second icon library) so each sport has a recognizable symbol that matches the app's Lucide visual style.
- **Display labels:** Always use `getSportLabel(sport)` from `src/shared/sports.ts` instead of rendering raw sport IDs:
  - `"Baseball"` → **Baseball**
  - `"Basketball"` → **Basketball**
  - `"Ice Hockey"` → **Hockey**
  - `"all"` → **All Sports**
- **Single source of truth:** All sport icons and sport pills should pull from one central mapping (`SportIcon` + `SportLabel` in `src/renderer/src/modules/sports/SportLabel.tsx`, or a dedicated `SportIcon.tsx` re-exported there).

---

## Current vs. Target Icon Mapping

| Sport ID (`src/shared/sports.ts`) | Display Label (`getSportLabel`) | Current Icon (`lucide-react` stand-in) | Target Custom SVG | Status |
| :--- | :--- | :--- | :--- | :--- |
| `Baseball` | Baseball | Custom `BaseballIcon` | Custom baseball SVG | Done |
| `Basketball` | Basketball | Custom `BasketballIcon` | Custom basketball SVG | Done |
| `Ice Hockey` | Hockey | Custom `HockeyIcon` | Custom hockey SVG | Done |
| *(Unknown / fallback)* | Raw string | `Trophy` (`lucide-react`) | Keep `Trophy` (`lucide-react`) | Ready |
| *(App nav / generic Sports)* | Sports | `Trophy` (`lucide-react`) | Keep `Trophy` (`lucide-react`) | Ready |

---

## Custom SVG Guidelines

To blend cleanly with `lucide-react` icons across light and dark themes:

- **ViewBox & grid:** `viewBox="0 0 24 24"` (standard Lucide 24×24 grid).
- **Stroke & fill:** `fill="none"`, `stroke="currentColor"`, `strokeWidth="2"`, `strokeLinecap="round"`, `strokeLinejoin="round"`.
- **Theme safety:** Rely on `currentColor` rather than hardcoded colors so icons adapt automatically to light/dark themes and muted/active states.
- **Accessibility:** Accept `className` and standard SVG props; default decorative icons to `aria-hidden="true"`.
- **Standard sizes in the UI:**
  - Compact pill / dense metadata: `h-3 w-3` (12px)
  - Default pill / card badge / settings pill: `h-3.5 w-3.5` (14px) or `h-4 w-4` (16px)
  - Sports page section header (`<h2>`): `h-5 w-5` (20px)

---

## Update Checklist (When Custom SVGs Are Ready)

### 1. Add Custom SVG Components & Shared Helper
- [x] Add the custom SVG icon components (e.g. `src/renderer/src/modules/sports/sport-icons.tsx` or `src/renderer/src/components/icons/sports/`).
- [x] Update `src/renderer/src/modules/sports/SportLabel.tsx`:
  - Replace the Lucide stand-ins (`CircleDot`, `Dribbble`, `Snowflake`) in `SPORT_ICONS` with the custom SVG components.
  - Export a reusable `<SportIcon sport={sport} className={...} />` component alongside `<SportLabel />`.
  - Render `getSportLabel(sport)` (instead of raw `sport`) for the visible text and `title` attribute so `"Ice Hockey"` displays as `"Hockey"`.
- [x] Update unit tests in `src/renderer/src/modules/sports/__tests__/game-card-utils.test.ts` (and any affected widget tests) to cover `"Hockey"` display text and the custom SVG icons.

### 2. Sports Widget Surfaces
- [x] **Small / Compact view** (`src/renderer/src/modules/sports/CompactSportsView.tsx`, ~L166): Already uses `<SportLabel size="compact" />` — verify visually once `SportLabel` is updated.
- [x] **Featured Next Game** (`src/renderer/src/modules/sports/FeaturedNextGame.tsx`, ~L111): Already uses `<SportLabel />` — verify visually.
- [x] **Medium / Large Live Game view** (`src/renderer/src/modules/sports/MediumLiveGameView.tsx`, ~L240): Already uses `<SportLabel />` — verify visually.
- [x] **All Games view** (`src/renderer/src/modules/sports/AllGamesView.tsx`, ~L173–177 and ~L217–221):
  - Replace plain text sport label in the "Next up" fallback card with `<SportLabel size="compact" />` (when `showSportLabels` is true).
  - Replace text-only `<Badge variant="outline">` in league headers with `<SportLabel size="compact" />` (when `showSportLabels` is true).
- [x] **My Teams view** (`src/renderer/src/modules/sports/TodayTeamsView.tsx`, `TeamCards.tsx`, `league-display.ts`):
  - Decide whether to keep compact `"Hockey · NHL"` text or prepend `<SportIcon className="h-3 w-3" />` when `showSportLabels` is true.
- [x] **Widget Settings Panel** (`src/renderer/src/modules/sports/SportsSettingsPanel.tsx`):
  - Optional: add `<SportIcon />` inside the sport selector items (keep `All Sports` using `Trophy` or no icon).

### 3. Standalone Sports Page Surfaces
- [x] **Sport section headers** (`src/renderer/src/routes/Sports.tsx`, ~L438–440):
  - Add `<SportIcon sport={sport} className="h-5 w-5 text-muted-foreground" />` alongside `<h2>{getSportLabel(sport)}</h2>`.
- [x] **Today's Games Strip** (`src/renderer/src/modules/sports/TodayGamesStrip.tsx`):
  - Collapsed bar (~L252–257): Replace text-only `<Badge>` showing raw `selectedEvent.sport` with `<SportLabel sport={selectedEvent.sport} size="compact" />`.
  - Expanded game cards (~L350–352): Replace plain uppercase `<p>{event.sport}</p>` with `<SportLabel sport={event.sport} size="compact" />` (or `<SportIcon />` + `getSportLabel(event.sport)`).
- [x] **Expanded Game Card** (`src/renderer/src/modules/sports/ExpandedGameCard.tsx`, ~L221–223):
  - Replace plain muted `<span>{resolvedDetail.sport}</span>` with `<SportLabel sport={resolvedDetail.sport} size="default" />`.
- [x] **Team Stat Card** (`src/renderer/src/modules/sports/TeamStatCard.tsx`, ~L218–225):
  - Change raw `{team.sport}` to `{getSportLabel(team.sport)}` (optional: prepend `<SportIcon />`, though the card already sits inside a sport section).

### 4. Settings & Onboarding Surfaces
- [x] **Sport Order Control** (`src/renderer/src/modules/sports/SportOrderControl.tsx`, ~L50–51):
  - Optional: add `<SportIcon sport={sport} className="h-3.5 w-3.5 text-muted-foreground" />` next to `getSportLabel(sport)` inside each draggable pill.
- [x] **Sports Settings Tab** (`src/renderer/src/modules/sports/SportsSettingsTab.tsx`, ~L532–536):
  - Optional: add `<SportIcon />` to the sport dropdown items.
- [x] **Onboarding Sports Step** (`src/renderer/src/components/onboarding/SportsStep.tsx`, ~L191):
  - Change `({team.sport})` in the added teams list to `({getSportLabel(team.sport)})`.

### 5. Verification After Implementing
- [x] Run `npm run typecheck` and focused Vitest tests (`npm test -- src/renderer/src/modules/sports`).
- [ ] Visually inspect all widget sizes (Small, Medium, Large) and the `/sports` + `/settings?tab=sports` routes in `npm run dev:renderer-browser` (both light and dark themes).
- [x] Run `npm run test:renderer-browser` to verify layout and capture updated screenshots.

---

## Adding a Future Sport or Swapping an Icon

1. Add the sport ID and display label to `SPORTS_OPTIONS` in `src/shared/sports.ts`.
2. Add or update the custom SVG component and register it in `SPORT_ICONS` (typed with `satisfies Record<SupportedSport, ...>` so TypeScript enforces coverage for every supported sport).
3. Update the **Current vs. Target Icon Mapping** table in this document.
