import { describe, expect, it } from "vitest";
import {
  appendSlugHashSuffix,
  deriveUiTemplateDraft,
  expandTemplateSpec,
  extractStateKeySummary,
  formatUiTemplateCatalog,
  hashUiSpecFence,
  mergeTemplateState,
  parseTemplateRef,
  sanitizeUiStateRecord,
} from "@/lib/generative-ui/template-utils";

const VALID_SPEC = JSON.stringify({
  root: "card",
  elements: {
    card: { type: "Card", props: { title: "Draft" } },
  },
});

describe("parseTemplateRef", () => {
  it("parses valid $use reference and strips prototype keys from state", () => {
    const raw =
      '{"$use":"email-draft","state":{"to":"a@b.com","__proto__":{"bad":1},"constructor":"x"}}';
    const result = parseTemplateRef(raw);
    expect(result).toEqual({
      slug: "email-draft",
      state: { to: "a@b.com" },
    });
  });

  it("parses valid $use reference without state", () => {
    expect(parseTemplateRef('{"$use":"email-draft"}')).toEqual({
      slug: "email-draft",
      state: undefined,
    });
  });

  it("returns null for non-JSON, malformed JSON, normal specs, or invalid refs", () => {
    expect(parseTemplateRef("hello")).toBeNull();
    expect(parseTemplateRef("{invalid")).toBeNull();
    expect(parseTemplateRef(VALID_SPEC)).toBeNull();
    expect(parseTemplateRef('{"$use":123}')).toBeNull();
  });
});

describe("hashUiSpecFence", () => {
  it("produces deterministic digest ignoring surrounding whitespace", () => {
    const a = hashUiSpecFence('  {"$use":"email-draft"}  ');
    const b = hashUiSpecFence('{"$use":"email-draft"}');
    expect(a).toBe(b);
    expect(a).toMatch(/^ui_[0-9a-f]{8}$/);
    expect(a).not.toBe(hashUiSpecFence('{"$use":"other"}'));
  });
});

describe("mergeTemplateState", () => {
  it("restricts overrides to declared defaultState keys when declared", () => {
    const merged = mergeTemplateState(
      { to: "", subject: "Default" },
      JSON.parse(
        '{"to":"user@example.com","extra":"ignored","__proto__":{"evil":true}}',
      ),
    );
    expect(merged).toEqual({ to: "user@example.com", subject: "Default" });
    expect(({} as { evil?: boolean }).evil).toBeUndefined();
  });

  it("accepts own safe override keys when defaultState is empty", () => {
    const merged = mergeTemplateState({}, { subject: "Hello" });
    expect(merged).toEqual({ subject: "Hello" });
  });

  it("recursively strips forbidden keys inside nested arrays and objects", () => {
    const raw = JSON.parse(
      '{"items":[{"name":"ok","__proto__":{"evil":true}},{"constructor":"bad","value":2}]}',
    );
    const cleaned = sanitizeUiStateRecord(raw);
    expect(cleaned).toEqual({
      items: [{ name: "ok" }, { value: 2 }],
    });
    expect(({} as { evil?: boolean }).evil).toBeUndefined();
  });

  it("returns sanitized defaults when overrideState is omitted", () => {
    expect(mergeTemplateState({ to: "x" })).toEqual({ to: "x" });
  });
});

describe("expandTemplateSpec", () => {
  it("rejects stored templates that contain $use references", () => {
    const res = expandTemplateSpec('{"$use":"other"}', {});
    expect(res.ok).toBe(false);
  });

  it("propagates parseGenerativeUISpec failures", () => {
    const res = expandTemplateSpec("", {});
    expect(res.ok).toBe(false);
  });

  it("attaches merged state when non-empty and leaves spec clean when empty", () => {
    const withState = expandTemplateSpec(
      VALID_SPEC,
      { to: "", subject: "" },
      { to: "a@b.com" },
    );
    expect(withState.ok).toBe(true);
    if (withState.ok) {
      expect(withState.spec.state).toEqual({ to: "a@b.com", subject: "" });
    }

    const withoutState = expandTemplateSpec(VALID_SPEC, {});
    expect(withoutState.ok).toBe(true);
    if (withoutState.ok) {
      expect(withoutState.spec.state).toBeUndefined();
    }
  });
});

describe("extractStateKeySummary", () => {
  it("describes primitive, array, null, and empty states", () => {
    expect(extractStateKeySummary({})).toBe("none");
    expect(
      extractStateKeySummary({ to: "", items: [], empty: null, ok: true }),
    ).toBe("to (string), items (array), empty (null), ok (boolean)");
  });
});

describe("formatUiTemplateCatalog", () => {
  it("returns empty string for empty list", () => {
    expect(formatUiTemplateCatalog([])).toBe("");
  });

  it("escapes XML chars and includes load_ui_template hint only when supportsTools", () => {
    const xmlNoTools = formatUiTemplateCatalog(
      [
        {
          name: "email<draft>",
          description: 'Use for "emails" & <notes>',
          defaultState: { to: "" },
        },
      ],
      false,
    );
    expect(xmlNoTools).toContain("email&lt;draft&gt;");
    expect(xmlNoTools).toContain("Use for \"emails\" &amp; &lt;notes&gt;");
    expect(xmlNoTools).not.toContain("load_ui_template");

    const xmlWithTools = formatUiTemplateCatalog(
      [
        {
          name: "email-draft",
          description: "Email composer",
          defaultState: { to: "" },
        },
      ],
      true,
    );
    expect(xmlWithTools).toContain("load_ui_template");
  });

  it("caps catalog at 25 items and 4,000 characters", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({
      name: `tpl-${i}`,
      description: "D".repeat(250),
      defaultState: { field: "" },
    }));
    const xml = formatUiTemplateCatalog(many, false);
    const count = (xml.match(/<template>/g) ?? []).length;
    expect(count).toBeLessThanOrEqual(25);
    expect(xml.length).toBeLessThan(4_600);

    const singleOversized = formatUiTemplateCatalog(
      [
        {
          name: "huge",
          description: "X".repeat(5_000),
          defaultState: {},
        },
      ],
      false,
    );
    expect(singleOversized).toBe("");
  });
});

describe("appendSlugHashSuffix", () => {
  it("appends 8-hex hash suffix within 64 chars and strips trailing hyphens", () => {
    expect(appendSlugHashSuffix("email-draft", "ui_1234abcd")).toBe(
      "email-draft-1234abcd",
    );
    expect(appendSlugHashSuffix("email-draft---", "ui_1234abcd")).toBe(
      "email-draft-1234abcd",
    );
    const longBase = `${"a".repeat(54)}-${"b".repeat(20)}`;
    const suffixed = appendSlugHashSuffix(longBase, "ui_deadbeef");
    expect(suffixed).toBe(`${"a".repeat(54)}-deadbeef`);
    expect(suffixed.length).toBeLessThanOrEqual(64);
    expect(suffixed).toMatch(/^[a-z0-9-]+$/);
  });

  it("returns ui-<hash> when base slug sanitizes to empty", () => {
    expect(appendSlugHashSuffix("---", "ui_00ff11aa")).toBe("ui-00ff11aa");
  });
});

describe("deriveUiTemplateDraft", () => {
  it("returns null for invalid specs and $use references", () => {
    expect(deriveUiTemplateDraft("")).toBeNull();
    expect(deriveUiTemplateDraft("not json")).toBeNull();
    expect(deriveUiTemplateDraft('{"$use":"email-draft"}')).toBeNull();
  });

  it("derives slug, description, and scrubbed defaultState from root title", () => {
    const raw = JSON.stringify({
      root: "card",
      state: {
        email: "secret@example.com",
        count: 42,
        active: true,
        items: ["a", "b"],
      },
      elements: {
        card: {
          type: "Card",
          props: { title: "Language Counts — 2026!" },
        },
      },
    });

    const draft = deriveUiTemplateDraft(raw);
    expect(draft).toEqual({
      name: "language-counts-2026",
      description:
        'Reusable "Language Counts — 2026!" UI layout (state: email (string), count (number), active (boolean), items (array))',
      defaultState: {
        email: "",
        count: 0,
        active: false,
        items: [],
      },
    });
  });

  it("falls back to direct child heading/label/caption in order when root has no title", () => {
    const raw = JSON.stringify({
      root: "stack",
      elements: {
        stack: {
          type: "Stack",
          props: {},
          children: ["missing", "plain", "childHeading"],
        },
        plain: {
          type: "Text",
          props: { content: "No title prop here" },
        },
        childHeading: {
          type: "Alert",
          props: { heading: "  Quarterly Summary  " },
        },
      },
    });

    const draft = deriveUiTemplateDraft(raw);
    expect(draft).toEqual({
      name: "quarterly-summary",
      description: 'Reusable "Quarterly Summary" UI layout',
      defaultState: {},
    });
  });

  it("uses hash fallback slug and up to 4 unique component types when no title exists", () => {
    const raw = JSON.stringify({
      root: "stack",
      state: { rows: [{ x: 1 }] },
      elements: {
        stack: {
          type: "Stack",
          props: {},
          children: ["c1", "c2", "c3", "c4", "c5"],
        },
        c1: { type: "Card", props: { title: "   " } },
        c2: { type: "Card", props: {} },
        c3: { type: "BarChart", props: {} },
        c4: { type: "Badge", props: {} },
        c5: { type: "Alert", props: {} },
      },
    });

    const draft = deriveUiTemplateDraft(raw);
    const expectedSlug = hashUiSpecFence(raw).replace("_", "-");
    expect(draft).toEqual({
      name: expectedSlug,
      description:
        "Reusable Stack, Card, BarChart, Badge UI layout (state: rows (array))",
      defaultState: { rows: [] },
    });
    expect(draft?.name).toMatch(/^ui-[0-9a-f]{8}$/);
  });

  it("falls back to hash slug when title is emoji or punctuation only and truncates long slugs cleanly", () => {
    const emojiRaw = JSON.stringify({
      root: "card",
      elements: { card: { type: "Card", props: { label: "🚀🔥✨" } } },
    });
    const emojiDraft = deriveUiTemplateDraft(emojiRaw);
    expect(emojiDraft?.name).toBe(hashUiSpecFence(emojiRaw).replace("_", "-"));

    const longTitle = `${"a".repeat(63)} bbb ${"c".repeat(280)}`;
    const longRaw = JSON.stringify({
      root: "card",
      elements: { card: { type: "Card", props: { caption: longTitle } } },
    });
    const longDraft = deriveUiTemplateDraft(longRaw);
    expect(longDraft).not.toBeNull();
    expect(longDraft?.name).toBe("a".repeat(63));
    expect(longDraft?.name.length).toBeLessThanOrEqual(64);
    expect(longDraft?.name.endsWith("-")).toBe(false);
    expect(longDraft?.description.length).toBeLessThanOrEqual(300);
  });
});
