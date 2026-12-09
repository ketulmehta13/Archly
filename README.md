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
- [ ] Phase 6: auth + projects
- [ ] Phase 7: templates
- [ ] Phase 8: landing page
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

With no key in development, the offline drafter is used automatically, so the app works out of the box. AI requests are rate-limited per client (10/minute, 200/day).

## Draft review and versions

A new AI draft opens in review mode: the canvas previews the result with additions in green, removals in red (struck through) and modifications in amber. Untick individual changes to apply only part of a draft; the preview re-validates the remaining ops and is recomputed against your latest edits. Applying a draft is one undoable step and saves a version. The **History** tab lists versions with a change summary; restoring a version is undoable and recorded as a new version.

## Code, import/export and migrations

- **Code tab:** live, read-only Monaco view of the schema as SQL DDL (PostgreSQL or MySQL), a Prisma schema or Mongoose models, with copy and download. Generators live in `src/core/codegen/` and are pure functions of the schema.
- **Migration view:** SQL that moves any saved version to the current schema. Entities are matched by stable id, so renames become `RENAME` statements rather than drop + add. Statements are ordered to run top to bottom (drop FKs/indexes → drop tables → enums → renames → column changes → create tables/indexes → add FKs). Destructive or risky steps are listed as warnings. PostgreSQL output is wrapped in a transaction. Each History entry has a **Migration** shortcut.
- **Export menu:** download `.sql`, `.prisma`, Mongoose `.ts` or DraftDB `.json`.
- **Import:** paste or drop SQL DDL, a Prisma schema or a DraftDB JSON export (Export → Import…). SQL and Prisma go through `POST /api/import`, which is rate-limited and capped at 512 KB. Input is tokenised and parsed, **never executed**. Statements other than schema definitions (INSERT, SET, GRANT, …) are ignored with a note. The parsed result becomes ops that pass through the normal validator: an op that fails is skipped with a warning instead of failing the import. Importing replaces the schema as one undoable step and saves a version.
