import { describe, expect, it } from "vitest";
import { stripDeletedFileRefs } from "@/lib/chat/strip-deleted-file-refs";

describe("stripDeletedFileRefs", () => {
  it("returns unchanged when neither attachmentId nor url is provided", () => {
    const input = {
      metadata: JSON.stringify({ toolResults: [] }),
      content: "Hello world",
    };
    expect(stripDeletedFileRefs(input, {})).toEqual({
      metadata: input.metadata,
      content: input.content,
      metadataChanged: false,
      contentChanged: false,
    });
  });

  it("handles null or invalid metadata and null content", () => {
    expect(
      stripDeletedFileRefs(
        { metadata: "not-json", content: "" },
        { attachmentId: "att-1" },
      ),
    ).toEqual({
      metadata: "not-json",
      content: "",
      metadataChanged: false,
      contentChanged: false,
    });

    expect(
      stripDeletedFileRefs(
        { metadata: null, content: null },
        { url: "https://cdn.example.com/a.pdf" },
      ),
    ).toEqual({
      metadata: null,
      content: null,
      metadataChanged: false,
      contentChanged: false,
    });
  });

  it("preserves metadata when toolResults is absent or not an array", () => {
    const metadata = JSON.stringify({ model: "gpt-4o" });
    expect(
      stripDeletedFileRefs(
        { metadata, content: "ok" },
        { attachmentId: "att-1" },
      ),
    ).toEqual({
      metadata,
      content: "ok",
      metadataChanged: false,
      contentChanged: false,
    });
  });

  it("replaces matching attachmentId objects in toolResults while keeping toolCallId symmetry", () => {
    const metadata = JSON.stringify({
      toolCalls: [{ toolCallId: "tc-1", toolName: "gen_pdf", args: {} }],
      toolResults: [
        {
          toolCallId: "tc-1",
          toolName: "gen_pdf",
          serverName: "docs",
          result: {
            attachmentId: "att-1",
            s3Persisted: true,
            filename: "report.pdf",
          },
        },
        null,
        {
          toolCallId: "tc-2",
          toolName: "other",
          result: { ok: true },
        },
      ],
    });

    const res = stripDeletedFileRefs(
      { metadata, content: "Here is your report." },
      { attachmentId: "att-1" },
    );

    expect(res.metadataChanged).toBe(true);
    expect(res.contentChanged).toBe(false);
    const parsed = JSON.parse(res.metadata!);
    expect(parsed.toolResults).toHaveLength(3);
    expect(parsed.toolResults[0]).toEqual({
      toolCallId: "tc-1",
      toolName: "gen_pdf",
      serverName: "docs",
      result: { deleted: true, message: "File deleted by user" },
    });
    expect(parsed.toolResults[2]).toEqual({
      toolCallId: "tc-2",
      toolName: "other",
      result: { ok: true },
    });
  });

  it("strips matching URLs from nested objects, arrays, JSON strings, and MCP content", () => {
    const targetUrl = "https://cdn.example.com/files/report.pdf?sig=abc";
    const metadata = JSON.stringify({
      toolResults: [
        {
          toolCallId: "tc-1",
          toolName: "export",
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  download_url: "https://cdn.example.com/files/report.pdf?sig=xyz",
                  title: "report.pdf",
                }),
              },
              {
                type: "text",
                text: "See https://cdn.example.com/files/report.pdf?token=1 now",
              },
            ],
            files: [
              { url: "https://cdn.example.com/files/keep.pdf" },
              { fileUrl: "https://cdn.example.com/files/report.pdf" },
            ],
          },
        },
      ],
    });

    const res = stripDeletedFileRefs(
      { metadata, content: "" },
      { url: targetUrl },
    );

    expect(res.metadataChanged).toBe(true);
    const parsed = JSON.parse(res.metadata!);
    const resultObj = parsed.toolResults[0].result;
    expect(JSON.parse(resultObj.content[0].text)).toEqual({
      download_url: "[deleted]",
      title: "report.pdf",
    });
    expect(resultObj.content[1].text).toBe("See [deleted] now");
    expect(resultObj.files[0]).toEqual({
      url: "https://cdn.example.com/files/keep.pdf",
    });
    expect(resultObj.files[1]).toEqual({
      fileUrl: "[deleted]",
    });
  });

  it("handles nested attachmentId inside arrays and non-matching plain strings", () => {
    const metadata = JSON.stringify({
      toolResults: [
        {
          toolCallId: "tc-1",
          toolName: "batch",
          result: [
            { attachmentId: "att-1", filename: "a.png" },
            { attachmentId: "att-2", filename: "b.png" },
          ],
        },
        {
          toolCallId: "tc-2",
          toolName: "note",
          result: "plain string without url",
        },
      ],
    });

    const res = stripDeletedFileRefs(
      { metadata, content: "text" },
      { attachmentId: "att-1" },
    );
    expect(res.metadataChanged).toBe(true);
    const parsed = JSON.parse(res.metadata!);
    expect(parsed.toolResults[0].result[0]).toEqual({
      deleted: true,
      message: "File deleted by user",
    });
    expect(parsed.toolResults[0].result[1]).toEqual({
      attachmentId: "att-2",
      filename: "b.png",
    });
    expect(parsed.toolResults[1].result).toBe("plain string without url");
  });

  it("handles unparseable URL strings with query and hash in canonicalization fallback", () => {
    const res = stripDeletedFileRefs(
      {
        metadata: JSON.stringify({
          toolResults: [
            {
              toolCallId: "tc-1",
              toolName: "export",
              result: { url: "/relative/file.pdf?v=1", summary: "Keep me" },
            },
          ],
        }),
        content:
          "Link: [doc](/relative/file.pdf#page=2) and /relative/file.pdf?v=3",
      },
      { url: "/relative/file.pdf?v=9" },
    );

    expect(res.metadataChanged).toBe(true);
    expect(res.contentChanged).toBe(true);
    expect(JSON.parse(res.metadata!).toolResults[0].result).toEqual({
      url: "[deleted]",
      summary: "Keep me",
    });
    expect(res.content).toBe("Link: doc (deleted) and [deleted]");
  });

  it("replaces markdown links and bare URLs in content without altering other links", () => {
    const content =
      "Download [Report](https://cdn.example.com/report.pdf?sig=1) or https://cdn.example.com/report.pdf?sig=2. Keep [Other](https://cdn.example.com/other.pdf).";
    const res = stripDeletedFileRefs(
      { metadata: null, content },
      { url: "https://cdn.example.com/report.pdf?sig=999" },
    );

    expect(res.contentChanged).toBe(true);
    expect(res.content).toBe(
      "Download Report (deleted) or [deleted]. Keep [Other](https://cdn.example.com/other.pdf).",
    );
  });

  it("ignores data URLs when matching URLs in content and metadata", () => {
    const dataUrl = "data:image/png;base64,abc123";
    const res = stripDeletedFileRefs(
      { metadata: null, content: `Inline ${dataUrl}` },
      { url: dataUrl },
    );
    expect(res.contentChanged).toBe(false);
    expect(res.content).toBe(`Inline ${dataUrl}`);
  });

  it("handles null results, empty URLs, unchanged JSON strings, and primitive JSON strings", () => {
    const metadata = JSON.stringify({
      toolResults: [
        { toolCallId: "tc-1", toolName: "t", result: null },
        { toolCallId: "tc-2", toolName: "t", result: { url: "" } },
        {
          toolCallId: "tc-3",
          toolName: "t",
          result: JSON.stringify({ url: "https://cdn.example.com/keep.pdf" }),
        },
        { toolCallId: "tc-4", toolName: "t", result: "42" },
        {
          toolCallId: "tc-5",
          toolName: "t",
          result: { count: 1, nested: [{ ok: true }] },
        },
      ],
    });
    const res = stripDeletedFileRefs(
      {
        metadata,
        content: "Keep https://cdn.example.com/other.pdf untouched.",
      },
      { url: "https://cdn.example.com/report.pdf" },
    );
    expect(res.metadataChanged).toBe(false);
    expect(res.contentChanged).toBe(false);
  });
});
