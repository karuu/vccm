# DentAttain v5 · Ngiti Dental Clinic

DentAttain does predictive no-show analytics and clinic management for Ngiti Dental Clinic in Molino, Cavite.
v5 refactors the single-file v4 prototype (`dentattain-prototype 2.html`) into ES modules. It adds validated
persistence, hashed credentials, role-based access control, a Web Worker for analytics, error
boundaries throughout, and the **Midnight Sapphire & Warm Champagne** theme.

There are no runtime dependencies and no build step. You need Node 20+ only to run the dev server and the tests.

## Run

```powershell
npm start
```

Then open http://localhost:5173. Serve the app over http(s); opening `index.html` as a file won't work because
WebCrypto, IndexedDB signing keys and module workers need a secure origin. `localhost` counts as one.

```powershell
npm test
```

### Single shareable HTML file

```powershell
npm run build:single
```

This writes `dist/DentAttain.html`, a self-contained file with every script, style, icon and the analytics
worker inlined. Anyone can open it by double-clicking; no server or install is needed. The build is a small
dependency-free bundler (`scripts/build-single.mjs`) that also pins the inline script with a CSP hash.
When a browser opens the file without WebCrypto (for example as a `data:` URL or in some in-app file viewers),
password checks fall back to a pure-JavaScript PBKDF2 (`src/security/sha256.js`). It produces identical hashes
but is slower: about 2 s per sign-in. Each person's demo data lives in their own browser.

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Admin (Carmela Reyes) | admin@ngiti.ph | `Admin#Ngiti2026` |
| Receptionist (Ana Cruz) | frontdesk@ngiti.ph | `Desk#Ngiti2026` |
| Patient, adult (Jose Ramirez) | jose.ramirez@email.com | `Patient#2026` |
| Patient, minor (Trisha Javier, 15) | trisha.javier@email.com | `Patient#2026` |

These passwords exist **only in this README**. The code stores salted PBKDF2 hashes
(`src/data/seed-accounts.js`). The demo cards on the sign-in page fill in the email only.
To regenerate a hash, run `npm run hash -- "<password>"`.

## Architecture

```
index.html            entry point, CSP, boot splash
server.mjs            zero-dependency static server with security headers
styles/               tokens.css (theme) → base → layout → components → charts → views → states → responsive
src/
  main.js             boot: store → auth → analytics worker → events → first render
  config/constants.js clinic reference data (services, consents, risk plan, model features)
  core/               pure helpers: utils, schema (runtime validation), logger (error capture)
  data/               models (schemas), store (load/migrate/validate/persist/sync), persistence adapters,
                      seed + seed-accounts, selectors
  security/           crypto (PBKDF2, HMAC, device key), auth (sessions, lockout, account seal), rbac
  analytics/          engine (pure scoring + aggregates), worker (Web Worker), client (main-thread cache)
  domain/             scheduling rules, waitlist matching
  ui/                 shell, components, charts, model charts, icons, toast, tooltip
  views/              one module per screen (auth, dashboard, appointments, booking, portal, analytics, …)
  app/                state, router, policy (authorization), actions/inputs/forms, workflows, events, render
tests/                node:test suites for schema, security, analytics engine and store migration
```

Layering: `core` and `analytics/engine` are pure (no DOM, no state), so the worker and the tests can import them.
Views produce HTML strings from state. All user interaction goes through `app/events.js`, which authorizes
each handler before running it.

## What changed from the v4 prototype

### Persistence and schema validation (`data/models.js`, `data/store.js`, `core/schema.js`)
- Every stored record passes through a runtime schema before the UI sees it. Missing or wrong-typed fields are
  repaired to safe defaults, invalid list items are dropped, and every repair is logged with its path.
- A referential pass removes records that point at missing patients, dentists or appointments. In v4 these caused
  `TypeError: cannot read properties of undefined` deep inside views.
- Migrations run in order: v3 → v4 → v5. v4 plaintext passwords are hashed during migration, and the insecure
  `dentattain.keep` key is deleted.
- If stored data can't be parsed or repaired, the app starts from a fresh seed instead of a blank screen.
- Storage access goes through adapters (`data/persistence.js`) that fall back to memory when storage is full,
  blocked or unavailable, and tell the user.

### Security and RBAC (`security/`, `app/policy.js`)
- **Passwords:** PBKDF2-SHA256 with 600,000 iterations and a per-user salt. Comparisons are constant-time, and the
  key derivation runs even for unknown emails so response timing doesn't reveal which emails exist.
- **No client-side privilege toggle:** the "I am signing in as" role selector is gone. The account decides the role.
  Sessions carry no role; it is re-read from the account on every check.
- **Sessions:** a random session ID in an HMAC-signed token. The signing key is a non-extractable WebCrypto key
  kept in IndexedDB. Sessions have a 12-hour absolute lifetime (7 days with "keep me signed in"). Staff sessions
  time out after 30 minutes idle, patient sessions after 60.
- **Account seal:** the account table carries an HMAC. If someone edits storage (for example promoting a patient
  to Admin or swapping the admin password hash), the next load restores staff roles and seeded credentials from
  `seed-accounts.js`, demotes unverified staff accounts, and writes an audit entry.
- **Brute force:** after 5 failed attempts the email is locked, starting at 30 s and doubling up to 15 min.
- **RBAC:** `security/rbac.js` maps roles to permissions:
  - Admin (Carmela Reyes) gets everything, including the model, settings and data reset.
  - Receptionist (Ana Cruz) gets operations only.
  - Patients get ownership-scoped permissions only: they can act on records whose `patientId` is their own.
  - Minors such as Trisha Javier can't change consent or contact preferences, and their data requests are routed
    for guardian confirmation.
- **Fail-closed authorization:** every click, input, change and form handler has a rule in `app/policy.js`.
  A handler without a rule is denied. Drawers and modals re-check access at render time, so a patient can't open
  another patient's appointment, even with a hand-crafted `data-a` element.
- **Content Security Policy** (server header plus meta tag): scripts are `'self'` only, with no inline handlers.
  The policy allows inline *style attributes*, because views set per-element colours and widths.

> **Limits of a browser-only app.** All of the above runs in the browser. It stops UI mistakes, edited storage,
> forged DOM events and stale sessions. It can't stop someone who rewrites the JavaScript in DevTools.
> Production needs a server that enforces the same permission matrix (`rbac.js` is written to be ported
> directly), stores the password hashes, and issues HttpOnly session cookies. Storage access is already behind an
> adapter, so the store can move to an API without touching the views.

### Analytics off the main thread (`analytics/`)
- `engine.js` holds the risk model, demand aggregation, ROC/PR curve generation, calibration and the four analytics
  slides as pure functions over a data snapshot.
- `worker.js` runs the engine in a module Web Worker. After each store change, the client sends one snapshot. The
  worker rescores every appointment (about 20 ms for 818 appointments) and answers deck and curve requests.
- `client.js` gives views synchronous, cached accessors (`riskOf`, `stats`, `deckData`, `modelCurves`) that serve
  the last result while a new one is computed. Only single new records, such as a booking-wizard estimate, are
  scored on the main thread.
- If workers are unavailable or the worker fails, the same engine runs on the main thread in batches of 200 that
  yield between chunks.

### Error boundaries (`app/render.js`, `app/events.js`, `core/logger.js`)
- Each region (header, navigation, page, footer, dialogs) renders inside its own boundary. A failing view shows a
  recoverable "could not be displayed / Try again" card while the rest of the app keeps working.
- Every chart is wrapped (`chartSafe`), so bad data shows an inline notice instead of breaking the slide.
- Every handler, sync or async, runs inside a try/catch that logs the error and tells the user, so nothing fails
  silently. Global `error` and `unhandledrejection` handlers report to the same logger, with toasts throttled.
- Mount points are checked before use. If `#app`, `#toasts` or `#tip` is missing, it is recreated. A drawer whose
  record has disappeared closes instead of rendering half-broken. Focus and carousel hooks tolerate missing nodes.

### Design system: Liquid Glass (`styles/tokens.css`, `styles/base.css`)
Two appearances, switched by the header toggle or the OS setting: **Graphite** (dark, smoked glass over deep
graphite light) and **Frost** (light, frosted white over soft daylight). Ngiti's Warm Champagne `#E9CF9B` is kept
for the brand mark, signatures and hero emphasis only. Every colour, spacing step (4-pt grid), radius and duration is
a token. The legacy names (`--ink`, `--hi`, `--lo`, …) still alias them, so inline styles in views keep working.

Each floating surface (header, sidebar, cards, dialogs, drawers, toasts, tooltips) is built from four layers:
1. a translucent tint with `backdrop-filter: blur() saturate()` over a fixed, static ambient-light layer;
2. a top sheen painted into the background;
3. a 1px specular rim (a gradient stroke cut out with `mask-composite`);
4. a pointer-following highlight (`src/ui/liquid.js`, pointer devices only).

Panes nested inside a card use translucency plus a bevel instead of a second blur. Buttons are glass capsules
without blur, which keeps tables with many buttons cheap to composite.

Motion uses real spring curves (CSS `linear()`, with a cubic-bezier fallback): presses compress in 120 ms and
spring back, and dialogs, drawers and toasts enter on a spring and leave with a short fade. A glass "lens" glides
between selected items in the sidebar, segmented controls, analytics tabs and reminder lanes.

**Rendering.** `src/ui/morph.js` patches the DOM instead of replacing `#app` on every state change. This is what
lets transitions run, and it stops open dialogs replaying their entrance on every click. The page wrapper is keyed
by route, so the page entrance plays only on navigation. Form controls keep innerHTML semantics; the one exception
is that a focused text field keeps what the user is typing.

**Accessibility.** `prefers-reduced-motion` removes animation. `prefers-reduced-transparency` (macOS/iOS "Reduce
transparency", Windows "Transparency effects" off) and browsers without `backdrop-filter` get opaque surfaces with
the rim and depth kept. Those fallbacks sit at the end of `responsive.css` so they win the cascade.

## Tests

```
schema     repair semantics, plaintext stripping, seed validity, referential clean-up
security   PBKDF2 verify, seeded hashes, constant-time compare, role matrix, ownership, minors, password policy
engine     scoring bounds and explanations, confirmation effect, curves/AUC, structured-clone safety
store      v4 → v5 migration (hashing, legacy key removal), corrupt-JSON fallback, repair + change events
```

The browser flows were also checked by hand on localhost:
- Sign-in for each role.
- Forged staff actions from a patient session (blocked, data unchanged).
- Storage role escalation and admin-hash swap (detected and restored).
- Eleven kinds of corrupted records (repaired; no error cards).
- Receptionist blocked from Settings.
- An end-to-end front-desk booking.
- The minor-account restriction.
