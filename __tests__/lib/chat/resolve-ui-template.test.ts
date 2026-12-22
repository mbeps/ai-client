import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockUpdate, mockLog } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockUpdate: vi.fn(),
  mockLog: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/drizzle/db", () => ({
  db: {
    select: mockSelect,
    update: mockUpdate,
  },
}));

vi.mock("@/lib/logger", () => ({
  getLogger: vi.fn(() => mockLog),
  logger: mockLog,
}));

import {
  findEnabledUiTemplate,
  touchUiTemplatesLastUsed,
} from "@/lib/chat/resolve-ui-template";

describe("resolve-ui-template", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("findEnabledUiTemplate returns null for blank slug without querying DB", async () => {
    expect(await findEnabledUiTemplate("u1", "   ")).toBeNull();
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("findEnabledUiTemplate returns matched row or null", async () => {
    const row = {
      id: "tpl-1",
      name: "email-draft",
      description: "Draft email",
      spec: '{"root":"a","elements":{"a":{"type":"Card","props":{}}}}',
      defaultState: {},
    };
    const limitMock = vi
      .fn()
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce([]);
    mockSelect.mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: limitMock }),
      }),
    });

    expect(await findEnabledUiTemplate("u1", " Email-Draft ")).toEqual(row);
    expect(await findEnabledUiTemplate("u1", "missing")).toBeNull();
  });

  it("touchUiTemplatesLastUsed skips empty ids, updates rows, and logs warning on error", async () => {
    await touchUiTemplatesLastUsed("u1", []);
    expect(mockUpdate).not.toHaveBeenCalled();

    mockUpdate.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined),
      }),
    });
    await touchUiTemplatesLastUsed("u1", ["tpl-1"]);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockLog.warn).not.toHaveBeenCalled();

    mockUpdate.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockRejectedValue(new Error("db write fail")),
      }),
    });
    await touchUiTemplatesLastUsed("u1", ["tpl-1"]);
    expect(mockLog.warn).toHaveBeenCalledTimes(1);

    mockUpdate.mockReturnValueOnce({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockRejectedValue("plain string error"),
      }),
    });
    await touchUiTemplatesLastUsed("u1", ["tpl-1"]);
    expect(mockLog.warn).toHaveBeenCalledTimes(2);
  });
});
