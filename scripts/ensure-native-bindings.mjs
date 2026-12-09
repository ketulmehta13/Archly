// Installs the native bindings for this platform when the lockfile is missing
// them. npm on Windows sometimes prunes other platforms' optional deps from
// package-lock.json (npm/cli#4828), which makes `npm ci` on Linux skip them and
// vitest / Next fail with "Cannot find native binding". Idempotent: does
// nothing when the bindings are already present.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import process from "node:process";

const log = (msg) => process.stdout.write(`${msg}\n`);

const triple = {
  linux: `linux-${process.arch}-gnu`,
  darwin: `darwin-${process.arch}`,
  win32: `win32-${process.arch}-msvc`,
}[process.platform];

if (!triple) process.exit(0);

const packages = [
  { host: "rolldown", binding: `@rolldown/binding-${triple}` },
  { host: "lightningcss", binding: `lightningcss-${triple}` },
];

const missing = [];
for (const { host, binding } of packages) {
  const hostPkg = `node_modules/${host}/package.json`;
  if (!existsSync(hostPkg) || existsSync(`node_modules/${binding}/package.json`)) continue;
  const { version } = JSON.parse(readFileSync(hostPkg, "utf8"));
  missing.push(`${binding}@${version}`);
}

if (missing.length) {
  log(`Installing missing native bindings: ${missing.join(" ")}`);
  execSync(`npm install --no-save --no-audit --no-fund ${missing.join(" ")}`, { stdio: "inherit" });
} else {
  log("Native bindings present.");
}
