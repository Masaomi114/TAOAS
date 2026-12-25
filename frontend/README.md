# TAOAS frontend

The web app for TAOAS, built with **Vite + React + TypeScript**. It talks to
the FastAPI backend in `../backend` and has a small design system (colours,
text styles, shared components) so every page looks and feels the same.

The design system follows **Google Material Design 3** (seed colour sunset
orange `#8B5000`, Roboto Flex, light and dark themes), completed across all
shared UI primitives, desktop shells, and M1–M4 module pages in `v1.0.0`. Read
the [Material 3 design guide](docs/md3-design.md) (Chinese) for the colour,
typography, shape and state-layer token rules, and open `/design` (or
[md3-preview.html](docs/md3-preview.html)) in a browser to inspect the live
components in both light and dark modes.

These steps are written for **Windows** (PowerShell). They work the same way
on macOS and Linux.

## 1. Install Node.js (once)

1. Download the **LTS** version from <https://nodejs.org> and install it with
   the default options.
2. Open a **new** PowerShell window and check that it works:

   ```powershell
   node --version
   npm --version
   ```

   `node --version` should print `v22.12` or newer.

## 2. Install the frontend packages (once, and after `package.json` changes)

```powershell
cd frontend
npm ci
```

This creates the `node_modules` folder. Never commit it (it is in `.gitignore`).

## 3. Start the app with Oracle

The frontend needs the backend running at the same time. Complete the
[Oracle backend setup](../backend/README.md) first, including the Oracle
Client, `TAOAS_DEV` account and backend dependencies. From the repository root:

```powershell
.\start-dev.cmd
```

This prompts for the development password, applies Alembic migrations and
starts FastAPI and Vite together. Ctrl+C stops both. It does not seed demo data.
Use `start-dev.cmd --configure` when the saved connection parameters change.

For separate terminals after that setup:

**Terminal 1 — backend** (see [the backend guide](../backend/README.md) for the
first-time setup and Oracle Client environment variables):

```powershell
cd backend
.\.venv\Scripts\python.exe -m scripts.oracle_setup migrate
.\.venv\Scripts\python.exe -m scripts.oracle_setup serve
```

**Terminal 2 — frontend:**

```powershell
cd frontend
npm run dev
```

Open <http://localhost:5173>. Stop either server with Ctrl+C.

The frontend calls relative URLs such as `/api/trips`. Vite forwards every
`/api` request to the backend at `http://127.0.0.1:8000` (see
`vite.config.ts`), so you never write the backend address in your code.

If the page says *"Could not reach the server"*, the backend is not running.
Every protected page redirects unauthenticated visitors to `/login?next=...`
(while `/login`, `/register`, guest read-only `/moments` and public share/album
snapshot URLs remain accessible without signing in). The backend creates the
team accounts and the demo account `test@taoas.local` on every start, all with
the password `123456`; anyone can also create a normal account on `/register`.

## 4. Check your work

```powershell
npm run lint          # code style and common mistakes
npm test -- --run     # all tests once (use "npm test" to re-run on save)
npm run build         # type check and production build
```

All three must pass before you open a pull request; GitHub runs them too
("Frontend checks", on Ubuntu and Windows).

The app version shown in the account menu (`"TAOAS v1.0.1"`) comes from
`version` in `package.json` (`1.0.1`), read by `vite.config.ts` at build
time and formatted by `src/lib/version.ts`. It must match the backend's
version in `backend/app/__init__.py`; `backend/tests/core/test_version.py` checks this.

For the Windows app, `npm run build` output (`dist/`) is served by the
backend itself; see [packaging/README.md](../packaging/README.md).

## 5. Regenerate the API types after the backend contract changes

The TypeScript types for every request and response are generated from
`backend/contracts/openapi.json` into `src/api/schema.d.ts`:

```powershell
npm run gen:api
```

Commit the updated `schema.d.ts`. Never edit it by hand.

The [target API design](../backend/contracts/v1/README.md) has separate types:
run `npm run gen:api:target` to generate `src/api/target-schema.d.ts` from
`backend/contracts/v1/openapi.json`. Those operations are implementation targets;
the live API client continues to use `schema.d.ts` until its endpoints adopt them.

## 6. The design gallery: `/design`

Open <http://localhost:5173/design>. It shows every colour, text style and
shared component, with a **System / Light / Dark** switch at the top. Use it
to find the right component and to check that things look right in both
themes. (It is not linked from the menu; type the address.) From the
Material 3 components pull request on, it shows the Material 3 colour roles,
type scale and components in all their states (enabled, hover, focus,
pressed, disabled); it is the reference for how every screen should look.

You can also switch the theme for the whole app from the account menu (your
initials, top right).

## 7. The Data Sources page: `/settings/data-sources`

Open it from the account menu (your initials, top right) → **Data Sources**.
The integration lead uses it to choose where outside data comes from (mock data
or a real service such as Open-Meteo), to add API keys and to test each
connection. Changes apply to the backend's next request; no restart needed.
API keys are typed once and never shown again (only the last four
characters). See "Setting up data sources" in [the backend guide](../backend/README.md).

## 8. Where things are

```
src/
  api/client.ts          the ONLY place that calls fetch (apiGet, apiPost, ...)
  api/useApi.ts          load data in a page with loading and error states
  api/schema.d.ts        generated runtime types — do not edit
  api/target-schema.d.ts generated target v1 types — do not edit
  styles/tokens.css      Material 3 --md-sys-* colour, typescale, shape & motion tokens
  styles/global.css      base styles and MD3 typography classes (.md-title-large, ...)
  theme/                 light / dark / system mode provider
  components/            shared MD3 UI primitives (Button, Card, TextField, Badge, ...)
  lib/                   formatting, Malaysia destination catalogue, shared draft & savedBudget
  pages/                 shared pages (Sign in, Sign up, My Trips, New Trip, Trip shell, Data Sources, /design)
  modules/destination/   M1 — /destination AI consultant + Malaysia picker & /trips/:id/destination
  modules/budget/        M2 — /trips/:id/budget snapshots, category plan & Expense Ledger
  modules/itinerary/     M3 — /trips/:id/itinerary 2-column timeline, editor & conflict replan
  modules/journal/       M4 — /trips/:id/journal 3-day overview, posts, TripShare & public /moments
```

> **MD3 status (`v1.0.0`):** Complete. All shared components in `src/components/`, navigation shells, and M1–M4 desktop layouts use `--md-sys-*` tokens (`tokens.test.ts` and `noHardcodedColors.test.ts` enforce contrast and prevent hard-coded colours).

`src/api`, `src/styles`, `src/theme`, `src/components`, `src/lib`,
`src/pages` and `App.tsx` belong to the integration lead. Your folder in
`src/modules/` belongs to you.

## 9. How to build your module page

Your page is `src/modules/<module>/<Module>Page.tsx`. All four modules talk to
real backend endpoints (AI consultation, comparisons and catalog scoring for
destination; persisted `/api/budget/v1/*` snapshots, category plans and Expense
Ledger for budget; 435-place versioned scheduling and `/replan` for itinerary;
and 3-day trip overview, verified stop-linked posts, Travel Moments and MYT
trip albums for journal) and render through the shared MD3 components.

1. **Get the trip.** `const { trip, updateTrip } = useCurrentTrip()` (or
   `useCurrentTrip()`) gives you the active trip from `TripDetailPage`. Do not
   fetch `/api/trips/{id}` again inside a child tab.
2. **Load data through the client.** Use `useApi` with `apiGet` / `apiPost`
   from `src/api/client.ts`, and the generated `Schemas` types:

   ```tsx
   const { data, error, isLoading, reload } = useApi(`itinerary-${trip.id}`, () =>
     apiGet<Schemas['ItinerarySnapshot']>(`/api/itinerary/${trip.id}`),
   )
   if (isLoading) return <LoadingState />
   if (error || !data) return <ErrorState message={error?.message ?? ''} onRetry={reload} />
   ```

   For mutations (save, lock, replan, share), call `apiPost` / `apiPatch` /
   `apiDelete` in the event handler and catch `ApiError`.
3. **Build the screen from shared Material 3 components.** Import them from
   `../../components`: `Button` (`variant="filled" | "tonal" | "outlined" | "text"`),
   `ButtonLink`, `IconButton`, `Card`, `GroupedList`, `TextField`, `DateField`,
   `NumberField`, `TextArea`, `SegmentedControl`, `Badge`, `EmptyState`,
   `EstimatedBadge`, `UnavailableValue`, `SourceInfo`, and `Money`.
4. **Style with your own `<Module>Page.module.css`**, using only Material 3
   tokens: `color: var(--md-sys-color-on-surface-variant)`,
   `background: var(--md-sys-color-surface-container-low)`,
   `gap: var(--space-4)`, `border-radius: var(--md-sys-shape-corner-medium)`.
   Text sizes come from the type scale
   (`var(--md-sys-typescale-body-small-size)`) or the classes
   `md-title-large`, `md-body-small`, `tabular-nums`. The guide's
   [token mapping](docs/md3-design.md#5-token-对照表旧--新) lists the
   replacement for every old `--color-…`, `--text-…` and `--radius-…` token.
5. **Add a test** next to every new component: `<Name>.test.tsx`. Look at
   `ItineraryPage.test.tsx` for how to fake the backend with `vi.stubGlobal('fetch', ...)`.
6. **Check it on `/design` and on your page, in light AND dark mode, at
   375 px, 768 px and 1280 px wide** (use your browser's device toolbar). On
   a phone width the trip's four modules sit in a bottom navigation bar; from
   600 px they move to a navigation rail on the left. Press Tab through the
   page: every clickable thing must show a focus ring.

### The design rules in plain words

These follow Material Design 3. The [design guide](docs/md3-design.md#7-md3-设计规则白话版)
explains each one in more detail.

- **No colours in your code.** No `#hex`, `rgb()`, `hsl()` or colour names
  like `red`. Use the `--md-sys-color-…` tokens. A test fails if you forget.
  If no token fits, ask the integration lead.
- **No made-up sizes for text, spacing or corners.** Use
  `--md-sys-typescale-…`, `--space-…` and `--md-sys-shape-corner-…`.
- **Colours come in pairs.** Text and icons on a `X` background use `on-X`:
  `on-surface` on `surface`, `on-primary-container` on `primary-container`.
- **Use the primary colour sparingly.** The orange `primary` is only for the
  one main action (`FilledButton`), the selected item and links. Large areas
  use `surface` and the `surface-container` levels; depth comes from those
  levels, not from shadows. Only menus, dialogs and the FAB float with an
  elevation shadow.
- **Let the components handle states.** Hover, focus and pressed effects
  (state layers) are built into the shared components; do not recolour
  buttons in your page.
- **Two font weights only:** 400 and 500 (Roboto Flex). No gradients, emoji
  icons or extra colours. Icons come from `lucide-react`, 24 px by default.
- **Missing data:** show it with `<UnavailableValue>` — a neutral grey
  "Unavailable", never red or green.
- **Estimates:** show `<EstimatedBadge>` when `is_estimate` is true, plus the
  source. It uses the amber `caution` colour with an icon and the word
  "Estimated", so it never depends on colour alone and never looks like the
  orange primary colour.
- **External information** (weather, news, prices): show `<SourceInfo>` with
  the source and the time.
- **Money:** always `<Money amount={...} currency={trip.currency} />`.
- **Accessibility:** every input has a label, every icon-only button has a
  `label`, and anything clickable is at least 48 px tall and wide
  (`--md-sys-touch-target`). Use real headings
  (`h2`, `h3`) in order.
- **Do not change** shared components, tokens, other modules or `App.tsx`.
  Need a change there? Ask the integration lead (pull request reviewed by
  them). While the integration lead is moving your module to Material 3,
  pause style changes in your folder (see the guide's timeline).
- **Never import from another module's folder.** Need another module's data?
  Use the backend API.
