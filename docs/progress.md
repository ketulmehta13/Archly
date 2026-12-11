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
- All URLs and API routes: unchanged. Live demo URL `draftdb-ai.vercel.app` stays until the Vercel domain is renamed.

**Migrated**
- localStorage keys `draftdb:try`, `draftdb:try:chat`, `draftdb:theme`, `draftdb:github-repo` and `draftdb:guest-name` → `archly:*`. The old value is copied to the new key on first read and then removed (`src/lib/storage-keys.ts`; the pre-paint theme script does the same).
- Env vars: `ARCHLY_STORE` (new) or `DRAFTDB_STORE` (old) both work; `ARCHLY_ROOT` or `DRAFTDB_ROOT` for the MCP server.
- MCP: new projects use `archly.schema.json` + `.archly/`; repositories that already have `draftdb.schema.json` / `.draftdb/` keep using them.
- GitHub: new PR branches are `archly/<slug>-<time>`; existing `draftdb/...` branches are never read or touched.

**Tests:** `npm run check` passed (30 files, 402 tests, including new rename tests). `npm run e2e` passed (5/5) after updating the landing heading expectation.
