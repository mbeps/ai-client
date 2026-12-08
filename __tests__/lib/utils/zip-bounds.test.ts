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

  it("ignores non-ZIP buffers such as CSV text, short buffers, and non-ZIP PK prefixes", () => {
    expect(() =>
      assertZipBufferWithinBounds(Buffer.from("a,b\n1,2")),
    ).not.toThrow();
    expect(() =>
      assertZipBufferWithinBounds(Buffer.from("ab")),
    ).not.toThrow();
    expect(() =>
      assertZipBufferWithinBounds(Buffer.from([0x50, 0x4b, 0x01, 0x02])),
    ).not.toThrow();
  });

  it("treats PK\\x07\\x08 spanned magic without local headers as corrupted ZIP", () => {
    expect(() =>
      assertZipBufferWithinBounds(Buffer.from([0x50, 0x4b, 0x07, 0x08])),
    ).toThrow("Invalid or corrupted ZIP entry");
  });

  it("rejects prefixed ZIP buffers (e.g. GARBAGE + valid ZIP)", () => {
    const valid = createSkillZip({
      name: "prefixed-test",
      displayName: "Prefixed",
      description: "Prefixed",
      content: "# Hello",
      files: [],
    });
    const prefixed = Buffer.concat([Buffer.from("GARBAGE"), valid]);
    expect(() => assertZipBufferWithinBounds(prefixed)).toThrow(
      "Invalid or corrupted ZIP archive",
    );
  });

  it("rejects corrupt PK\\x05\\x06 cdOffset instead of falling through", () => {
    const local = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2);
    const eocd = buildEocd(1, 0, 99999);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, eocd])),
    ).toThrow("Invalid or corrupted ZIP entry");
  });

  it("rejects forged EOCD comment length", () => {
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(10, 20);
    expect(() => assertZipBufferWithinBounds(eocd)).toThrow(
      "Invalid or corrupted ZIP entry",
    );
  });

  it("rejects ZIP64 sentinel cdOffsetStart, compressedSize, and uncompressedSize", () => {
    const local = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2);

    const eocdCdOffset = buildEocd(1, 0, 0xffffffff);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, eocdCdOffset])),
    ).toThrow("ZIP archive exceeds maximum decompressed size");

    const cdComp = buildCdEntry("a.txt", 0xffffffff, 2, 0, 0);
    const eocdComp = buildEocd(1, cdComp.length, local.length);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, cdComp, eocdComp])),
    ).toThrow("ZIP archive exceeds maximum decompressed size");

    const cdUncomp = buildCdEntry("a.txt", 2, 0xffffffff, 0, 0);
    const eocdUncomp = buildEocd(1, cdUncomp.length, local.length);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, cdUncomp, eocdUncomp])),
    ).toThrow("ZIP archive exceeds maximum decompressed size");

    // Local header ZIP64 sentinel
    const localZip64 = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 0xffffffff);
    expect(() => assertZipBufferWithinBounds(localZip64)).toThrow(
      "ZIP archive exceeds maximum decompressed size",
    );
  });

  it("rejects Central Directory entry extending past EOCD or with bad local header/dataEnd", () => {
    const local = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2);

    // entryEnd > eocdOffset (fileNameLen = 500)
    const truncCd = buildCdEntry("a.txt", 2, 2, 0, 0);
    truncCd.writeUInt16LE(500, 28);
    const eocd1 = buildEocd(1, truncCd.length, local.length);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, truncCd, eocd1])),
    ).toThrow("Invalid or corrupted ZIP entry");

    // Bad local header signature
    const badSigCd = buildCdEntry("a.txt", 2, 2, 0, 5);
    const eocd2 = buildEocd(1, badSigCd.length, local.length);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, badSigCd, eocd2])),
    ).toThrow("Invalid or corrupted ZIP entry");

    // dataEnd > buf.length
    const badDataEndCd = buildCdEntry("a.txt", 99999, 2, 0, 0);
    const eocd3 = buildEocd(1, badDataEndCd.length, local.length);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, badDataEndCd, eocd3])),
    ).toThrow("Invalid or corrupted ZIP entry");
  });

  it("rejects mismatched checkedEntries vs EOCD totalEntries", () => {
    const local = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2);
    const cd = buildCdEntry("a.txt", 2, 2, 0, 0);
    // Claim 2 entries when only 1 CD record exists
    const eocdMore = buildEocd(2, cd.length, local.length);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, cd, eocdMore])),
    ).toThrow("Invalid or corrupted ZIP entry");

    // Claim 0 entries when 1 CD record exists
    const eocdZero = buildEocd(0, cd.length, local.length);
    expect(() =>
      assertZipBufferWithinBounds(Buffer.concat([local, cd, eocdZero])),
    ).toThrow("Invalid or corrupted ZIP entry");
  });

  it("rejects local-header fallback anomalies (flags & 0x0008, truncated, oversized)", () => {
    // flags & 0x0008 with compressedSize === 0
    const localDataDesc = Buffer.alloc(35);
    localDataDesc.writeUInt32LE(0x04034b50, 0);
    localDataDesc.writeUInt16LE(0x0008, 6);
    localDataDesc.writeUInt16LE(8, 8);
    localDataDesc.writeUInt32LE(0, 18);
    localDataDesc.writeUInt16LE(5, 26);
    Buffer.from("a.txt").copy(localDataDesc, 30);
    expect(() => assertZipBufferWithinBounds(localDataDesc)).toThrow(
      "Invalid or corrupted ZIP entry",
    );

    // Truncated < 30 bytes with PK\x03\x04 magic
    const tiny = Buffer.alloc(10);
    tiny.writeUInt32LE(0x04034b50, 0);
    expect(() => assertZipBufferWithinBounds(tiny)).toThrow(
      "Invalid or corrupted ZIP entry",
    );

    // uncompressedSize > remaining
    const bigDeclared = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2000);
    expect(() =>
      assertZipBufferWithinBounds(bigDeclared, { maxUncompressedBytes: 100 }),
    ).toThrow("ZIP archive exceeds maximum decompressed size");

    // Multiple local headers where trailing bytes are not another local header
    const validLocal = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2);
    const trailing = Buffer.concat([validLocal, Buffer.alloc(32)]);
    expect(() => assertZipBufferWithinBounds(trailing)).not.toThrow();
  });

  it("rejects negative remainingBytes and oversized stored entries in boundedInflateZipSlice", () => {
    expect(() =>
      boundedInflateZipSlice(Buffer.from("a"), 0, "a.txt", -1),
    ).toThrow("ZIP archive exceeds maximum decompressed size");

    expect(() =>
      boundedInflateZipSlice(Buffer.from("abcd"), 0, "a.txt", 2),
    ).toThrow("Invalid or oversized ZIP entry");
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
