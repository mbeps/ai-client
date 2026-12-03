import { describe, expect, it } from "vitest";
import {
  buildToolApproval,
  DEFAULT_AUTO_APPROVED_INTERNAL_TOOLS,
  INTERNAL_TOOL_NAMES,
  isInternalToolBlocked,
  parseInternalToolApprovals,
  resolveInternalToolApproval,
} from "@/config/tool-approval";

describe("tool approval policy", () => {
  describe("DEFAULT_AUTO_APPROVED_INTERNAL_TOOLS & INTERNAL_TOOL_NAMES", () => {
    it("includes expected auto-approved internal tools and scratchpad tools", () => {
      const expectedAuto = [
        "manage_artifact",
        "save_memory",
        "search_knowledge_base",
        "get_file_url",
        "load_skill",
        "app_help",
        "search_app_tools",
        "inspect_workspace",
        "delegate_task",
        "scratchpad_write",
        "scratchpad_read",
        "scratchpad_list",
        "manage_memory",
      ];

      for (const name of expectedAuto) {
        expect(DEFAULT_AUTO_APPROVED_INTERNAL_TOOLS.has(name)).toBe(true);
        expect(INTERNAL_TOOL_NAMES.has(name)).toBe(true);
      }
    });

    it("includes gated manage_* tools in INTERNAL_TOOL_NAMES but not auto-approved", () => {
      const gated = [
        "manage_skill",
        "manage_project",
        "manage_agent",
        "manage_prompt",
        "manage_workflow",
      ];

      for (const name of gated) {
        expect(DEFAULT_AUTO_APPROVED_INTERNAL_TOOLS.has(name)).toBe(false);
        expect(INTERNAL_TOOL_NAMES.has(name)).toBe(true);
      }
    });
  });

  describe("parseInternalToolApprovals", () => {
    it("returns an empty map for null, undefined, or empty string", () => {
      expect(parseInternalToolApprovals(null)).toEqual({});
      expect(parseInternalToolApprovals(undefined)).toEqual({});
      expect(parseInternalToolApprovals("")).toEqual({});
    });

    it("returns an empty map for malformed JSON or non-object JSON", () => {
      expect(parseInternalToolApprovals("{bad json")).toEqual({});
      expect(parseInternalToolApprovals("null")).toEqual({});
      expect(parseInternalToolApprovals('["ask"]')).toEqual({});
      expect(parseInternalToolApprovals('"ask"')).toEqual({});
    });

    it("keeps only valid 'ask', 'auto', and 'block' entries", () => {
      const raw = JSON.stringify({
        create_skill: "auto",
        save_memory: "ask",
        delete_skill_file: "block",
        invalid_mode: "always",
        numeric: 123,
      });

      expect(parseInternalToolApprovals(raw)).toEqual({
        create_skill: "auto",
        save_memory: "ask",
        delete_skill_file: "block",
      });
    });
  });

  describe("resolveInternalToolApproval", () => {
    it("falls back to default policy when no override is present", () => {
      expect(resolveInternalToolApproval("save_memory")).toBe("auto");
      expect(resolveInternalToolApproval("create_skill")).toBe("ask");
      expect(resolveInternalToolApproval("unknown_tool")).toBe("ask");
    });

    it("applies valid per-user overrides including block", () => {
      const overrides = {
        create_skill: "auto" as const,
        save_memory: "ask" as const,
        delete_skill_file: "block" as const,
      };
      expect(resolveInternalToolApproval("create_skill", overrides)).toBe(
        "auto",
      );
      expect(resolveInternalToolApproval("save_memory", overrides)).toBe("ask");
      expect(resolveInternalToolApproval("delete_skill_file", overrides)).toBe(
        "block",
      );
    });

    it("resolves manage_memory alias from save_memory override", () => {
      expect(
        resolveInternalToolApproval("manage_memory", { save_memory: "ask" }),
      ).toBe("ask");
      expect(
        resolveInternalToolApproval("manage_memory", { save_memory: "block" }),
      ).toBe("block");
      expect(
        resolveInternalToolApproval("manage_memory", { manage_memory: "ask" }),
      ).toBe("ask");
    });
  });

  describe("isInternalToolBlocked", () => {
    it("returns true when tool or manage_memory alias is blocked", () => {
      expect(isInternalToolBlocked("save_memory", { save_memory: "block" })).toBe(
        true,
      );
      expect(
        isInternalToolBlocked("manage_memory", { save_memory: "block" }),
      ).toBe(true);
      expect(isInternalToolBlocked("save_memory", { save_memory: "auto" })).toBe(
        false,
      );
      expect(isInternalToolBlocked("create_skill")).toBe(false);
    });
  });

  describe("buildToolApproval", () => {
    const sampleTools = [
      "manage_artifact",
      "save_memory",
      "search_knowledge_base",
      "get_file_url",
      "load_skill",
      "app_help",
      "search_app_tools",
      "inspect_workspace",
      "delegate_task",
      "scratchpad_write",
      "scratchpad_read",
      "scratchpad_list",
      "manage_skill",
      "manage_project",
      "manage_agent",
      "manage_prompt",
      "manage_workflow",
      "unknown_mcp_tool",
    ];

    it("auto-approves read/utility internal tools and gates manage_* and unknown MCP tools in 'ask' mode", () => {
      const result = buildToolApproval(sampleTools, "ask");

      expect(result).toEqual({
        manage_artifact: "not-applicable",
        save_memory: "not-applicable",
        search_knowledge_base: "not-applicable",
        get_file_url: "not-applicable",
        load_skill: "not-applicable",
        app_help: "not-applicable",
        search_app_tools: "not-applicable",
        inspect_workspace: "not-applicable",
        delegate_task: "not-applicable",
        scratchpad_write: "not-applicable",
        scratchpad_read: "not-applicable",
        scratchpad_list: "not-applicable",
        manage_skill: "user-approval",
        manage_project: "user-approval",
        manage_agent: "user-approval",
        manage_prompt: "user-approval",
        manage_workflow: "user-approval",
        unknown_mcp_tool: "user-approval",
      });
    });

    it("marks every tool as 'not-applicable' in 'auto' mode", () => {
      const result = buildToolApproval(sampleTools, "auto");

      for (const name of sampleTools) {
        expect(result[name]).toBe("not-applicable");
      }
    });

    it("respects per-user internalToolOverrides in 'ask' mode", () => {
      const result = buildToolApproval(
        ["manage_skill", "manage_project", "save_memory"],
        "ask",
        {
          internalToolOverrides: {
            manage_skill: "auto",
            manage_project: "block",
            save_memory: "ask",
          },
        },
      );

      expect(result).toEqual({
        manage_skill: "not-applicable",
        manage_project: "user-approval",
        save_memory: "user-approval",
      });
    });

    it("isolates MCP tool auto-approvals by serverId using raw tool names", () => {
      const result = buildToolApproval(
        ["search", "search_2", "delete_repo", "wildcard_tool"],
        "ask",
        {
          toolServerIdMap: {
            search: "server-a",
            search_2: "server-b",
            delete_repo: "server-a",
            wildcard_tool: "server-c",
          },
          toolRawNameMap: {
            search: "search",
            search_2: "search",
            delete_repo: "delete_repo",
            wildcard_tool: "wildcard_tool",
          },
          autoApprovedMcpToolsByServer: {
            "server-a": ["search"],
            "server-b": [],
            "server-c": ["*"],
          },
        },
      );

      expect(result).toEqual({
        search: "not-applicable",
        search_2: "user-approval",
        delete_repo: "user-approval",
        wildcard_tool: "not-applicable",
      });
    });

    it("auto-approves by runtime name when toolRawNameMap omits an entry", () => {
      const result = buildToolApproval(["fetch_docs"], "ask", {
        toolServerIdMap: { fetch_docs: "server-a" },
        autoApprovedMcpToolsByServer: { "server-a": ["fetch_docs"] },
      });

      expect(result).toEqual({ fetch_docs: "not-applicable" });
    });

    it("fails closed to 'user-approval' when serverId is missing or server is absent from allowlist", () => {
      const result = buildToolApproval(["orphan_tool", "unlisted_tool"], "ask", {
        toolServerIdMap: { unlisted_tool: "server-missing" },
        autoApprovedMcpToolsByServer: {},
      });

      expect(result).toEqual({
        orphan_tool: "user-approval",
        unlisted_tool: "user-approval",
      });
    });

    it("fails closed to 'user-approval' for blocked internal and MCP tools even in 'auto' mode", () => {
      const result = buildToolApproval(
        ["save_memory", "manage_artifact", "search", "fetch"],
        "auto",
        {
          internalToolOverrides: {
            save_memory: "block",
          },
          toolServerIdMap: {
            search: "server-a",
            fetch: "server-a",
          },
          toolRawNameMap: {
            search: "search",
            fetch: "fetch",
          },
          blockedMcpToolsByServer: {
            "server-a": ["search"],
          },
          autoApprovedMcpToolsByServer: {
            "server-a": ["search", "fetch"],
          },
        },
      );

      expect(result).toEqual({
        save_memory: "user-approval",
        manage_artifact: "not-applicable",
        search: "user-approval",
        fetch: "not-applicable",
      });
    });

    it("routes MCP tools colliding with internal tool names through the MCP approval path", () => {
      const result = buildToolApproval(
        ["save_memory", "search_knowledge_base", "manage_artifact"],
        "ask",
        {
          toolServerIdMap: {
            save_memory: "srv-mcp-1",
            search_knowledge_base: "srv-mcp-2",
          },
          autoApprovedMcpToolsByServer: {
            "srv-mcp-2": ["search_knowledge_base"],
          },
        },
      );

      expect(result).toEqual({
        save_memory: "user-approval",
        search_knowledge_base: "not-applicable",
        manage_artifact: "not-applicable",
      });
    });
  });
});
