# Design note: MCP against hosted projects (mode 2)

Status: proposal, not built. Mode 1 (file mode, `draftdb-mcp`) is what ships today.

## Goal

Let an agent work on a project stored in DraftDB (the web app) instead of a local `draftdb.schema.json`, so changes made from Claude Code or Cursor show up in the editor, keep the project's version history and comments, and can still be reviewed by teammates.

## Shape

- **Same tools, different store.** The tool handlers in `src/mcp/server.ts` talk to a small store interface (`readSchema`, `save`, `versions`, `version`, `undo`). File mode implements it with `Project`; hosted mode implements it with HTTP calls to the existing project API. The core (`applyOps`, safety check, codegen, linter) runs in the MCP process for previews in both modes.
- **Selecting a project.** `draftdb-mcp --project <id>` (or `DRAFTDB_PROJECT`), plus `DRAFTDB_URL` (default `https://draftdb-ai.vercel.app`). A `list_projects` tool helps pick one.
- **Saving.** `apply_ops` calls the existing `POST /api/projects/:id/apply` with `{ ops, label, revision }`. The server re-validates the ops against the stored schema (the client is never trusted with the result) and records a version, so the change appears in the editor's History tab. The `revision` read by `get_schema` makes a stale write fail with a conflict ("the project changed in the editor; call get_schema and retry"). `undo` maps to `POST /api/projects/:id/undo`, `list_versions` to the versions route.

## Personal API tokens

- **Creation.** Account settings → *API tokens* → create, with a name, an expiry (30/90 days, max 1 year) and a scope: `projects:read` or `projects:write`, optionally limited to chosen projects. The token is shown once.
- **Format and storage.** `ddb_pat_` + 32 random bytes (base64url). Only a SHA-256 hash is stored, with owner, scopes, project list, expiry, created and last-used times. Tokens are never logged or returned again.
- **Use.** `Authorization: Bearer ddb_pat_…` from the MCP process, read from the `DRAFTDB_TOKEN` environment variable and never taken as a tool argument, so it does not pass through the model. The auth layer resolves the token to its owner and checks scope and project on every route; a token can never reach account, token-management or sharing routes. Same-origin checks for mutating requests apply to cookie sessions only; bearer requests are exempt because they carry no ambient credentials.
- **Limits.** Same per-user rate limits as the web app, plus a per-token limit; failed token lookups are rate-limited per IP.
- **Revocation.** Listed in settings with last-used time; revoking takes effect on the next request. Deleting the account revokes all its tokens.

## Not in scope

AI drafting through the MCP server (the client's own model writes the ops), live collaboration, and OAuth for third-party apps. If DraftDB ever needs third-party access, MCP's OAuth authorization flow would replace personal tokens for that case.
