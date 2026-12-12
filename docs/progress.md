# Archly build progress

Running log of the DraftDB → Archly work on the `archly` branch.

## Phase 0: rename DraftDB → Archly

**Built**
- User-facing name changed everywhere: metadata (title, OpenGraph, Twitter), landing page, auth, editor, share page, AI prompts, codegen headers, GitHub PR titles and bodies, MCP server, README, docs, eval report titles, test names.
- Logo: only the wordmark text changed ("Arch" + "ly" in the primary colour, the same two-tone style as "Draft" + "DB"). Icon unchanged.
- Tagline "Archly: the AI app architect" in metadata, the landing hero (same element and style) and the footer.
- `package.json` name `archly`; MCP package `archly-mcp`.

**Kept on purpose (nothing breaks)**
- MongoDB database (from `MONGODB_URI`) and collection names: unchanged.
- Session cookie `dd_session`: it never contained "draftdb", so it is unchanged and nobody is logged out.
- Dev-only fallback session secret: unchanged, so local dev sessions survive.
- `./.data/draftdb.json` (local file store): unchanged path.
- All URLs and API routes: unchanged. The live demo moved with the Vercel rename to `archly-ai.vercel.app` (the old `draftdb-ai.vercel.app` now returns 404), and all links point there.

**Migrated**
- localStorage keys `draftdb:try`, `draftdb:try:chat`, `draftdb:theme`, `draftdb:github-repo` and `draftdb:guest-name` → `archly:*`. The old value is copied to the new key on first read and then removed (`src/lib/storage-keys.ts`; the pre-paint theme script does the same).
- Env vars: `ARCHLY_STORE` (new) or `DRAFTDB_STORE` (old) both work; `ARCHLY_ROOT` or `DRAFTDB_ROOT` for the MCP server.
- MCP: new projects use `archly.schema.json` + `.archly/`; repositories that already have `draftdb.schema.json` / `.draftdb/` keep using them.
- GitHub: new PR branches are `archly/<slug>-<time>`; existing `draftdb/...` branches are never read or touched.

**Tests:** `npm run check` passed (30 files, 402 tests, including new rename tests). `npm run e2e` passed (5/5) after updating the landing heading expectation.
- Logo: at the user's request the mark was redrawn as an Archly "A" in the same tile, colours and dashed/solid stroke style; `src/app/icon.svg` adds a matching favicon.
- GitHub repo renamed to `ketulmehta13/Archly` by the user; local `origin` updated. History checked: no commit on `main` or `archly` carries Claude attribution.

## Phase 1: spec model, migration, dispatcher, workspaces, module stepper

**Built**
- One project spec: `requirements`, `database`, `backend`, `frontend`, `design` (+ `tableTags`), `specVersion: 2` (`src/core/spec/types.ts`). The database section is the existing schema, stored as before in `currentSchema`; the other sections are stored in `project.spec`.
- Migration on read (`src/core/spec/migrate.ts`): old projects (a bare v1 schema) are wrapped with empty sections and no data loss; each section is validated separately, so one broken section is reset without losing the others.
- One ops dispatcher (`src/core/ops/spec.ts`): ops are parsed per module, and ops from another module are rejected as `OUT_OF_SCOPE` (this is how module AIs are scoped on the server). `applySpecOps` drives the apply, manual, undo and redo routes and the client store.
- Database module: the existing ops plus `tagTable` (link tables to features/roles); tags are pruned when a table is dropped.
- Versions and chat messages record `spec` and `module`.
- Workspaces: `workspaces` + `members` collections, roles owner/editor/viewer, a personal workspace per user (legacy projects adopted into it), current workspace in the `archly_ws` cookie, a workspace switcher + create form on the dashboard, and access checks on every project route (404 for non-members, 403 for a role that is too low). Viewers get a read-only editor (no autosave).
- Module progress (`src/core/spec/progress.ts`: empty/started/done + a summary per module) and the module stepper (`src/components/editor/module-bar.tsx`). The bar only shows once a project has more than one module, so a database-only editor looks exactly as before.

**Fixed**
- A circular-order bug in the workspace store (`INITIAL_EXTRAS` was declared after the store that reads it) crashed every editor page in the production build. Found by the e2e run, fixed, and checked by loading `/`, `/try` and `/register` on a production server.

**Checks:** `npm run check` (lint, typecheck, 33 files / 427 unit tests) passed; `npm run build` passed.

## Phase 2: Requirements module

**Built**
- Requirements section: app name + pitch, features (MVP/later, small/medium/large), roles, user stories (role, "I want to", "so that", feature) and non-functional notes.
- 12 typed ops through the one dispatcher (`src/core/modules/requirements/ops.ts`). Features and roles are referenced by name, stories and notes by id. Removing a role or feature cleans every reference to it (stories, table tags, and later endpoint/page roles and permissions).
- Validator (`requirements/validate.ts`): no name/pitch/roles, no MVP, oversized MVP, MVP feature without a story, role without a story, story without a feature. MVP effort estimate from complexity (2/5/10 days per feature).
- Scoped module agents (`src/server/ai/module-draft.ts` + `src/core/modules/agents.ts`): one generic draft → validate → retry loop. The server only accepts the agent's own module ops (others are rejected as OUT_OF_SCOPE and sent back to the model). Used by both `/api/projects/:id/ai/draft` and the guest `/api/ai/draft` (body `module`).
- Offline mock agent (`src/server/ai/mock-modules.ts`): turns an app idea into a full requirements draft (shop, blog, booking, tasks, courses, or a generic app) and understands simple edits.
- One chat per module: messages carry `module`, history and "superseded" only apply within a module.
- Requirements view (`src/components/editor/modules/requirements-view.tsx`) built from the existing fields, buttons and card styles; draft previews highlight added/changed/removed items; viewers are read-only. "Draft the database from these requirements" hands the requirements to the database agent.
- Side panel for non-database modules: Issues (module validator, with "Fix with AI"), Comments, History. Canvas-only toolbar buttons are hidden outside the database. The open module is kept in the URL (`?m=requirements`).
- Database tags: a Requirements section in the table inspector (feature/role chips + "Suggest", from `database/tags.ts`). It only appears once requirements exist, so the database editor looks the same as before.

**Checked by hand (production build, mock AI):** idea → draft → preview → apply on /try, database tab unchanged, tag suggestion, no console errors.

**Checks:** lint, typecheck, 35 files / 448 unit tests, build: all passed.

## Phase 3: Backend module

**Built**
- Backend section: stack (Next.js / Express / NestJS / Django), auth (session, JWT, OAuth + providers), endpoints (method, path, summary, resource, request/response fields mapped to columns, sign-in, roles, tables), permission matrix (role × resource × CRUD), background jobs (cron / event / manual) and env vars.
- 14 typed ops (`src/core/modules/backend/ops.ts`), including `generateCrud`, which expands to list/get/create/update/delete endpoints through one deterministic generator (`backend/crud.ts`) shared by the AI, the UI and the validator's fixes. Paths are normalized ("{id}" → ":id"), route clashes rejected, cron and env var names validated.
- Validator (`backend/validate.ts`): deleted tables/columns/roles, public writes, repeated params, tables without endpoints, missing permissions, bad cron, env vars the chosen auth needs. Most issues have a one-click fix.
- OpenAPI 3.1 export (JSON + YAML, deterministic) in a new Code tab (`components/editor/code/module-code-panel.tsx`, reused by later modules).
- Backend agent (prompt with read-only requirements + database context) and an offline mock (CRUD for every table, "only admins can delete X", nightly jobs, auth/stack switches, env vars).
- Backend view (`modules/backend-view.tsx`).

**Checks:** lint, typecheck, 36 files / 461 unit tests, build: all passed. Checked by hand in the production build (mock CRUD draft → apply → OpenAPI tab).

## UX cleanup + collapsible AI chat (after Phase 3)

**Editor shell**
- AI chat collapsed by default to a ✨ button on the left edge (tooltip "Ask AI", Ctrl/⌘ K). It slides in (200 ms, off with reduced motion) and pushes the content from 1280px up, or opens as an overlay drawer below that. Esc, the ✨ button or the close button in the chat header close it. The chat stays mounted, so the conversation and the typed message survive closing. Focus moves into the chat on open and back to ✨ on close.
- It opens by itself only on a module's first visit in a session while that module is empty, or when an AI request is sent from elsewhere (Fix with AI, Draft the database, Let AI design it, the Ask AI bar).
- The open / closed state of the chat and the side panel is remembered in local storage (`archly:panels`, per browser). Automatic opens are not remembered.
- With the chat closed: a dot on ✨ when a draft is ready, and a draft bar in the main area (Apply / Preview / Discard, then Apply / Discard / Close while previewing), so reviewing never needs the chat. A compact "Ask AI to change…" input sits at the bottom of the main area and sends to the same chat.
- The top bar's chat toggle was removed (the ✨ button replaces it).
- The stepper always shows all six steps (Requirements, Database, Backend, Frontend, Design, Export), with a check when done, the current step highlighted, and an amber count of open issues. Steps not built yet are visible but disabled. The double scrollbars on the stepper and the side-panel tabs are gone.
- Placeholders are lighter (60% muted) and are hints, not sample data.

**Module pages (shared parts in `modules/doc-parts.tsx`)**
- Same frame on every module page: a title, a one-line summary, one primary action, a max content width, and 8/12/16/24 spacing. Sections share one header style, rows sit in one card separated by thin dividers, and body text is 14px.
- Empty module: one small centred block with an icon, one line, one button and "or add manually". Empty section: one muted line with a link to fix it.
- Rows (features, roles, stories, endpoints, jobs) are collapsed to a one-line summary and expand to edit. "+ Add …" opens an inline form (Esc cancels).
- Requirements: primary "Draft the database" (empty state: "Describe your app", which opens the chat).
- Backend: primary "Generate endpoints" opens a small dialog (tables + actions, "Let AI design it"). Stack and auth live in a collapsed Settings row. The Permissions section shows a one-line hint with a link when there are no roles. The job form has no prefilled cron. The Issues panel's "No endpoints" issue links to the primary action instead of repeating it.
- Chat suggestions: at most 3, never the page's primary action, and only while the chat is empty.

**Checks:** lint, typecheck, 37 files / 466 unit tests (new: `tests/unit/lib/panels.test.ts`) and build all passed. Visual check at 1366/1440/1920 in light and dark is deferred to the final browser pass (browser check rule).

## Phase 4: Frontend module

**Built**
- Frontend section: framework (Next.js App Router / React + Vite), pages (name, route with [params], purpose, roles, layout, nested components, data needs: endpoint + when), layouts, main menu (ordered) and links between pages.
- 13 typed ops (`src/core/modules/frontend/ops.ts`). Pages are referenced by name or route and endpoints as "METHOD /path". Routes are normalized (":id" / "{id}" become "[id]") and clashes rejected. Removing a page cleans up the menu and links, removing a component removes its children, and removing a role or layout clears references to it.
- `generatePages`: a deterministic generator (`frontend/generate.ts`) creates Home plus list / detail / new pages per API resource (or one page per MVP feature before there is an API), adds them to the menu and links list pages to their detail and new pages. The AI, the "Generate pages" dialog and the validator fix all share it.
- Validator (`frontend/validate.ts`): deleted roles, endpoints and layouts; pages nobody can reach; no menu; route params with no data; public pages calling sign-in endpoints; roles that may open a page but not call its endpoint. Most issues have a one-click fix, and "No pages" links to the primary action.
- Code tab: route file tree and a typed `navigation.ts` (routes, roles, data, menu), deterministic (`frontend/codegen.ts`).
- Frontend agent (prompt with read-only requirements and API context) and an offline mock (generate pages, "add a dashboard page for admins", "add a checkout page that loads the cart", menu, links, framework).
- Frontend view (`modules/frontend-view.tsx`), following the UX rules: one primary action "Generate pages" (a dialog previewing the pages to add), a collapsed Settings row, collapsed page rows (route, roles, layout, menu, data needs, component tree), main menu ordering, links and layouts. A Pages | Sitemap switch: the sitemap (`modules/frontend-sitemap.tsx`) draws one card per page with arrows for links. Drag between pages to link them; select a link and press Delete to remove it.

**Checks:** lint, typecheck, 38 files / 484 unit tests (new: `tests/unit/modules/frontend.test.ts`, 18 tests) and build all passed.

## Phase 5: Design studio

**Built**
- 8 presets (`design/presets.ts`): Clean SaaS, Calm Health, Playful, Developer Dark, Editorial, Fintech, Warm Market and Nature. Each is a full design whose light and dark colours pass every contrast check (a unit test enforces it).
- 6 typed ops (`design/ops.ts`): applyPreset, setColor (one mode, or "both", which derives a readable dark value; neutrals need a mode), setTypography, setShape, fixContrast and resetDesign.
- Contrast engine (`design/color.ts`, `design/contrast.ts`): WCAG luminance and ratios, 8 checked pairs per mode (text on background and cards, secondary text, links, button label, error text, success and warning badges), and a deterministic fix that nudges a colour just enough.
- Validator: each failing pair per mode, with a one-click "Use #xxxxxx" fix, plus small body text.
- Theme codegen (`design/codegen.ts`): Tailwind v4 theme, CSS variables, shadcn/ui variables and design-token JSON, plus Google Fonts and a modular type scale. All four are in the Code tab.
- Live preview (`design/preview.ts`): a static sample screen of the user's app (their app name, pitch and menu, escaped) in an iframe with an empty sandbox (no scripts, no same-origin access). It shows the draft under review as well.
- Design agent (prompt with presets and fonts) and an offline mock (feel → preset, "make the primary colour green", fonts, corners, density, fix contrast).
- Design view (`modules/design-view.tsx`): one primary action "Export theme" (opens the Code tab). The controls column (presets, colours per mode, contrast table with "Fix", typography, shape) and the preview column each scroll on their own. Colour pickers and the radius slider save once when released, so dragging doesn't fill the history.

**Checks:** lint, typecheck, 39 files / 507 unit tests (new: `tests/unit/modules/design.test.ts`, 22 tests; `projects.test.ts` now drafts with the design agent end to end) and build all passed.

## Hotfix: sign-in with an existing account (after Phase 5)

Root cause: nothing in the auth code changed. Local `npm run dev` had no `.env.local`, so `MONGODB_URI` was unset and
the app used the development JSON store `.data/draftdb.json`, which only holds two test accounts. Accounts created on the
live site live in its MongoDB, so they were "not found" locally. Password hashing (scrypt) is unchanged since accounts
were added, and existing hashes verify.

- Show/hide eye button on every password field (sign-in, sign-up, reset), shared `PasswordInput`.
- Session cookie renamed `dd_session` → `archly_session`; the old name is still read, and sign-out clears both.
- Forgot password: `/forgot-password` → `POST /api/auth/forgot` (same answer whether or not the email exists, rate
  limited) → one-hour, single-use link (only a SHA-256 of the token is stored, `tokens` collection) →
  `/reset-password` → `POST /api/auth/reset` (signs in). Email goes through Resend when `RESEND_API_KEY` and
  `EMAIL_FROM` are set; otherwise email is off and, in development only, the link is printed and shown on screen.
  Links use `APP_BASE_URL` (never the request Host in production).
- `npm run reset-password -- email "new password"`: local recovery against MongoDB (`MONGODB_URI`) or the JSON file.
- Existing users: personal workspaces are still created on first access. Rule for Phase 7: new account fields
  (email verification, plan, status) must be optional, and a user without them counts as verified, on the free plan and
  active, so older accounts are never blocked.
- Tests: `tests/unit/server/auth.test.ts` (legacy user with a fixed pre-rename hash signs in, legacy cookie, sign-out,
  reset flow, single use, expiry).

## Hotfix 2: database check and password tools (after the design pass)
- Root cause (local): there is no `.env.local`, so `MONGODB_URI` is unset and the local app reads `.data/draftdb.json`, which has no account for the live user (`npm run check-login -- <email>` prints "JSON file … (MONGODB_URI is not set)"). The account lives in the Atlas `draftdb` database.
- Risk fixed: the app never named the MongoDB database, so a `MONGODB_URI` without a path would use mongoose's default `test` database. `src/server/db/mongo-target.ts` now picks `MONGODB_DB`, then the URI path, then `draftdb`; the app and the scripts share it. No new database is created or switched to.
- The server logs one line at start-up with the store in use (`[archly] Database: MongoDB database "draftdb" on <host> (from …)`, never the password).
- `npm run check-login -- <email>`: database in use, the stored account (hash summarised, not printed), workspaces, missing verification / status / plan fields (treated as verified / active / free) and a hidden password check with the app's `verifyPassword`.
- `npm run reset-password -- <email>`: asks twice (hidden), hashes with `hashPassword`, writes to the same database and verifies the read-back. The password is no longer accepted as an argument (it would land in the shell history).
- Login flow traced: email trimmed and lowercased (as at registration since the first version), `users.findOne({ email })`, `verifyPassword`, `archly_session` cookie (old `dd_session` accepted). No new check can block an existing account; workspaces are created on first visit.
- Tests: legacy user reaches `/api/projects` after sign-in and the record is untouched; database-name selection and credential-free descriptions.

## Premium design pass, shell (after the hotfix)
- Global: dot grid on every page (`body`, fixed, 20px, fainter in dark), `surface` / `surface-float` utilities (hairline border, soft shadow, translucent + blur), method colour tokens (GET green, POST blue, PATCH amber, DELETE red), tabular numbers, 150–200ms motion with a reduced-motion override.
- Shared pieces: `Drawer` (right sheet), `Menu` ("…" dropdown), `Popover` in `components/ui/overlays.tsx`; `DocPage`, `ModuleEmpty`, `ExpandRow` (row → detail drawer, hover duplicate / delete) in `modules/doc-parts.tsx`.
- Editor: one 48px top bar (logo, `Workspace / Project` breadcrumb with inline rename, segmented pill stepper with status dots and issue counts, save status, Health pill, Share, Export, account menu, theme). The Database dialect moved into a canvas toolbar settings popover; the import/export menu became the canvas "…" menu. The right inspector starts collapsed.
- AI: the left chat panel and the ✨ buttons are gone. A floating bottom-centre "Ask Archly…" pill (Ctrl/⌘ K) opens a right drawer with a context chip, live progress steps (Reading spec → Drafting → Validating → Ready), 3-line reply summaries and suggestion chips only when empty. The review bar sits above the pill: "N changes · Review each · Reject · Accept all".

## Phase 6: consistency engine, health score, Export
- `src/core/spec/consistency.ts`: database lint as issues plus cross-module rules (feature with no table / endpoint / page, role with no access), `checkSpec`, `specHealth` (per module 40% completion + 60% quality, penalties error 12 / warning 4 / info 1), grades.
- Health: pill in the top bar, Health tab in the inspector (score ring, module bars, this-module / all scope, fixes, AI fix, "Open module").
- Export step (`components/editor/export/export-view.tsx`): spec document (Markdown, PDF via print), starter project .zip (Next.js app router pages, API route handlers over an in-memory store, theme CSS, Prisma, SQL, OpenAPI, blueprint, README), OpenAPI JSON / YAML, SQL / Prisma, theme CSS / Tailwind / tokens, GitHub issues as JSON / CSV or created on a repo (`POST /api/projects/[id]/github/issues`, rate limited, max 50).
- The starter was checked by generating it from the SaaS and Booking templates and running `next build` on each: both build and type-check.
- Tests: `tests/unit/spec/consistency.test.ts`, `tests/unit/export/export.test.ts`. 42 files, 530 tests pass.

## Login fix 3 (during Phase 7)
- Root cause: the dev server opened the JSON file store before `MONGODB_URI` was added to `.env.local`, and the store was cached for the whole process, so sign-in looked for the account in the wrong place (401). `getDb` now reopens the store when `MONGODB_URI`, `MONGODB_DB` or `ARCHLY_STORE` change (Next reloads `.env.local` without a restart).

## Phase 7: plans, limits, customer journey, members, Admin part 1
- Plans live in the database (`plans`, seeded from `DEFAULT_PLANS`: Free ₹0 / Pro ₹799 / Team ₹2,499) and are edited in Admin → Plans. A workspace without a plan is Free.
- Limits (`src/server/billing/service.ts`, HTTP 402 with `details.code = "plan_limit"`): projects per workspace (create and duplicate), AI requests per user per month (project AI drafts, counted with compare-and-swap in `usage`), members per workspace (members plus open invites), GitHub PRs and issues, starter export (Export view). Existing projects over a limit are kept; only new ones are refused. The UI shows plan limits as a toast with an Upgrade button, an "See plans and upgrade" link in the AI chat, and an "Upgrade to download" state on the starter card.
- Journey: sign-up (with `?plan=` from the pricing table) → `/onboarding` (verification notice with resend, three optional questions, plan choice; a paid choice becomes an upgrade request) → projects. `/verify-email?token=` confirms the address (7-day single-use link); in development with email off the link is shown on screen. Sign-in never depends on verification.
- Upgrades: Settings → Plan requests a paid plan (one pending per workspace), cancels it, or moves to Free at once. Razorpay is the only stub (`src/server/billing/payments.ts`: interface plus `createCheckout` → manual): until it is wired, admins approve requests in Admin → Upgrade requests after the payment is confirmed.
- Settings (`/settings?tab=profile|security|plan|members`): name, email status and resend, password change (current password required, rate limited), plan and usage meters, plan history, members (role change, remove, leave, transfer ownership of team workspaces) and invitations (email, 7-day link, withdraw; dev link with email off). `/invite/<token>` accepts for the invited address only.
- Admin (`/admin`, 404 for non-admins): sidebar; Overview (KPI cards, 14-day sign-ups, workspaces by plan, newest users); Users, Upgrade requests and Audit log as data tables (sticky header, search, filters, pagination, row actions) with drawers; Plans editor. Every change is written to the audit log.
- `npm run make-admin -- <email> [--remove]` (same database as the app). `.env.example` documents `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`.
- Tests: `tests/unit/server/saas.test.ts` (limits, AI month counter, upgrade request / decide / cancel / downgrade, invites and quota, transfer, register → verify → onboarding, password change, billing API, admin 404 and user updates). 45 files, 559 tests pass.

## Phase 8: Admin part 2 (operations console)
- Console: `/admin` now has a grouped sidebar (Customers: Overview, Users, Upgrade requests, Support; Product: AI, Content, Plans; Safety: Moderation, Audit log, System). Same data-table kit, drawers and toasts as part 1.
- Site settings (one `settings` record, `src/server/admin/settings.ts`, cached 5 s per process, defaults on any read error). Feature switches, enforced on the server with `details.code = "feature_off"`: sign-ups (register 403, and the register page says sign-ups are paused), AI in projects (503), AI in the scratch editor (503), GitHub export (403), invitations (403).
- AI (Admin → AI): every completion, retries included, goes to `ailogs` (kind ask / draft / module / demo, provider, model, tokens, latency, error) through a provider wrapper that never breaks a request. KPIs for 24 h and the month, and per-kind counts. The prompt manager adds an admin's extra instructions per module (up to 4,000 characters) to the system prompt of the database and module agents.
- Content: banner (text, optional link that starts with `/` or `https://`, info or warning, on/off) on the landing and every auth-shell page; landing headline and subheadline overrides; hide templates (landing, /templates, New project dialog) and design presets (Design studio; a design already using a hidden preset keeps it). Public pages read the settings with `revalidate = 60`; `GET /api/site` serves the public part.
- Support: Settings → Help lets a customer open a request (subject, category, message; up to 5 open), follow the conversation, reply (reopens it) and close it. Admin → Support lists tickets by status, replies (status answered, email to the customer with a link back) and changes status. `SUPPORT_EMAIL` (optional) gets a copy of new requests.
- Moderation: live public share links with project and owner, revoke in one click. Users can be suspended and reactivated (not yourself): a suspended account can't sign in and its sessions stop working at the next request.
- System: store in use (the connection string is never shown), AI provider and daily cap, email, Razorpay, runtime (Node, environment, region, commit, uptime, base URL) and record counts per collection.
- Every admin change is audited (`settings.updated`, `support.*`, `moderation.share_revoked`, `admin.user_updated`).
- Tests: `tests/unit/server/admin-ops.test.ts` (settings merge and validation, banner, feature switches incl. register and scratch AI, prompt manager, AI log rows, suspension, ticket flow, privacy and limit, support and admin routes, share moderation, system without secrets). 46 files, 573 tests pass.
- Note for Windows: run Vitest from PowerShell or cmd. In Git Bash it loads two copies of vitest ("failed to find the runner").

## Phase 9: evals, performance, accessibility, README
- Module-agent eval: `evals/modules.json` (67 cases: requirements 17, backend 16, frontend 16, design 18; each module has a question and an out-of-scope request that must return no ops), scorer `evals/modules.ts` (checks the resulting spec; loose name matching, colour hue families, contrast), runner `evals/modules.eval.ts` (`npm run eval:modules`, also part of `npm run eval`; results in `evals/results/modules.<provider>.md`). Offline mock: 76.1% overall (requirements 82.4%, backend 62.5%, frontend 68.8%, design 88.9%). Real models not run here: they need an API key (`EVAL_PROVIDERS=anthropic` or `gemini`).
- The eval found two bugs in the offline design agent, now fixed: a hex colour (`#e11d48`) was ignored, and "make it feel calm…" was read as a colour named "feel", which blocked the preset match.
- `tests/unit/evals/modules.test.ts`: at least 15 cases per module, unique ids, every starting spec builds, a question and an out-of-scope case per module, scorer rules, the two mock fixes.
- Performance: the auto-layout engine (elkjs, 1.48 MB) loads the first time a layout runs instead of with the editor, with a column-layout fallback if it can't load; the Code tab (Monaco and every generator) loads when it is first opened. Neither is in the editor's (`/p/[id]`, `/try`) initial chunks any more. Landing and templates pages are cached and revalidate every 60 s.
- Accessibility: "Skip to content" link as the first tab stop on every page, `id="main"` on each page's main region; audit of icon-only buttons, form controls and images found no unlabelled ones (lang, reduced motion and focus styles were already in place).
- README: the five modules, the SaaS and admin features, a new architecture diagram and path table, new environment variables (`MONGODB_DB`, email, Razorpay, `SUPPORT_EMAIL`) and scripts, testing notes and the module eval. `.env.example` documents `SUPPORT_EMAIL`.
- Tests: 47 files, 582 tests pass.

## Final browser check (local JSON store, mock AI, email off; branch `cleanup`)
- Checked: landing (1366, 1540 light/dark, 375 mobile), `/try` (375), sign-up → onboarding → plan → projects, email verification, dashboard new project from an idea, the full blueprint chain (requirements draft → accept → database from requirements → 25 CRUD endpoints → 16 pages → design preset → health 20 → 78 → Export page), undo/redo, every editor module, all 10 admin sections, every settings tab. No console errors after the fixes below.
- Fixed:
  - Onboarding showed the dev verification link only after "Send the link again"; the link from sign-up is now shown straight away (email off, development only).
  - "Saving…" stuck after undo then redo back to the saved state.
  - Hydration error on Settings (dates formatted in the server's locale, then the browser's), plus the script-tag warning it caused; dates and numbers now use a fixed locale in settings, dashboard and admin.
  - `/favicon.ico` 404 on every page (now served from the app icon).
  - "Draft the database" pasted the whole requirements list (with internal story ids) into the chat; it now sends a short request and the server passes the requirements (readable, no ids) to the AI. The offline mock builds users plus one table per MVP feature from them.
  - Canvas empty state drawn over previewed draft tables.
  - Review bars (module and canvas) hidden under the open AI drawer; they now centre in the free space.
  - 1 px horizontal overflow (and a second scrollbar) in the editor from the hidden AI drawer; the editor main area now clips it.
  - Editor top bar overlapped at phone width; labels collapse to icons below `lg`, breadcrumb workspace hides below `md`; minimap hidden below `md`.
  - Duplicate Export button in the top bar (Export is the stepper's last step).
- Tests: 47 files, 585 tests pass.

## Git rule (from Phase 4 on)
- Work directly on `main` (the `archly` branch was merged into it). Commit after each phase and push to `main` only after lint, typecheck, unit tests and build pass locally, because every push deploys to Vercel.
- The e2e job in `.github/workflows/ci.yml` is disabled (`if: false`, "re-enable after manual testing"). The lint/typecheck/test/build job still runs.

## Testing rule (from Phase 1 on)
At the user's request, Playwright e2e tests are no longer run or edited during the build. After each phase: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. Broken or missing e2e coverage is listed below.

## E2E to do later
- Re-run the existing suite (`tests/e2e/editor.spec.ts`, `tests/e2e/projects.spec.ts`): its last run hit the store crash fixed above and has not been rerun since.
- Add: Requirements module journey (open the Requirements tab, send an idea, preview, apply, edit a feature, undo) and table tag chips in the inspector.
- Update: `projects.spec.ts` / `editor.spec.ts` if they count side-panel tabs or toolbar buttons (canvas tools are now hidden outside the Database module).
- Update: both specs expect the AI chat to be open on load and some use the top bar "Toggle AI chat" button. The chat is now collapsed by default: open it with the ✨ "Ask AI" button (or Ctrl/⌘ K) first. Module pages now use collapsed rows, "+ Add …" buttons and a "Generate endpoints" dialog.
- Add: Design journey (apply a preset, change a colour with the picker, fix contrast, preview light / dark, Code tab theme files).
- Add: Frontend journey (Generate pages dialog, page row edit, menu reorder, sitemap link by drag and delete).
- Re-enable the e2e job in `.github/workflows/ci.yml` (remove `if: false`).
- Add: collapsible chat journey (Ctrl/⌘ K, Esc, focus return, remembered state, overlay drawer below 1280px, badge + draft bar with the chat closed, Ask AI bar).
- Update for the premium shell: the chat toggle is now the bottom "Ask Archly" pill (id `ai-command-bar`), ChatDock / Ask AI bar were removed, the module stepper is a pill group, the side panel starts collapsed and "Issues" became the "Health" tab; the dialect select and the import/export menu moved into the canvas toolbar.
- Add: Export journey (download each file, starter zip contents) and the Health pill / panel.
- Add: Admin part 2 journeys: switch off sign-ups (register page message), banner on the landing, hide a template, support request → admin reply → customer reply, suspend a user (signed out), revoke a share link.
- Add: SaaS journeys: sign-up → onboarding → verify link; Free limits (4th project, starter export, GitHub) with the Upgrade toast; Settings tabs; invite → accept with the right and the wrong account; admin approves an upgrade. Register now lands on `/onboarding`, so specs that expect `/projects` right after sign-up need updating.
