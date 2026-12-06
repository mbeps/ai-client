import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractSkillFromZip } from "@/lib/skills/extract-skill-from-zip";
import { createSkillZip } from "@/lib/skills/create-skill-zip";
import { parseZipBuffer } from "@/lib/skills/parse-zip-buffer";
import {
  assertZipBufferWithinBounds,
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

function buildLocalEntry(
  name: string,
  compressedData: Buffer,
  method: number,
  declaredUncompressedSize: number,
): Buffer {
  const nameBuf = Buffer.from(name, "utf8");
  const header = Buffer.alloc(30 + nameBuf.length + compressedData.length);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(method, 8);
  header.writeUInt32LE(compressedData.length, 18);
  header.writeUInt32LE(declaredUncompressedSize, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(header, 30);
  compressedData.copy(header, 30 + nameBuf.length);
  return header;
}

function buildCdEntry(
  name: string,
  compressedSize: number,
  declaredUncompressedSize: number,
  method: number,
  localHeaderOffset: number,
): Buffer {
  const nameBuf = Buffer.from(name, "utf8");
  const cd = Buffer.alloc(46 + nameBuf.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(method, 10);
  cd.writeUInt32LE(compressedSize, 20);
  cd.writeUInt32LE(declaredUncompressedSize, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt32LE(localHeaderOffset, 42);
  nameBuf.copy(cd, 46);
  return cd;
}

function buildEocd(
  totalEntries: number,
  cdSize: number,
  cdOffset: number,
): Buffer {
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(totalEntries, 8);
  eocd.writeUInt16LE(totalEntries, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  return eocd;
}

describe("assertZipBufferWithinBounds", () => {
  it("rejects spoofed EOCD totalEntries=1 hiding a bomb in entry 2", () => {
    const benignData = Buffer.from("ok");
    const bombData = deflateRawSync(Buffer.alloc(4096, 0x41));
    const local1 = buildLocalEntry("a.txt", benignData, 0, benignData.length);
    const local2 = buildLocalEntry("b.txt", bombData, 8, 10);
    const cd1 = buildCdEntry("a.txt", benignData.length, benignData.length, 0, 0);
    const cd2 = buildCdEntry("b.txt", bombData.length, 10, 8, local1.length);
    const cd = Buffer.concat([cd1, cd2]);
    // Spoof EOCD to claim only 1 entry
    const eocd = buildEocd(1, cd.length, local1.length + local2.length);
    const zip = Buffer.concat([local1, local2, cd, eocd]);

    expect(() =>
      assertZipBufferWithinBounds(zip, { maxEntries: 10, maxUncompressedBytes: 1024 }),
    ).toThrow("Invalid or oversized ZIP entry");
  });

  it("rejects overlapping Central Directory entries exceeding cumulative byte cap", () => {
    const chunk = deflateRawSync(Buffer.alloc(1024, 0x42));
    const local = buildLocalEntry("shared.bin", chunk, 8, 1024);
    const cds = Array.from({ length: 5 }, (_, idx) =>
      buildCdEntry(`alias-${idx}.bin`, chunk.length, 1024, 8, 0),
    );
    const cd = Buffer.concat(cds);
    const eocd = buildEocd(5, cd.length, local.length);
    const zip = Buffer.concat([local, cd, eocd]);

    expect(() =>
      assertZipBufferWithinBounds(zip, { maxEntries: 10, maxUncompressedBytes: 3000 }),
    ).toThrow("ZIP archive exceeds maximum decompressed size");
  });

  it("rejects lied uncompressedSize when raw deflate expands past maxUncompressedBytes", () => {
    const bomb = deflateRawSync(Buffer.alloc(8192, 0x43));
    const local = buildLocalEntry("lied.xml", bomb, 8, 10);
    const cd = buildCdEntry("lied.xml", bomb.length, 10, 8, 0);
    const eocd = buildEocd(1, cd.length, local.length);
    const zip = Buffer.concat([local, cd, eocd]);

    expect(() =>
      assertZipBufferWithinBounds(zip, { maxEntries: 10, maxUncompressedBytes: 1024 }),
    ).toThrow("Invalid or oversized ZIP entry");
  });

  it("fails closed when a Central Directory entry points to an out-of-bounds local header", () => {
    const local = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2);
    const badCd = buildCdEntry("bad.txt", 10, 0, 0, 99999);
    const eocd = buildEocd(1, badCd.length, local.length);
    const zip = Buffer.concat([local, badCd, eocd]);

    expect(() => assertZipBufferWithinBounds(zip)).toThrow(
      "Invalid or corrupted ZIP entry",
    );
  });

  it("rejects ZIP64 sentinel EOCD fields", () => {
    const local = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2);
    const eocd = buildEocd(0xffff, 0, local.length);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, eocd]), {
        maxEntries: 100000,
      }),
    ).toThrow("too many entries");
  });

  it("accepts a valid empty ZIP archive", () => {
    const emptyZip = buildEocd(0, 0, 0);
    expect(() => assertZipBufferWithinBounds(emptyZip)).not.toThrow();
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
