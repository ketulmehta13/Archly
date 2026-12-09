import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** `npm run eval`: the AI drafting eval (evals/run.eval.ts), separate from unit tests. */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
    },
  },
  test: {
    include: ["evals/**/*.eval.ts"],
    environment: "node",
    testTimeout: 30 * 60_000,
  },
});
