# TAOAS frontend

The web app for TAOAS, built with **Vite + React + TypeScript**. It talks to
the FastAPI backend in `../backend` and has a small design system (colours,
text styles, shared components) so every page looks and feels the same.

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
Every page except `/login` and `/register` needs a signed-in account; without
one you are sent to `/login`. With `FAKE_AUTH=true` in `backend/.env` the
backend creates the team accounts (for example `test@taoas.local`), all with the
password `123456`; anyone can also create an account on `/register`.

## 4. Check your work

```powershell
npm run lint          # code style and common mistakes
npm test -- --run     # all tests once (use "npm test" to re-run on save)
npm run build         # type check and production build
```

All three must pass before you open a pull request; GitHub runs them too
("Frontend checks", on Ubuntu and Windows).

The app version shown in the account menu ("TAOAS v0.1.0 EA") comes from
`version` in `package.json` (`0.1.0-ea`), read by `vite.config.ts` at build
time and formatted by `src/lib/version.ts`. It must match the backend's
version in `backend/app/__init__.py`; a backend test checks this.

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
themes. (It is not linked from the menu; type the address.)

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
  api/client.ts        the ONLY place that calls fetch (apiGet, apiPost, ...)
  api/useApi.ts        load data in a page with loading and error states
  api/schema.d.ts      generated types — do not edit
  styles/tokens.css    all colours, sizes, spacing, radii and motion
  styles/global.css    base styles and text-style classes (.text-title2, ...)
  theme/               light / dark mode
  components/          shared components (Button, GroupedList, ...)
  lib/format.ts        date, time, money and number formatting
  pages/               shared pages (My Trips, New Trip, trip page, Data Sources, /design)
  modules/destination/ M1 — Destination page
  modules/budget/      M2 — Budget page
  modules/itinerary/   M3 — Itinerary page
  modules/journal/     M4 — Journal page
```

`src/api`, `src/styles`, `src/theme`, `src/components`, `src/lib`,
`src/pages` and `App.tsx` belong to the integration lead. Your folder in
`src/modules/` belongs to you.

## 9. How to build your module page

Your page is `src/modules/<module>/<Module>Page.tsx`. It already loads data
from your module's stub endpoints and shows it with the shared components —
start from it.

1. **Get the trip.** `const trip = useCurrentTrip()` gives you the trip the
   user opened. Do not load it again.
2. **Load data through the client.** Use `useApi` with `apiGet` / `apiPost`
   from `src/api/client.ts`, and the type names exported there:

   ```tsx
   const { data, error, isLoading, reload } = useApi(`budget-${trip.id}`, () =>
     apiGet<BudgetEstimate>(`/api/budget/${trip.id}`),
   )
   if (isLoading) return <LoadingState />
   if (error || !data) return <ErrorState message={error?.message ?? ''} onRetry={reload} />
   ```

   For a button that sends something (save, share), call `apiPost` /
   `apiPatch` in the click handler and catch `ApiError`.
3. **Build the screen from shared components.** Import them from
   `../../components`: `GroupedList` + `GroupedListRow` for lists and details,
   `Card` for a score or summary, `Button`, the form fields (`TextField`,
   `NumberField`, `DateField`, `TextArea`), `Badge`, `EmptyState`.
4. **Style with your own `<Module>Page.module.css`**, using only tokens:
   `color: var(--color-secondary-label)`, `gap: var(--space-4)`,
   `border-radius: var(--radius-row)`. Text sizes come from tokens too
   (`var(--text-footnote-size)`) or the classes `text-title2`,
   `text-footnote`, `text-secondary`, `tabular-nums`.
5. **Add a test** next to every new component: `<Name>.test.tsx`. Look at
   `ItineraryPage.test.tsx` for how to fake the backend with `vi.stubGlobal('fetch', ...)`.
6. **Check it on `/design` and on your page, in light AND dark mode, on a
   wide window and a narrow one** (about 375 px; use your browser's device
   toolbar).

### The design rules in plain words

- **No colours in your code.** No `#hex`, `rgb()`, `hsl()` or colour names
  like `red`. Use the `--color-…` tokens. A test fails if you forget.
  If no token fits, ask the integration lead.
- **No made-up sizes for text or spacing.** Use `--text-…` and `--space-…`.
- **Quiet design.** Hierarchy comes from size, weight and grey levels, not
  from many colours. The blue accent is only for the main action, the
  selected item and links. No gradients, heavy shadows, emoji icons or big
  coloured backgrounds. Icons come from `lucide-react` with `strokeWidth={1.75}`.
- **Missing data:** show it with `<UnavailableValue>` — a neutral grey
  "Unavailable", never red or green.
- **Estimates:** show `<EstimatedBadge>` when `is_estimate` is true, plus the
  source.
- **External information** (weather, news, prices): show `<SourceInfo>` with
  the source and the time.
- **Money:** always `<Money amount={...} currency={trip.currency} />`.
- **Accessibility:** every input has a label, every icon-only button has a
  `label`, and anything clickable is at least 44 px tall. Use real headings
  (`h2`, `h3`) in order.
- **Do not change** shared components, tokens, other modules or `App.tsx`.
  Need a change there? Ask the integration lead (pull request reviewed by
  them).
- **Never import from another module's folder.** Need another module's data?
  Use the backend API.
