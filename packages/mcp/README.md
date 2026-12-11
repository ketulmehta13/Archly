# archly-mcp

Archly's schema engine as an [MCP](https://modelcontextprotocol.io) server. A coding agent (Claude Code, Cursor, any MCP client) can design and change a relational schema with the same validated ops, linter, code generators and migration safety check as the [Archly web app](https://draftdb-ai.vercel.app).

The schema lives in `archly.schema.json` in your project; every saved change is a version in `.archly/versions/`. Invalid ops never reach the file: every change goes through Archly's `applyOps` validator.

## Tools

| Tool | What it does |
| --- | --- |
| `init_schema` | Create an empty `archly.schema.json` (PostgreSQL or MySQL). |
| `import_schema` | Build the schema from a `.sql` file, a `schema.prisma` or a Archly `.json` export in the project. SQL is parsed, never executed. |
| `get_schema` | The schema as a readable summary or as JSON. |
| `describe_ops` | The op format: every op's JSON shape, column types, defaults, relation rules and conventions. |
| `propose_ops` | Dry run: validation errors, or the change summary, migration SQL and safety findings. Saves nothing. |
| `apply_ops` | Validate and save as a new version. Invalid ops change nothing. |
| `lint_schema` | Design issues (unindexed foreign keys, missing keys, naming drift…), with fix ops you can apply. |
| `export` | SQL DDL, Prisma, Mongoose, JSON, or a migration between two versions with its safety findings; returns the text or writes a file. |
| `list_versions` | Version history, current version marked. |
| `undo` | Back to the previous version (hand edits to the file are saved as a version first, so nothing is lost). |

Errors (invalid ops, missing files, paths outside the project) come back as tool results the agent can read and fix, not as protocol errors.

## Setup

Requires Node.js 20.11 or later.

**Claude Code**, from your project folder:

```bash
claude mcp add archly -- npx -y archly-mcp
```

**Cursor**: add to `.cursor/mcp.json` in your project:

```json
{
  "mcpServers": {
    "archly": {
      "command": "npx",
      "args": ["-y", "archly-mcp", "--root", "/absolute/path/to/your/project"]
    }
  }
}
```

The project folder is `--root`, else `$ARCHLY_ROOT (or the older $DRAFTDB_ROOT)`, else the directory the client starts the server in. The server never reads or writes outside it: `..` paths, absolute paths elsewhere and symlinks that lead out are refused.

**From source** (before the package is published, or to hack on it):

```bash
git clone https://github.com/ketulmehta13/Archly && cd Archly
npm install
npm run mcp:build
claude mcp add archly -- node /absolute/path/to/Archly/packages/mcp/dist/cli.js
```

## Example session

> **You:** Add posts written by users, then show me the migration.

The agent calls `get_schema`, then `propose_ops` with:

```json
[
  { "op": "addTable", "name": "posts", "columns": [
      { "name": "id", "type": { "kind": "uuid" }, "default": { "kind": "uuid" } },
      { "name": "user_id", "type": { "kind": "uuid" } },
      { "name": "title", "type": { "kind": "string", "length": 200 } }],
    "primaryKey": ["id"] },
  { "op": "addRelation", "from": { "table": "posts", "columns": ["user_id"] }, "to": { "table": "users" }, "onDelete": "cascade" },
  { "op": "addIndex", "table": "posts", "columns": ["user_id"] }
]
```

```
Valid: 3 ops would apply.
Changes: +1 table · +1 relation

**Safety check:** no risky steps found.
Migration (3 statements): ...
Nothing was saved. Call apply_ops with the same ops to save this change.
```

It then calls `apply_ops` (saved as a new version) and `export` with `{"format":"migration"}`.

> **You:** Drop users.nickname.

`propose_ops` reports before anything is saved:

```
Changes: −1 column
**Safety check:** 1 danger
- 🔴 danger `DROP_COLUMN`: Drops column users.nickname and its data.
  - Safer: Expand and contract: stop reading and writing the column in code, deploy, then drop it in a later migration.
```

## Development

The server lives in the Archly repo at `src/mcp/` and reuses `src/core` directly. `npm run mcp:build` bundles it into `packages/mcp/dist/cli.js` with esbuild; tests are in `tests/unit/mcp/` and use an in-memory MCP client.
