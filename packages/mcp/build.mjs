// Bundles src/mcp/cli.ts and the parts of src/core it uses into one ESM file.
// The MCP SDK and zod stay external: they are this package's dependencies.
import { chmodSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const pkg = JSON.parse(readFileSync(join(here, "package.json"), "utf8"));
const outfile = join(here, "dist", "cli.js");

await build({
  entryPoints: [join(repo, "src", "mcp", "cli.ts")],
  outfile,
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  tsconfig: join(repo, "tsconfig.json"),
  external: Object.keys(pkg.dependencies),
  // Generated output: keep it out of the repo's lint run.
  banner: { js: "#!/usr/bin/env node\n/* eslint-disable */" },
  define: { __DRAFTDB_MCP_VERSION__: JSON.stringify(pkg.version) },
  legalComments: "none",
  logLevel: "warning",
});
chmodSync(outfile, 0o755);
process.stdout.write(`Built ${outfile} (draftdb-mcp ${pkg.version})\n`);
