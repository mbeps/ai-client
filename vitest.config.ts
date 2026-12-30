import react from "@vitejs/plugin-react";
import path from "path";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    reportsDirectory: "./coverage",
    setupFiles: ["./vitest.setup.ts"],
    include: ["__tests__/**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/.next/**"],
    coverage: {
      provider: "v8",
      all: false,
      reporter: ["text", "lcov", "json"],
      reportsDirectory: "coverage",
      exclude: [
        "**/node_modules/**",
        "**/.next/**",
        "**/migrations/**",
        "app/**",
        "components/**",
        "types/**", // irrelevant
        "scripts/**",
        "lib/auth/client.ts",
      ],
      thresholds: {
        "!(lib/auth/auth.ts)": {
          statements: 100,
          branches: 100,
          functions: 100,
          lines: 100,
        },
        "lib/auth/auth.ts": {
          statements: 100,
          // The signup fallback is always an object, so its null guard cannot be false.
          branches: 95,
          functions: 100,
          lines: 100,
        },
      },
    },
  },
});
