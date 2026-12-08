import { deflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSkillZip } from "@/lib/skills/create-skill-zip";
import { parseZipBuffer } from "@/lib/skills/parse-zip-buffer";

function buildLocalEntry(
  name: string,
  compressedData: Buffer,
  method: number,
  declaredUncompressedSize: number,
  flags = 0,
): Buffer {
  const nameBuf = Buffer.from(name, "utf8");
  const header = Buffer.alloc(30 + nameBuf.length + compressedData.length);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(flags, 6);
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
  commentLen = 0,
): Buffer {
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(totalEntries, 8);
  eocd.writeUInt16LE(totalEntries, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(commentLen, 20);
  return eocd;
}

describe("parseZipBuffer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses valid Buffer and Uint8Array ZIPs via Central Directory", () => {
    const zip = createSkillZip({
      name: "cd-skill",
      displayName: "CD Skill",
      description: "Valid zip",
      content: "# Hello",
      files: [{ path: "notes\\readme.md", content: "hi" }],
    });

    const fromBuf = parseZipBuffer(zip);
    expect(fromBuf.ok).toBe(true);
    if (fromBuf.ok) {
      expect(fromBuf.value.map((e) => e.path)).toContain("notes/readme.md");
    }

    const fromUint8 = parseZipBuffer(new Uint8Array(zip));
    expect(fromUint8.ok).toBe(true);
    if (fromUint8.ok) {
      expect(fromUint8.value.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("parses valid ZIP via local-header fallback when EOCD is absent", () => {
    const payload = deflateRawSync(Buffer.from("# Local Only"));
    const local = buildLocalEntry("SKILL.md", payload, 8, 12);
    const res = parseZipBuffer(local);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toHaveLength(1);
      expect(res.value[0].path).toBe("SKILL.md");
      expect(res.value[0].data.toString("utf8")).toBe("# Local Only");
    }
  });

  it("rejects prefixed ZIP buffers with INVALID_INPUT", () => {
    const zip = createSkillZip({
      name: "prefixed",
      displayName: "Prefixed",
      description: "Prefixed zip",
      content: "# Hi",
      files: [],
    });
    const prefixed = Buffer.concat([Buffer.from("GARBAGE"), zip]);
    const res = parseZipBuffer(prefixed);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
    }
  });

  it("fails closed when PK\\x05\\x06 has a corrupt cdOffset", () => {
    const local = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2);
    const eocd = buildEocd(1, 0, 99999);
    const res = parseZipBuffer(Buffer.concat([local, eocd]));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
    }
  });

  it("fails closed on forged EOCD comment length", () => {
    const eocd = buildEocd(0, 0, 0, 10);
    const res = parseZipBuffer(eocd);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
    }
  });

  it("fails closed on ZIP64 sentinel values", () => {
    const local = buildLocalEntry("a.txt", Buffer.from("hi"), 0, 2);

    const eocdEntries = buildEocd(0xffff, 0, local.length);
    expect(parseZipBuffer(Buffer.concat([local, eocdEntries]))).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });

    const eocdCdOffset = buildEocd(1, 0, 0xffffffff);
    expect(parseZipBuffer(Buffer.concat([local, eocdCdOffset]))).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });

    const cdUncomp = buildCdEntry("a.txt", 2, 0xffffffff, 0, 0);
    const eocdUncomp = buildEocd(1, cdUncomp.length, local.length);
    expect(
      parseZipBuffer(Buffer.concat([local, cdUncomp, eocdUncomp])),
    ).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });

    const cdComp = buildCdEntry("a.txt", 0xffffffff, 2, 0, 0);
    const eocdComp = buildEocd(1, cdComp.length, local.length);
    expect(
      parseZipBuffer(Buffer.concat([local, cdComp, eocdComp])),
    ).toMatchObject({
      ok: false,
      error: { code: "INVALID_INPUT" },
    });
  });

  it("fails closed on local-header data descriptor flag 0x0008 with zero compressedSize", () => {
    const local = buildLocalEntry("stream.txt", Buffer.alloc(0), 8, 10, 0x0008);
    const res = parseZipBuffer(local);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INVALID_INPUT");
    }
  });

  it("returns ok([]) for non-ZIP buffers", () => {
    const res = parseZipBuffer(Buffer.from("plain text content"));
    expect(res).toEqual({ ok: true, value: [] });
  });

  it("maps non-AppException Error and non-Error throws to INVALID_INPUT", () => {
    vi.spyOn(Buffer, "isBuffer").mockImplementationOnce(() => {
      throw new Error("Boom");
    });
    expect(parseZipBuffer(Buffer.alloc(4))).toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Boom" },
    });

    vi.spyOn(Buffer, "isBuffer").mockImplementationOnce(() => {
      throw "string-boom";
    });
    expect(parseZipBuffer(Buffer.alloc(4))).toEqual({
      ok: false,
      error: { code: "INVALID_INPUT", message: "Failed to parse ZIP buffer" },
    });
  });
});
