import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@/": root,
      // Next.js blocks client imports of server code with this package. Tests run on the server side anyway.
      "server-only": root + "tests/stubs/server-only.ts",
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Integration tests share one database, so test files run one at a time.
    fileParallelism: false,
    testTimeout: 20000,
  },
});
