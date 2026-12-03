import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractSkillFromZip } from "@/lib/skills/extract-skill-from-zip";
import { createSkillZip } from "@/lib/skills/create-skill-zip";
import { parseZipBuffer } from "@/lib/skills/parse-zip-buffer";
import {
  assertZipEntryCountWithinLimit,
  boundedInflateZipSlice,
  MAX_ZIP_ENTRIES,
} from "@/lib/utils/zip-bounds";

describe("zip-bounds", () => {
  it("rejects entry counts exceeding MAX_ZIP_ENTRIES", () => {
    expect(() => assertZipEntryCountWithinLimit(MAX_ZIP_ENTRIES)).not.toThrow();
    expect(() =>
      assertZipEntryCountWithinLimit(MAX_ZIP_ENTRIES + 1),
    ).toThrow();
  });

  it("rejects unsupported compression methods", () => {
    expect(() =>
      boundedInflateZipSlice(Buffer.from("abc"), 99, "bad.txt", 1024),
    ).toThrow("Unsupported ZIP compression method");
  });

  it("enforces remaining output budget on inflateRawSync", () => {
    const big = deflateRawSync(Buffer.alloc(2048, 0x41));
    expect(() =>
      boundedInflateZipSlice(big, 8, "bomb.txt", 512),
    ).toThrow();
  });
});

describe("parseZipBuffer & extractSkillFromZip hardening", () => {
  it("preserves 0-byte files and sets UTF-8 flag 0x0800 on createSkillZip", () => {
    const zip = createSkillZip({
      name: "empty-file-skill",
      displayName: "Empty File Skill",
      description: "Has a 0-byte file",
      content: "# Hello",
      files: [{ path: "references/empty.md", content: "" }],
    });

    // Verify UTF-8 flag 0x0800 in local header (offset 6)
    expect(zip.readUInt16LE(6) & 0x0800).toBe(0x0800);

    const parsed = parseZipBuffer(zip);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const emptyEntry = parsed.value.find(
        (e) => e.path === "references/empty.md",
      );
      expect(emptyEntry).toBeDefined();
      expect(emptyEntry?.isDirectory).toBe(false);
      expect(emptyEntry?.data.length).toBe(0);
    }

    const extracted = extractSkillFromZip(zip);
    expect(extracted.files).toEqual([
      { path: "references/empty.md", content: "" },
    ]);
  });

  it("skips __MACOSX entries when locating SKILL.md", () => {
    const zip = createSkillZip({
      name: "mac-skill",
      displayName: "Mac Skill",
      description: "Skips macOS metadata",
      content: "# Real Skill",
      files: [{ path: "__MACOSX/._SKILL.md", content: "garbage" }],
    });

    const extracted = extractSkillFromZip(zip);
    expect(extracted.content).toContain("# Real Skill");
  });
});
