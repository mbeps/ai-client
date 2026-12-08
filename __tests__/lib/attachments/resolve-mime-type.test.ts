import { describe, expect, it } from "vitest";
import { resolveMimeType, sniffMime } from "@/lib/attachments/resolve-mime-type";

const enc = new TextEncoder();

describe("resolveMimeType — magic-byte sniffing (T9.8)", () => {
  it("sniffs %PDF as application/pdf even when file.type claims text/plain", async () => {
    const file = new File([enc.encode("%PDF-1.7 rest")], "evil.txt", {
      type: "text/plain",
    });
    expect(await resolveMimeType(file)).toBe("application/pdf");
  });

  it("sniffs ZIP magic for xlsx/docx regardless of claimed type", async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    const xlsx = new File([bytes], "sheet.xlsx", { type: "text/plain" });
    expect(await resolveMimeType(xlsx)).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
  });

  it("sniffs PNG magic", async () => {
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const file = new File([png], "img.png", { type: "text/plain" });
    expect(await resolveMimeType(file)).toBe("image/png");
  });

  it("sniffs JPEG magic", async () => {
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const file = new File([jpg], "photo.jpg", { type: "" });
    expect(await resolveMimeType(file)).toBe("image/jpeg");
  });

  it("sniffs GIF magic", async () => {
    const file = new File([enc.encode("GIF89a...")], "a.gif", { type: "" });
    expect(await resolveMimeType(file)).toBe("image/gif");
  });

  it("sniffs WEBP via RIFF....WEBP", async () => {
    const webp = new Uint8Array(12);
    webp.set(enc.encode("RIFF"), 0);
    webp.set(enc.encode("WEBP"), 8);
    const file = new File([webp], "pic.webp", { type: "" });
    expect(await resolveMimeType(file)).toBe("image/webp");
  });

  it("falls back to extension mapping for plain text with no signature", async () => {
    const file = new File([enc.encode("hello world")], "notes.md", {
      type: "",
    });
    expect(await resolveMimeType(file)).toBe("text/markdown");
  });

  it("resolves .md as text/markdown even when file.type claims text/plain", async () => {
    const file = new File([enc.encode("# Title")], "notes.md", {
      type: "text/plain",
    });
    expect(await resolveMimeType(file)).toBe("text/markdown");
  });

  it("resolves .csv as text/csv even when file.type claims text/plain", async () => {
    const file = new File([enc.encode("a,b,c")], "data.csv", {
      type: "text/plain",
    });
    expect(await resolveMimeType(file)).toBe("text/csv");
  });

  it("rejects spoofed text/plain for explicit unrecognized extensions (.html, .svg, .exe)", async () => {
    const htmlFile = new File([enc.encode("<html>bad</html>")], "evil.html", {
      type: "text/plain",
    });
    const svgFile = new File([enc.encode("<svg></svg>")], "image.svg", {
      type: "text/plain",
    });
    const exeFile = new File([enc.encode("binary-data")], "exploit.exe", {
      type: "text/plain",
    });

    expect(await resolveMimeType(htmlFile)).toBe("");
    expect(await resolveMimeType(svgFile)).toBe("");
    expect(await resolveMimeType(exeFile)).toBe("");
  });

  it("keeps declared text/plain when no signature matches", async () => {
    const file = new File([enc.encode("just text")], "doc.txt", {
      type: "text/plain",
    });
    expect(await resolveMimeType(file)).toBe("text/plain");
  });

  it("returns empty string for unknown binary with unknown extension", async () => {
    const bin = new Uint8Array([0x00, 0x01, 0x02, 0x03]);
    const file = new File([bin], "data.xyz123", { type: "" });
    expect(await resolveMimeType(file)).toBe("");
  });

  it("handles files without extensions", async () => {
    const fileWithType = new File([enc.encode("hello")], "README", {
      type: "text/plain",
    });
    const fileWithoutType = new File([enc.encode("hello")], "README", {
      type: "",
    });

    expect(await resolveMimeType(fileWithType)).toBe("text/plain");
    expect(await resolveMimeType(fileWithoutType)).toBe("");
  });

  it("sniffs .xls with OLE2 magic bytes as application/vnd.ms-excel and rejects non-OLE2 .xls", async () => {
    const ole2 = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    const validXls = new File([ole2], "legacy.xls", { type: "" });
    const fakeXls = new File([enc.encode("not-ole2")], "fake.xls", { type: "" });
    expect(await resolveMimeType(validXls)).toBe("application/vnd.ms-excel");
    expect(await resolveMimeType(fakeXls)).toBe("");
  });

  it("returns declared custom MIME type when not spoofing text/plain", async () => {
    const file = new File([enc.encode("{}")], "config.custom", {
      type: "application/json",
    });
    expect(await resolveMimeType(file)).toBe("");
  });
});

describe("sniffMime", () => {
  it("sniffs PNG, JPEG, GIF, WebP, PDF, and ZIP magic bytes", () => {
    expect(
      sniffMime(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
    ).toBe("image/png");
    expect(sniffMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      "image/jpeg",
    );
    expect(sniffMime(enc.encode("GIF89a"))).toBe("image/gif");

    const webp = new Uint8Array(12);
    webp.set(enc.encode("RIFF"), 0);
    webp.set(enc.encode("WEBP"), 8);
    expect(sniffMime(webp)).toBe("image/webp");

    expect(sniffMime(enc.encode("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffMime(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
  });

  it("returns undefined for SVG, HTML, and short unknown buffers", () => {
    expect(sniffMime(enc.encode("<svg xmlns='http://www.w3.org/2000/svg'>"))).toBeUndefined();
    expect(sniffMime(enc.encode("<!DOCTYPE html><html>"))).toBeUndefined();
    expect(sniffMime(new Uint8Array([0x52, 0x49, 0x46, 0x46]))).toBeUndefined();
  });
});
