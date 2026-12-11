import { resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server";

/**
 * `archly-mcp [--root <dir>]`: serves the Archly tools over stdio for the
 * project in `<dir>` (default: ARCHLY_ROOT or the older DRAFTDB_ROOT, then the current directory).
 * stdout carries the protocol, so diagnostics go to stderr.
 */

declare const __ARCHLY_MCP_VERSION__: string | undefined;
const VERSION = typeof __ARCHLY_MCP_VERSION__ === "string" ? __ARCHLY_MCP_VERSION__ : "0.0.0-dev";

const HELP = `archly-mcp ${VERSION}: Archly schema tools for MCP clients (stdio).

Usage: archly-mcp [--root <dir>]

  --root <dir>   Project folder holding archly.schema.json (default: $ARCHLY_ROOT, $DRAFTDB_ROOT or the current directory).
                 The server never reads or writes outside it.
  --version      Print the version.
  --help         Show this help.
`;

async function main(argv: string[]) {
  let root = process.env.ARCHLY_ROOT || process.env.DRAFTDB_ROOT || process.cwd();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") return void process.stdout.write(HELP);
    if (a === "--version" || a === "-v") return void process.stdout.write(`${VERSION}\n`);
    if (a === "--root" && argv[i + 1]) root = argv[++i]!;
    else if (a?.startsWith("--root=")) root = a.slice("--root=".length);
    else {
      process.stderr.write(`Unknown argument: ${a}\n\n${HELP}`);
      process.exit(2);
    }
  }
  const server = createServer({ root: resolve(root), version: VERSION });
  await server.connect(new StdioServerTransport());
  process.stderr.write(`archly-mcp ${VERSION} serving ${resolve(root)}\n`);
}

main(process.argv.slice(2)).catch((e: unknown) => {
  process.stderr.write(`archly-mcp: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
