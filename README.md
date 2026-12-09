# DraftDB

**AI drafts your schema. You approve it.**

DraftDB is an AI-powered database schema designer. Describe a change in plain
English, review the AI's draft on an ERD canvas, and ship it as a real migration.

> Under active development. A full README (architecture, setup, environment
> variables, eval results) lands as the remaining phases are completed.

## Status

- [x] Phase 1: schema model, `applyOps` engine, validation, tests
- [x] Phase 2: ERD canvas + manual editing
- [ ] Phase 3: AI ops + validation + retry
- [ ] Phase 4: draft review mode + versions
- [ ] Phase 5: code view, import/export, migration diff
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
