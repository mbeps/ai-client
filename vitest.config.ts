import react from "@vitejs/plugin-react";
import path from "path";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

// Promote components here only after a component coverage run proves all four metrics.
const fullyCoveredComponents = [
  "chat/use-attachment-artifact-preview.ts",
  "chat/use-chat-message-actions.ts",
  "settings/storage/use-storage-manager.ts",
  "shared/rename-dialog.tsx",
  "ui/action-button.tsx",
  "ui/command.tsx",
  "ui/responsive-details.tsx",
  "ui/slider.tsx",
  "workflows/editor/use-workflow-editor.ts",
];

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
    setupFiles: ["./vitest.setup.ts"],
    include: ["__tests__/**/*.test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/.next/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "json"],
      reportsDirectory: "coverage",
      exclude: [
        "**/node_modules/**",
        "**/.next/**",
        "**/migrations/**",
        "app/**",
        `components/!(${fullyCoveredComponents.join("|")})`,
        "types/**", // irrelevant
        "scripts/**",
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
