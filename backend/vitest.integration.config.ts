import { defineConfig } from "vitest/config";

// Standalone (no mergeConfig): el merge concatenaba el `include` base
// (tests/**/*.test.ts) y el runner ejecutaba unit + fastify-integration
// además de esta suite (145 archivos). Spec 136: solo tests/integration.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    exclude: ["node_modules", "dist"],
    setupFiles: ["tests/integration/setup.integration.ts"],
    maxWorkers: 1,
    fileParallelism: false,
    isolate: true,
    testTimeout: 20000,
    hookTimeout: 20000,
    sequence: {
      concurrent: false,
    },
  },
});
