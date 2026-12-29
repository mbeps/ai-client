import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const ACTIONS_DIR = path.resolve(__dirname, "../../actions");

function getActionFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...getActionFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      files.push(fullPath);
    }
  }
  return files;
}

// Checks the declaration form used in actions, not arbitrary TypeScript syntax.
function unwrappedExports(source: string): string[] {
  return [...source.matchAll(/^export\s+(?!type\b|interface\b)([^\n]+)/gm)]
    .map((match) => match[1])
    .filter((declaration) => !/^const\s+\w+\s*=\s*defineAction\s*\(/.test(declaration));
}

describe("Server Actions Architecture", () => {
  const rootDir = path.resolve(__dirname, "../..");

  it("checks each runtime export, not merely the presence of defineAction", () => {
    expect(unwrappedExports([
      "export const valid = defineAction(async () => ok(null));",
      "export async function unwrapped() {}",
    ].join("\n"))).toEqual(["async function unwrapped() {}"]);
  });

  it("requires every server action export to use defineAction", () => {
    for (const filePath of getActionFiles(ACTIONS_DIR)) {
      expect(
        unwrappedExports(fs.readFileSync(filePath, "utf-8")),
        path.relative(rootDir, filePath),
      ).toEqual([]);
    }
  });

  it.each([
    "lib/providers/list-models-for-user.ts",
    "lib/attachments/attachment-auth.ts",
    "lib/chat/compact-chat-thread.ts",
  ])("keeps framework response imports out of %s", (filename) => {
    const source = fs.readFileSync(path.join(rootDir, filename), "utf-8");
    expect(source).not.toMatch(/from ["'](?:next\/|sonner|@\/actions\/)/);
    expect(source).not.toMatch(/^\s*fail\(/m);
  });
});
