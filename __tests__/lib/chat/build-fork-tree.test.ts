import { describe, expect, it } from "vitest";
import {
  buildForkTree,
  countForksByMessageId,
} from "@/lib/chat/build-fork-tree";
import type { ChatForkNode } from "@/types/chat/chat-fork";

function makeNode(overrides: Partial<ChatForkNode> & { id: string }): ChatForkNode {
  return {
    title: `Chat ${overrides.id}`,
    projectId: null,
    agentId: null,
    forkedFromChatId: null,
    forkedFromMessageId: null,
    forkGroupId: "group-1",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("buildForkTree", () => {
  it("returns empty array for empty input", () => {
    expect(buildForkTree([])).toEqual([]);
  });

  it("builds a multi-level tree sorted by createdAt then id", () => {
    const root = makeNode({
      id: "root",
      createdAt: new Date("2026-01-01T10:00:00Z"),
    });
    const childB = makeNode({
      id: "child-b",
      forkedFromChatId: "root",
      forkedFromMessageId: "m1",
      createdAt: new Date("2026-01-01T11:00:00Z"),
    });
    const childA = makeNode({
      id: "child-a",
      forkedFromChatId: "root",
      forkedFromMessageId: "m1",
      createdAt: new Date("2026-01-01T11:00:00Z"),
    });
    const grandChild = makeNode({
      id: "grand",
      forkedFromChatId: "child-a",
      forkedFromMessageId: "m2",
      createdAt: new Date("2026-01-01T12:00:00Z"),
    });

    const tree = buildForkTree([grandChild, childB, childA, root]);
    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe("root");
    expect(tree[0].children.map((c) => c.id)).toEqual(["child-a", "child-b"]);
    expect(tree[0].children[0].children.map((c) => c.id)).toEqual(["grand"]);
  });

  it("promotes orphans whose parent was deleted to sibling roots", () => {
    const sib1 = makeNode({
      id: "sib-1",
      forkedFromChatId: "deleted-parent",
      createdAt: new Date("2026-01-01T10:00:00Z"),
    });
    const sib2 = makeNode({
      id: "sib-2",
      forkedFromChatId: null,
      createdAt: new Date("2026-01-01T11:00:00Z"),
    });

    const tree = buildForkTree([sib2, sib1]);
    expect(tree.map((n) => n.id)).toEqual(["sib-1", "sib-2"]);
  });

  it("handles cycles without dropping nodes", () => {
    const a = makeNode({
      id: "a",
      forkedFromChatId: "b",
      createdAt: new Date("2026-01-01T10:00:00Z"),
    });
    const b = makeNode({
      id: "b",
      forkedFromChatId: "a",
      createdAt: new Date("2026-01-01T11:00:00Z"),
    });

    const tree = buildForkTree([a, b]);
    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe("a");
    expect(tree[0].children.map((c) => c.id)).toEqual(["b"]);
  });

  it("handles self-referential node safely", () => {
    const self = makeNode({
      id: "self",
      forkedFromChatId: "self",
    });

    const tree = buildForkTree([self]);
    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe("self");
    expect(tree[0].children).toEqual([]);
  });

  it("handles a cycle with multiple disconnected nodes", () => {
    const a = makeNode({
      id: "a",
      forkedFromChatId: "b",
      createdAt: new Date("2026-01-01T10:00:00Z"),
    });
    const b = makeNode({
      id: "b",
      forkedFromChatId: "a",
      createdAt: new Date("2026-01-01T11:00:00Z"),
    });
    const c = makeNode({
      id: "c",
      forkedFromChatId: "a",
      createdAt: new Date("2026-01-01T12:00:00Z"),
    });

    const tree = buildForkTree([a, b, c]);
    expect(tree).toHaveLength(1);
    expect(tree[0].id).toBe("a");
    expect(tree[0].children.map((n) => n.id)).toEqual(["b", "c"]);
  });
});

describe("countForksByMessageId", () => {
  it("counts only direct children of parentChatId with non-null forkedFromMessageId", () => {
    const nodes: ChatForkNode[] = [
      makeNode({ id: "parent" }),
      makeNode({
        id: "child-1",
        forkedFromChatId: "parent",
        forkedFromMessageId: "msg-1",
      }),
      makeNode({
        id: "child-2",
        forkedFromChatId: "parent",
        forkedFromMessageId: "msg-1",
      }),
      makeNode({
        id: "child-3",
        forkedFromChatId: "parent",
        forkedFromMessageId: "msg-2",
      }),
      makeNode({
        id: "child-no-msg",
        forkedFromChatId: "parent",
        forkedFromMessageId: null,
      }),
      makeNode({
        id: "grandchild",
        forkedFromChatId: "child-1",
        forkedFromMessageId: "msg-1",
      }),
    ];

    const counts = countForksByMessageId(nodes, "parent");
    expect(counts.get("msg-1")).toBe(2);
    expect(counts.get("msg-2")).toBe(1);
    expect(counts.size).toBe(2);
  });
});
