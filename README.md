# DraftDB

**AI drafts your schema. You approve it.**

DraftDB is an AI-powered database schema designer. Describe a change in plain
English, review the AI's draft on an ERD canvas, and ship it as a real migration.

> Under active development. A full README (architecture, setup, environment
> variables, eval results) lands as the remaining phases are completed.

## Status

- [x] Phase 1: schema model, `applyOps` engine, validation, tests
- [x] Phase 2: ERD canvas + manual editing
- [x] Phase 3: AI ops + validation + retry
- [x] Phase 4: draft review mode + versions
- [x] Phase 5: code view, import/export, migration diff
- [x] Phase 6: auth + projects
- [x] Phase 7: templates
- [x] Phase 8: landing page
- [ ] Phase 9: linter, ask-the-schema, seed data, sharing, GitHub

## Development

```bash
npm install
npm run dev        # http://localhost:3000/try
npm test           # unit tests
npm run check      # lint + typecheck + tests
```

## AI drafting

The chat panel sends your request and the current schema to `POST /api/ai/draft`. The model may only return `{ reply, ops }`; ops are validated with the same engine as manual edits, and on failure the exact errors are sent back to the model (up to 2 retries). Nothing is applied until you click **Apply**, and every applied draft is one undoable step.

| Variable | Purpose |
| --- | --- |
| `AI_PROVIDER` | `anthropic` or `gemini` (defaults to whichever key is set) |
| `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` | Provider key, read on the server only |
| `AI_MODEL` | Optional model override |
| `MOCK_AI` | `1` forces the offline rule-based drafter |

**Scoped edits:** with a table selected, the chat is limited to that table (shown as an "Only `orders`" chip; click × to edit the whole schema). The model is told the scope, and the server rejects drafts that change other existing tables (`src/core/ops/scope.ts`), feeding the violations back like any other validation error. New tables linked to the selected one are allowed.

**Token usage:** every AI request logs one line, summed over retries: `[ai] usage {"kind","provider","model","ok","attempts","inputTokens","outputTokens","cachedTokens"}`. The anonymous draft endpoint also returns `usage` in its response.

With no key in development, the offline drafter is used automatically, so the app works out of the box. AI requests are rate-limited per client (10/minute, 200/day).

## Draft review and versions

A new AI draft opens in review mode: the canvas previews the result with additions in green, removals in red (struck through) and modifications in amber. Untick individual changes to apply only part of a draft; the preview re-validates the remaining ops and is recomputed against your latest edits. Applying a draft is one undoable step and saves a version. The **History** tab lists versions with a change summary; restoring a version is undoable and recorded as a new version.

## Code, import/export and migrations

- **Code tab:** live, read-only Monaco view of the schema as SQL DDL (PostgreSQL or MySQL), a Prisma schema or Mongoose models, with copy and download. Generators live in `src/core/codegen/` and are pure functions of the schema.
- **Migration view:** SQL that moves any saved version to the current schema. Entities are matched by stable id, so renames become `RENAME` statements rather than drop + add. Statements are ordered to run top to bottom (drop FKs/indexes → drop tables → enums → renames → column changes → create tables/indexes → add FKs). Destructive or risky steps are listed as warnings. PostgreSQL output is wrapped in a transaction. Each History entry has a **Migration** shortcut.
- **Export menu:** download `.sql`, `.prisma`, Mongoose `.ts`, DraftDB `.json`, or the diagram as PNG/SVG. The diagram is rendered from the schema and saved positions by a pure function (`src/lib/erd-svg.ts`), in the current theme.
- **Import:** paste or drop SQL DDL, a Prisma schema or a DraftDB JSON export (Export → Import…). SQL and Prisma go through `POST /api/import`, which is rate-limited and capped at 512 KB. Input is tokenised and parsed, **never executed**. Statements other than schema definitions (INSERT, SET, GRANT, …) are ignored with a note. The parsed result becomes ops that pass through the normal validator: an op that fails is skipped with a warning instead of failing the import. Importing replaces the schema as one undoable step and saves a version.

## Templates

Five starter schemas: **SaaS multi-tenant**, **e-commerce**, **CRM**, **blog** and **booking system**. Each is written as ops (`src/core/templates/`) and built through `applyOps`, so templates are validated by the same engine as AI and manual edits, and adapt to the dialect (MySQL gets plain timestamps). Every foreign key is indexed, every table has a primary key, and delete rules are deliberate (`restrict` where history matters, `setNull` for optional owners). Tests check every template in both dialects and round-trip each through SQL export → import.

- **/templates:** public gallery. *Open in editor* goes to `/try?template=…`. That applies the template directly on an empty canvas, or asks before replacing your work. *Create a project* opens the new-project form with the template preselected.
- **In the editor:** the empty canvas offers *Browse templates*, and Export → *Start from a template…* is always available. Applying a template is one undoable step and saves a version.
- **New project:** pick a template in the form. The server builds it (`POST /api/projects` with `{ template }`), so the client never has to be trusted with the schema.

## Ask the schema

Switch the chat to **Ask SQL** and ask a question in plain English ("how many orders does each user have?"). `POST /api/ai/ask` returns one SQL query written against the current schema with a short explanation. The answer is checked before you see it (`src/core/query/check.ts`): a single read-only `SELECT`/`WITH` statement, and every table and qualified column must exist (with "did you mean" hints fed back to the model on retry). Queries are never executed. Rate-limited like drafting.

## Seed data

**Export → Seed data…** generates realistic fake rows for every table (`src/core/seed/`, pure and deterministic: the same schema and seed give the same rows; **Shuffle** picks another seed). Values follow column names and types (emails, names, prices, slugs, enums, timestamps with `updated_at` after `created_at`…), foreign keys point at generated parent rows, unique and composite keys are respected, nullable columns are sometimes `NULL`, and string lengths are honoured. Tables are ordered parents first so the multi-row `INSERT`s run top to bottom; download as `.sql` or `.json`. Tests check every template in both dialects for FK, uniqueness, enum and NOT NULL integrity.

## Sharing and comments

In a project, **Share** creates links: *can view* (diagram, SQL and comments, read-only) or *can comment*. Links are unguessable 192-bit tokens at `/s/<token>`; they show the latest saved schema, never allow edits, are excluded from search engines, and can be revoked at any time (a revoked or unknown token is a plain 404). Reviewers click a table on the diagram to read or add comments on it; guests give a display name, signed-in users comment as themselves and can delete their own comments. The owner sees every comment in the editor's **Comments** tab (filtered to the selected table) and can reply or delete. Every owner route checks ownership; link routes check the token and role; commenting is rate-limited per client.

| Route | Who |
| --- | --- |
| `GET/POST /api/projects/:id/shares`, `DELETE …/shares/:shareId` | owner |
| `GET/POST /api/projects/:id/comments`, `DELETE …/comments/:commentId` | owner |
| `GET /api/share/:token`, `POST /api/share/:token/comments` | anyone with the link (comment role to post) |
| `DELETE /api/share/:token/comments/:commentId` | signed-in comment author |

## GitHub pull requests

In a project, **Export → Open GitHub PR…** opens a pull request containing a timestamped migration (`migrations/<UTC stamp>_<project>.sql`, from any saved version or from an empty database to the current schema) and the regenerated `prisma/schema.prisma`. The dialog previews the statement count and risky steps first. The server (`POST /api/projects/:id/github`, owner only, rate-limited) branches from the base branch (the default branch unless given), commits each file (updating it if it exists) and opens the PR with a summary and the migration warnings. Authentication is a fine-grained personal access token with *Contents* and *Pull requests* write access to that repository: it is sent once, used only for that request, and never stored, logged or returned. The client talks to a fixed host (`api.github.com`), and the repository, branch and file paths are validated (no `..`).

## Live database import

**Export → Import… → Live PostgreSQL** reads an existing database's schema (signed-in users; `POST /api/import/postgres`, rate-limited per user and IP). The server (`src/server/introspect/postgres.ts`):

- builds the client config field by field from the `postgres://` URL (host, port, user, password, database, `sslmode`), so `options=` and socket hosts are never passed through;
- resolves the host once and refuses private, loopback, link-local, CGNAT and metadata addresses (SSRF protection), then connects to that checked IP with TLS (SNI and certificate checks use the original host name with `sslmode=verify-full`);
- runs inside `BEGIN TRANSACTION READ ONLY` with an 8 s connect and 10 s statement timeout, and only queries `pg_catalog` with bound parameters: never table data;
- renders the catalog (enums, tables, columns, identity/serial defaults, keys, foreign keys, indexes, column comments) as DDL and passes it through the same SQL importer and validator as pasted SQL.

The connection string is used for that one request; it is never stored, logged or included in errors. Private hosts are allowed in development, or in production with `LIVE_IMPORT_ALLOW_PRIVATE=1`.

## Schema linter

The **Lint** tab reviews the schema as you edit (`src/core/lint/`, pure and tested). Warnings: tables without a primary key, foreign keys with no index that leads with them, and names that break the schema's majority style (snake_case vs camelCase). Suggestions: redundant indexes, tables without `created_at`, nullable `slug`/`status`/`title` columns, mixed singular/plural table names, repeating groups (`phone1`, `phone2`) and lists stored as text (`tag_ids`). Safe fixes (indexes, timestamps) apply in one undoable step; **Fix with AI** sends a precise request to the chat so the change arrives as a draft you review.

## Accounts and projects

- **Accounts:** email + password (`/register`, `/login`). Passwords are hashed with scrypt; sessions are a signed, HttpOnly, SameSite=Lax cookie (Secure in production). Sign-in is rate-limited per IP and per email, and unknown emails take as long as wrong passwords.
- **Projects** (`/projects`): create, rename, duplicate and delete. Each project (`/p/:id`) stores its working schema, canvas positions, version history and AI chat on the server. Edits autosave (the top bar shows *Saving… / Saved*). Every write carries the project's revision, so a second tab that changed the project gets a conflict and asks you to reload rather than silently overwriting.
- **Version-creating actions** (apply a draft, save a checkpoint, restore, import) run on the server, which re-validates the ops; the browser adopts the server's result.
- **/try** stays account-free and keeps its schema in this browser. **Save to projects** copies it into your account.
- **Security:** every project route checks ownership (a project you don't own returns 404), mutating requests must come from the same origin, AI drafting is rate-limited per user, and API keys never reach the browser.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string. Required in production. In development, data goes to `./.data/draftdb.json` when unset |
| `AUTH_SECRET` | 32+ character secret for signing sessions. Required in production (`openssl rand -base64 48`) |
| `DRAFTDB_STORE` | `memory` keeps data in memory only (tests) |
