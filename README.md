# Archly: the AI app architect

[![CI](https://github.com/ketulmehta13/Archly/actions/workflows/ci.yml/badge.svg)](https://github.com/ketulmehta13/Archly/actions/workflows/ci.yml)

Archly turns an app idea into a full blueprint (requirements, database, backend, frontend, design), with every AI change reviewed before it lands. The database designer (formerly DraftDB) is the first module and is live today; the other modules are on the roadmap.

Formerly DraftDB.

The database module is an AI schema designer: describe a change in plain English, review the AI's draft on an ERD canvas, and ship it as a real migration: SQL, Prisma or a GitHub pull request.

**[Try the live demo →](https://draftdb-ai.vercel.app/try?template=saas)** No account needed.

![Archly demo: open the SaaS template, draft a change with AI, review it, apply it, then see the migration safety check flag a dropped column](docs/screenshots/demo.gif)

## The problem

Designing a schema with an LLM usually means pasting DDL into a chat and getting a whole new schema back. That makes it hard to see what changed, easy to lose an index or a foreign key, and impossible to trust as a migration. Visual ERD tools have the opposite problem: every change is manual.

Archly keeps the schema as structured data and has the AI propose **small, typed edits (ops)** against it. Each op is validated by the same engine as a manual edit, previewed as a diff on the canvas, and applied only when you approve it. The result is always a valid schema with a version history, a precise migration and nothing silently rewritten.

## Features

- **AI drafting with review.** Plain-English requests become validated ops. Invalid drafts are sent back to the model with the exact errors, and a draft is shown as a green/red/amber diff before anything changes. You can apply part of a draft, and every apply is one undoable step.
- **Scoped edits.** Select a table and the AI may only change that table; this is enforced on the server.
- **ERD canvas.** React Flow canvas with drag-to-relate, inline renames, auto-layout and undo/redo.
- **Code and migrations.** Live SQL (PostgreSQL / MySQL), Prisma and Mongoose output, plus rename-aware migration diffs between any two versions.
- **Migration safety check.** Every migration is reviewed before you download it or open a PR: data loss, likely renames, long locks and failing constraints are flagged with why they matter and a safer alternative, adjusted for table sizes.
- **Import.** Paste SQL DDL or Prisma, or read a **live PostgreSQL database** over a read-only connection.
- **Ask the schema.** Get a checked, read-only SQL query for a plain-English question.
- **Schema linter.** Missing keys, unindexed foreign keys, naming drift and more, with one-click fixes or *Fix with AI*.
- **Seed data.** Deterministic, realistic rows that respect foreign keys, unique constraints and enums.
- **Share and review.** View-only or comment links; reviewers comment on specific tables.
- **MCP server.** `archly-mcp` gives Claude Code, Cursor and other MCP clients the same validated ops, linter, exports and safety check on an `archly.schema.json` in your repository (repositories that already have a `draftdb.schema.json` keep using it).
- **GitHub PRs.** Open a pull request with a timestamped migration and the regenerated `schema.prisma`.
- **Templates, accounts and projects.** Five starter schemas, server-side projects with versions, autosave and conflict detection, and an account-free `/try` editor.

## Roadmap

- **Requirements:** features, roles and user stories drafted from an app idea, with an MVP / later split.
- **Backend:** stack, auth, a permission matrix, endpoints and jobs, exported as OpenAPI.
- **Frontend:** pages, components, data needs and navigation on a sitemap canvas.
- **Design studio:** theme tokens and presets for your app, with a live preview and theme export.
- **Consistency engine:** deterministic checks that the modules fit together, and a spec health score.
- **Export:** a spec document, OpenAPI, SQL / Prisma, theme files and a starter repository.
- **Admin panel:** users, plans, AI settings, prompts, moderation, content and audit logs.

## Screenshots

| | |
| --- | --- |
| ![Landing page](docs/screenshots/landing.png) | ![The SaaS template on the ERD canvas](docs/screenshots/editor.png) |
| **AI draft in review:** additions in green, nothing applied yet | **Migration safety check:** a dropped column must be confirmed before download |
| ![AI draft in review mode](docs/screenshots/draft-review.png) | ![Migration view with a danger finding](docs/screenshots/safety-check.png) |

### Recreating the demo

The screenshots and GIF are produced by `scripts/capture.ts` (Playwright) against a production build with the offline mock AI, so they need no API key:

```bash
npm run build
ARCHLY_STORE=memory MOCK_AI=1 AUTH_SECRET=capture-only-secret-0123456789abcdef npx next start -p 3100
CAPTURE_URL=http://localhost:3100 npm run capture        # docs/screenshots/*.png + demo.webm
ffmpeg -y -i docs/screenshots/demo.webm -vf "fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" docs/screenshots/demo.gif
```

The GIF is about 4 MB; lower `fps` or `scale` if it grows past 5 MB.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Editor UI<br/>React Flow canvas, chat, code, lint"]
    Store["Zustand stores<br/>workspace · chat · ui"]
    Core1["core (shared)<br/>applyOps · validate · codegen · lint · seed"]
    UI --> Store --> Core1
  end

  subgraph "Next.js server (App Router route handlers)"
    API["/api/* routes<br/>auth · same-origin · rate limits · zod"]
    AI["server/ai<br/>prompt → provider → validate → retry"]
    Proj["server/projects<br/>ownership · revisions · versions · shares"]
    Core2["core (shared)<br/>the same pure engine"]
    Intro["server/introspect<br/>read-only Postgres catalog"]
    GH["server/github<br/>branch · commit · PR"]
    API --> AI & Proj & Intro & GH
    AI --> Core2
    Proj --> Core2
  end

  Store -- "fetch (JSON)" --> API
  AI -- "API key stays here" --> LLM[("Anthropic / Gemini<br/>or offline mock")]
  Proj --> DB[("MongoDB<br/>or JSON file in dev")]
  Intro --> PG[("Your PostgreSQL<br/>read-only")]
  GH --> GitHub[("api.github.com")]
```

The core idea is that **`src/core` is a pure, framework-free engine** that runs unchanged in the browser and on the server. Manual edits, AI drafts, templates, imports and restores are all expressed as the same `Op` list and go through `applyOps`, so there is one validator and one source of truth.

| Path | What lives there |
| --- | --- |
| `src/core/schema` | Schema types, zod schemas, dialect rules, validation |
| `src/core/ops` | Op definitions, `applyOps`, draft checking, scope rules, change descriptions |
| `src/core/codegen` | SQL / Prisma / Mongoose generators and the migration diff |
| `src/core/import` | SQL and Prisma parsers (tokenised, never executed) |
| `src/core/lint`, `query`, `seed`, `templates` | Linter, SQL checker for Ask, seed generator, starter schemas |
| `src/server/ai` | Prompt building, Anthropic / Gemini / mock providers, retry loop, usage logging |
| `src/server/{auth,db,projects}` | Sessions, storage adapters (MongoDB / file / memory), project service |
| `src/server/github.ts`, `src/server/introspect` | GitHub PR client, live Postgres introspection |
| `src/app` | Pages and API route handlers |
| `src/components`, `src/stores`, `src/lib` | UI, client state, client helpers |
| `evals`, `tests/unit`, `tests/e2e` | AI eval set, Vitest unit tests, Playwright end-to-end tests |

## How AI editing works

```mermaid
sequenceDiagram
  participant U as You
  participant C as Chat (browser)
  participant S as /api/ai/draft
  participant M as Model
  participant E as core: checkDraft / applyOps

  U->>C: "Users have many addresses"
  C->>S: request + current schema (+ selected table)
  S->>M: system prompt + schema summary + JSON schema for ops
  M-->>S: { reply, ops[] }
  S->>E: validate ops against the schema (and scope)
  alt invalid
    E-->>S: precise errors with "did you mean" hints
    S->>M: errors as a retry turn (up to 2 retries)
  end
  S-->>C: valid ops + warnings + token usage
  C->>U: diff on the canvas (review mode)
  U->>C: Apply (all or some)
  C->>E: applyOps → new version, one undo step
```

1. **Ops, not schemas.** The model returns `{ reply, ops }` matching a strict JSON schema (`addTable`, `addColumn`, `addRelation`, `renameColumn`, `changeEnum`…). Ops refer to tables and columns by name, and the engine assigns stable ids, so renames stay renames in migrations.
2. **Validated like manual edits.** `checkDraft` parses the ops with zod and dry-runs them through `applyOps`: types, names, foreign-key targets, enum usage, duplicate indexes and more. With a table selected, `scopeViolations` also rejects edits to other existing tables.
3. **Self-correcting retries.** Failures go back to the model as a short list of exact problems. The draft is either valid or reported as failed, never half-applied.
4. **Human approval.** The draft is previewed as a diff; you can untick individual ops and the preview re-validates the rest. Applying saves a version; on server projects the server re-validates before saving.
5. **Accountable.** Every request logs provider, model, attempts and input/output/cached tokens. Providers are called only from the server, and keys never reach the browser.

## Getting started

Requires **Node.js 22+**.

```bash
git clone https://github.com/ketulmehta13/Archly.git
cd Archly
npm install
cp .env.example .env.local   # optional in development
npm run dev                  # http://localhost:3000
```

With no configuration, development uses a JSON file store in `./.data` and the offline mock AI, so `/try`, accounts and projects work immediately. Add `ANTHROPIC_API_KEY` (or `GEMINI_API_KEY`) to `.env.local` for real AI drafting.

For production, set `MONGODB_URI`, `AUTH_SECRET` and an AI key, then `npm run build && npm start` (or deploy to Vercel).

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | production | MongoDB connection string. When unset in development, data goes to `./.data/draftdb.json` (file name kept from before the rename). The database name comes from the URI and was not renamed, and neither were the collections, so existing projects keep loading |
| `AUTH_SECRET` | production | 32+ character secret that signs session cookies (`openssl rand -base64 48`) |
| `AI_PROVIDER` | no | `anthropic` or `gemini`; defaults to whichever key is set |
| `ANTHROPIC_API_KEY` | for AI | Anthropic key (server only) |
| `GEMINI_API_KEY` | for AI | Google Gemini key (server only) |
| `AI_MODEL` | no | Model override (defaults: `claude-opus-5-5` / `gemini-3.5-flash-lite`) |
| `AI_DAILY_CAP` | no | Real-model AI requests per UTC day across all users (default `500`; `0` = offline drafter only). Past it, or past a client’s own 200/day, answers come from the offline drafter with a notice in the chat |
| `MOCK_AI` | no | `1` forces the offline rule-based drafter. Used automatically in development without a key |
| `APP_BASE_URL` | no | Public URL, accepted as a same-origin host behind proxies |
| `LIVE_IMPORT_ALLOW_PRIVATE` | no | `1` lets live database import reach private / loopback hosts in production (always allowed in development) |
| `ARCHLY_STORE` | no | `memory` keeps data in memory only (tests, e2e). The older name `DRAFTDB_STORE` still works |

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm test` | Unit tests (Vitest) |
| `npm run check` | Lint + typecheck + unit tests |
| `npm run e2e` | Production build, then Playwright end-to-end tests (`npm run e2e:only` skips the build) |
| `npm run eval` | AI drafting eval (see below) |
| `npm run mcp:build` | Bundle the MCP server into `packages/mcp/dist/cli.js` |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |

## Testing

- **Unit tests** (`tests/unit`, 380+): the op engine, validation, codegen and migrations, the migration safety check, the MCP server (through an in-memory MCP client), importers (including SQL → import → SQL round trips for every template), linter, seed integrity, the Ask SQL checker, the AI retry loop with fake providers, and every API route against an in-memory database (auth, ownership, rate limits, sharing, GitHub and Postgres introspection with fakes).
- **End-to-end tests** (`tests/e2e`, Playwright): landing → editor, AI draft → apply → undo, lint and Ask, and register → project from a template → AI edit persisted across reload → share link opened by a signed-out visitor. They run against a production build with the in-memory store and the mock AI, both locally and in CI.
- **CI** (`.github/workflows/ci.yml`): lint, typecheck, unit tests and build, then the Playwright job.

## AI eval

`evals/cases.json` holds **35 natural-language requests**, each tagged with a category, across the starter schema, an empty schema and all five templates: adding columns and tables, 1-N and N-N relations, renames, drops, indexes, enums, schema-wide changes and scoped (single-table) edits. Each case lists the expected outcome: tables, columns (with types), relations, junctions, indexes, enum values, tables that must stay **unchanged**, and op kinds. Outcomes are checked on the resulting schema, so any correct sequence of ops scores.

`npm run eval` runs every case through the real pipeline (prompt → provider → validation → retries → `applyOps`) and reports:

- **Op validity**: drafts that came back as a non-empty, valid op list (after retries and on the first attempt)
- **Accuracy**: cases where every expectation holds; **expectation accuracy** is the share of individual checks that pass
- average attempts, latency and token usage

- estimated cost, from token counts and the list prices in `evals/pricing.json`

It writes `evals/results/<provider>.md` and `.json`, and rebuilds [`evals/results/summary.md`](evals/results/summary.md): one comparison table across providers plus accuracy per category. `evals/heldout.json` holds **10 held-out cases** that are never used while tuning the prompt; they are reported separately.

| Variable | Effect |
| --- | --- |
| `EVAL_PROVIDERS=mock,anthropic,gemini` | Run each provider in turn (default: the provider the app would use) |
| `EVAL_MODEL_ANTHROPIC`, `EVAL_MODEL_GEMINI` | Model id per provider (default: the app defaults) |
| `EVAL_SET=heldout` | Run the held-out set instead of the tuning set |
| `EVAL_FILTER=blog` | Only cases whose id contains `blog` (kept out of `summary.md`) |
| `EVAL_CONCURRENCY=2` | Parallel requests per provider (default mock 8, Claude 3, Gemini 2) |
| `EVAL_MIN_ACCURACY=80` | Fail below this accuracy (CI gate) |

Rate-limit and overload errors (429, 5xx) are retried with backoff; a rejected key stops that provider early.

Results on 2026-12-10 (full tables in [`evals/results/summary.md`](evals/results/summary.md)):

| Run | Cases | Valid ops (first attempt) | Valid ops (after retries) | Accuracy | Expectation accuracy | Avg attempts | Avg latency | Est. cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Offline mock (rule-based floor) | 35 | 60% | 60% | 42.9% | 66.4% | 1 | <0.1 s | $0 |
| Gemini `gemini-3.5-flash-lite`, before fixes | 35 | 94.3% | 100% | 97.1% | 97.3% | 1.06 | 1.1 s | $0.04 |
| Gemini `gemini-3.5-flash-lite`, after fixes | 35 | **100%** | **100%** | **100%** | **100%** | 1 | 1.0 s | $0.04 |
| Gemini, **held-out set** (after fixes) | 10 | 100% | 100% | 100% | 100% | 1 | 1.2 s | $0.01 |
| Claude `claude-opus-5-5` | not run yet | | | | | | | |

Cost is estimated at paid-tier list prices from `evals/pricing.json` (about 2,200 input and 200 output tokens per request); the runs above used Gemini's free tier. The mock is a regex-based drafter for offline development, so its row is a floor. With 35 cases one case is about 3 points, so single-case differences between runs are within run-to-run noise.

### What we learned

- **Schema-wide requests were applied unevenly.** Asked to "add timestamps to every table", the model added `created_at` only where it was missing and skipped `updated_at`. The prompt now says to check each table for whatever part is missing, and that "timestamps" means `created_at` and `updated_at`.
- **Shape errors, not logic errors, caused the retries.** First attempts were rejected for a flattened column type (`"kind"` on the column instead of inside `"type"`) and an N-N `addRelation` without `from`/`to`. Validation caught both and the retry fixed them, costing latency rather than accuracy. An N-N example in the op reference and retry feedback that repeats the expected JSON shape of the failing op removed them: first-attempt validity went from 94.3% to 100%.
- **Measure before tuning.** The first runs did not record why an attempt was rejected, and one failure was a free-tier rate limit rather than the model. Recording the retry feedback and drafted ops per case, and backing off past the per-minute quota, came before any prompt change.
- **The fixes generalised:** the 10 held-out cases, written before any real-model results and never used while tuning, all passed on the first attempt.

## Migration safety check

A migration that compiles can still lose data or lock a busy table for minutes. Before you download a migration or open a pull request, Archly compares the two schemas by stable id (`src/core/safety/`, pure and framework-free) and lists what could go wrong, each with why it matters and a safer alternative.

| Severity | Examples |
| --- | --- |
| **Danger** (must be confirmed before download or PR) | dropping a table or column; a drop + add that looks like a rename (same type, similar name); adding a `NOT NULL` column without a default on PostgreSQL; `SET NOT NULL` on an existing column; narrowing a type (`text` → `varchar(50)`, `bigint` → `int`); removing an enum value that a column uses; dropping something other tables reference |
| **Warning** | type changes that rewrite the table; converting a column to an enum; adding a unique constraint or a foreign key to existing columns; `CREATE INDEX` without `CONCURRENTLY` on an existing PostgreSQL table; volatile defaults such as `gen_random_uuid()` |
| **Info** | explicit renames (data kept, but app code must change); new enum values |

**Table sizes change the verdict.** After a live PostgreSQL import, Archly reads each table's planner estimate (`pg_class.reltuples`, never the data itself); you can also type an estimate per table in the safety panel. A data-dependent finding on an empty table drops to info, and a locking finding on a table of 1,000,000+ rows becomes a danger.

Findings appear in three places: the Code tab's migration view (with a confirmation checkbox that gates **Download**), as `-- [DANGER] …` comments at the top of the generated SQL, and as a "Safety check" section in the GitHub PR body. The rules describe PostgreSQL 12+ and MySQL 8 (InnoDB) behaviour; they are heuristics over the schema, not a replacement for testing the migration against a copy of production.

## MCP server

`archly-mcp` puts the same engine in a coding agent. Claude Code, Cursor or any MCP client can read and change a schema stored in `archly.schema.json` in your repository. Every change goes through `applyOps` and the validator, comes with the migration safety check, and is saved as a version in `.draftdb/versions/`.

| Tool | What it does |
| --- | --- |
| `init_schema`, `import_schema` | Start empty, or from a `.sql`, `schema.prisma` or Archly `.json` file in the project (parsed, never executed) |
| `get_schema`, `describe_ops` | Read the schema; the op format with every op's JSON shape |
| `propose_ops` | Dry run: validation errors, or the diff, migration SQL and safety findings. Saves nothing |
| `apply_ops` | Validate and save as a new version; invalid ops change nothing |
| `lint_schema` | Design issues, with fix ops |
| `export` | SQL, Prisma, Mongoose, JSON, or a migration between versions (returns text or writes a file) |
| `list_versions`, `undo` | History; step back a version (hand edits are kept as a version first) |

Errors come back as tool results the agent can act on, and nothing outside the project folder is read or written (`..`, outside absolute paths and escaping symlinks are refused).

**Setup.** Build from this repo (`npm install && npm run mcp:build`), then:

```bash
# Claude Code, from your project folder
claude mcp add archly -- node /absolute/path/to/Archly/packages/mcp/dist/cli.js
```

```jsonc
// Cursor: .cursor/mcp.json
{ "mcpServers": { "archly": { "command": "node", "args": ["/absolute/path/to/Archly/packages/mcp/dist/cli.js", "--root", "/absolute/path/to/your/project"] } } }
```

Once the package is on npm, the command becomes `npx -y archly-mcp`. See [packages/mcp/README.md](packages/mcp/README.md) for an example session, and [docs/mcp-hosted.md](docs/mcp-hosted.md) for the design of mode 2: hosted projects through a personal API token.

**Example.** Asked to "drop users.nickname", the agent's `propose_ops` call returns, before anything is saved:

```
Changes: −1 column
**Safety check:** 1 danger
- 🔴 danger `DROP_COLUMN`: Drops column users.nickname and its data.
  - Safer: Expand and contract: stop reading and writing the column in code, deploy, then drop it in a later migration.
```

The server is `src/mcp/` (bundled with esbuild into `packages/mcp/dist/cli.js`); `tests/unit/mcp/` drives it through an in-memory MCP client.

## Security

- **Keys stay on the server.** AI, GitHub and database credentials are used only in route handlers; GitHub tokens and connection strings are used once and never stored, logged or returned.
- **Ownership on every route.** Project routes return 404 for projects you don't own. Share routes check the token and role, and mutating requests must be same-origin.
- **Rate limits** on AI drafting and Ask (per user and IP per minute; a daily quota per client and a global daily cap counted in the database, past which requests fall back to the offline drafter instead of spending more), sign-in, imports, comments, GitHub and live database import.
- **Imported SQL is never executed.** It is tokenised and parsed into ops that pass the normal validator; input is size-capped. Live imports read only `pg_catalog` inside a read-only transaction with timeouts, after SSRF checks on the resolved address.
- **Validated input everywhere** with zod and body-size caps. Generated SQL and SVG escape every identifier.

## Feature reference

### AI drafting

The chat panel sends your request and the current schema to `POST /api/ai/draft`. The model may only return `{ reply, ops }`; ops are validated with the same engine as manual edits, and on failure the exact errors are sent back to the model (up to 2 retries). Nothing is applied until you click **Apply**, and every applied draft is one undoable step.

**Scoped edits:** with a table selected, the chat is limited to that table (shown as an "Only `orders`" chip; click × to edit the whole schema). The model is told the scope, and the server rejects drafts that change other existing tables (`src/core/ops/scope.ts`), feeding the violations back like any other validation error. New tables linked to the selected one are allowed.

**Token usage:** every AI request logs one line, summed over retries: `[ai] usage {"kind","provider","model","ok","attempts","inputTokens","outputTokens","cachedTokens"}`. The anonymous draft endpoint also returns `usage` in its response.

With no key in development, the offline drafter is used automatically, so the app works out of the box. AI requests are rate-limited per client (10/minute, 200/day).

### Draft review and versions

A new AI draft opens in review mode: the canvas previews the result with additions in green, removals in red (struck through) and modifications in amber. Untick individual changes to apply only part of a draft; the preview re-validates the remaining ops and is recomputed against your latest edits. Applying a draft is one undoable step and saves a version. The **History** tab lists versions with a change summary; restoring a version is undoable and recorded as a new version.

### Code, import/export and migrations

- **Code tab:** live, read-only Monaco view of the schema as SQL DDL (PostgreSQL or MySQL), a Prisma schema or Mongoose models, with copy and download. Generators live in `src/core/codegen/` and are pure functions of the schema.
- **Migration view:** SQL that moves any saved version to the current schema. Entities are matched by stable id, so renames become `RENAME` statements rather than drop + add. Statements are ordered to run top to bottom (drop FKs/indexes → drop tables → enums → renames → column changes → create tables/indexes → add FKs). Every migration goes through the [safety check](#migration-safety-check). PostgreSQL output is wrapped in a transaction. Each History entry has a **Migration** shortcut.
- **Export menu:** download `.sql`, `.prisma`, Mongoose `.ts`, Archly `.json`, or the diagram as PNG/SVG. The diagram is rendered from the schema and saved positions by a pure function (`src/lib/erd-svg.ts`), in the current theme.
- **Import:** paste or drop SQL DDL, a Prisma schema or a Archly JSON export (Export → Import…). SQL and Prisma go through `POST /api/import`, which is rate-limited and capped at 512 KB. Input is tokenised and parsed, **never executed**. Statements other than schema definitions (INSERT, SET, GRANT, …) are ignored with a note. The parsed result becomes ops that pass through the normal validator: an op that fails is skipped with a warning instead of failing the import. Importing replaces the schema as one undoable step and saves a version.

### Templates

Five starter schemas: **SaaS multi-tenant**, **e-commerce**, **CRM**, **blog** and **booking system**. Each is written as ops (`src/core/templates/`) and built through `applyOps`, so templates are validated by the same engine as AI and manual edits, and adapt to the dialect (MySQL gets plain timestamps). Every foreign key is indexed, every table has a primary key, and delete rules are deliberate (`restrict` where history matters, `setNull` for optional owners). Tests check every template in both dialects and round-trip each through SQL export → import.

- **/templates:** public gallery. *Open in editor* goes to `/try?template=…`. That applies the template directly on an empty canvas, or asks before replacing your work. *Create a project* opens the new-project form with the template preselected.
- **In the editor:** the empty canvas offers *Browse templates*, and Export → *Start from a template…* is always available. Applying a template is one undoable step and saves a version.
- **New project:** pick a template in the form. The server builds it (`POST /api/projects` with `{ template }`), so the client never has to be trusted with the schema.

### Ask the schema

Switch the chat to **Ask SQL** and ask a question in plain English ("how many orders does each user have?"). `POST /api/ai/ask` returns one SQL query written against the current schema with a short explanation. The answer is checked before you see it (`src/core/query/check.ts`): a single read-only `SELECT`/`WITH` statement, and every table and qualified column must exist (with "did you mean" hints fed back to the model on retry). Queries are never executed. Rate-limited like drafting.

### Seed data

**Export → Seed data…** generates realistic fake rows for every table (`src/core/seed/`, pure and deterministic: the same schema and seed give the same rows; **Shuffle** picks another seed). Values follow column names and types (emails, names, prices, slugs, enums, timestamps with `updated_at` after `created_at`…), foreign keys point at generated parent rows, unique and composite keys are respected, nullable columns are sometimes `NULL`, and string lengths are honoured. Tables are ordered parents first so the multi-row `INSERT`s run top to bottom; download as `.sql` or `.json`. Tests check every template in both dialects for FK, uniqueness, enum and NOT NULL integrity.

### Sharing and comments

In a project, **Share** creates links: *can view* (diagram, SQL and comments, read-only) or *can comment*. Links are unguessable 192-bit tokens at `/s/<token>`; they show the latest saved schema, never allow edits, are excluded from search engines, and can be revoked at any time (a revoked or unknown token is a plain 404). Reviewers click a table on the diagram to read or add comments on it; guests give a display name, signed-in users comment as themselves and can delete their own comments. The owner sees every comment in the editor's **Comments** tab (filtered to the selected table) and can reply or delete. Every owner route checks ownership; link routes check the token and role; commenting is rate-limited per client.

| Route | Who |
| --- | --- |
| `GET/POST /api/projects/:id/shares`, `DELETE …/shares/:shareId` | owner |
| `GET/POST /api/projects/:id/comments`, `DELETE …/comments/:commentId` | owner |
| `GET /api/share/:token`, `POST /api/share/:token/comments` | anyone with the link (comment role to post) |
| `DELETE /api/share/:token/comments/:commentId` | signed-in comment author |

### GitHub pull requests

In a project, **Export → Open GitHub PR…** opens a pull request containing a timestamped migration (`migrations/<UTC stamp>_<project>.sql`, from any saved version or from an empty database to the current schema) and the regenerated `prisma/schema.prisma`. The dialog previews the statement count and the safety check first; danger findings must be confirmed before the PR can be opened. The server (`POST /api/projects/:id/github`, owner only, rate-limited) branches from the base branch (the default branch unless given), commits each file (updating it if it exists) and opens the PR with a summary and the safety findings. Authentication is a fine-grained personal access token with *Contents* and *Pull requests* write access to that repository: it is sent once, used only for that request, and never stored, logged or returned. The client talks to a fixed host (`api.github.com`), and the repository, branch and file paths are validated (no `..`).

### Live database import

**Export → Import… → Live PostgreSQL** reads an existing database's schema (signed-in users; `POST /api/import/postgres`, rate-limited per user and IP). The server (`src/server/introspect/postgres.ts`):

- builds the client config field by field from the `postgres://` URL (host, port, user, password, database, `sslmode`), so `options=` and socket hosts are never passed through;
- resolves the host once and refuses private, loopback, link-local, CGNAT and metadata addresses (SSRF protection), then connects to that checked IP with TLS (SNI and certificate checks use the original host name with `sslmode=verify-full`);
- runs inside `BEGIN TRANSACTION READ ONLY` with an 8 s connect and 10 s statement timeout, and only queries `pg_catalog` with bound parameters: never table data;
- renders the catalog (enums, tables, columns, identity/serial defaults, keys, foreign keys, indexes, column comments) as DDL and passes it through the same SQL importer and validator as pasted SQL.

The connection string is used for that one request; it is never stored, logged or included in errors. Private hosts are allowed in development, or in production with `LIVE_IMPORT_ALLOW_PRIVATE=1`.

### Schema linter

The **Lint** tab reviews the schema as you edit (`src/core/lint/`, pure and tested). Warnings: tables without a primary key, foreign keys with no index that leads with them, and names that break the schema's majority style (snake_case vs camelCase). Suggestions: redundant indexes, tables without `created_at`, nullable `slug`/`status`/`title` columns, mixed singular/plural table names, repeating groups (`phone1`, `phone2`) and lists stored as text (`tag_ids`). Safe fixes (indexes, timestamps) apply in one undoable step; **Fix with AI** sends a precise request to the chat so the change arrives as a draft you review.

### Accounts and projects

- **Accounts:** email + password (`/register`, `/login`). Passwords are hashed with scrypt; sessions are a signed, HttpOnly, SameSite=Lax cookie (Secure in production). Sign-in is rate-limited per IP and per email, and unknown emails take as long as wrong passwords.
- **Projects** (`/projects`): create, rename, duplicate and delete. Each project (`/p/:id`) stores its working schema, canvas positions, version history and AI chat on the server. Edits autosave (the top bar shows *Saving… / Saved*). Every write carries the project's revision, so a second tab that changed the project gets a conflict and asks you to reload rather than silently overwriting.
- **Version-creating actions** (apply a draft, save a checkpoint, restore, import) run on the server, which re-validates the ops; the browser adopts the server's result.
- **/try** stays account-free and keeps its schema in this browser. **Save to projects** copies it into your account.
- **Security:** every project route checks ownership (a project you don't own returns 404), mutating requests must come from the same origin, AI drafting is rate-limited per user, and API keys never reach the browser.

## Status

- [x] Phase 1: schema model, `applyOps` engine, validation, tests
- [x] Phase 2: ERD canvas + manual editing
- [x] Phase 3: AI ops + validation + retry
- [x] Phase 4: draft review mode + versions
- [x] Phase 5: code view, import/export, migration diff
- [x] Phase 6: auth + projects
- [x] Phase 7: templates
- [x] Phase 8: landing page
- [x] Phase 9: linter, ask-the-schema, seed data, share links with comments, GitHub PRs, live Postgres import
- [x] Quality: eval set, Playwright e2e, token usage logging, scoped chat
