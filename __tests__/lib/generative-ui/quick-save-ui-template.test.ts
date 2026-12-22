import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODE } from "@/lib/error/error-code";
import { hashUiSpecFence } from "@/lib/generative-ui/template-utils";
import type { UiTemplateItem } from "@/types/ui-template/ui-template";

const { mockCreateUiTemplate, mockToastSuccess, mockToastError, mockToastInfo } =
  vi.hoisted(() => ({
    mockCreateUiTemplate: vi.fn(),
    mockToastSuccess: vi.fn(),
    mockToastError: vi.fn(),
    mockToastInfo: vi.fn(),
  }));

vi.mock("@/actions/ui-templates/ui-template-actions", () => ({
  createUiTemplate: mockCreateUiTemplate,
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
    info: mockToastInfo,
  },
}));

import { quickSaveUiTemplate } from "@/lib/generative-ui/quick-save-ui-template";

const VALID_SPEC = JSON.stringify({
  root: "card",
  state: { to: "alice@example.com" },
  elements: {
    card: { type: "Card", props: { title: "Email Draft" } },
  },
});

const SAVED_ITEM: UiTemplateItem = {
  id: "tpl-1",
  name: "email-draft",
  description: 'Reusable "Email Draft" UI layout (state: to (string))',
  spec: VALID_SPEC,
  defaultState: { to: "" },
  enabled: true,
  lastUsedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("quickSaveUiTemplate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows toast error and skips action for invalid spec or $use reference", async () => {
    expect(await quickSaveUiTemplate("invalid")).toBeNull();
    expect(await quickSaveUiTemplate('{"$use":"email-draft"}')).toBeNull();

    expect(mockCreateUiTemplate).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledTimes(2);
    expect(mockToastError).toHaveBeenCalledWith(
      "Unable to save invalid UI spec.",
    );
  });

  it("saves derived draft in 1 click and shows success toast", async () => {
    mockCreateUiTemplate.mockResolvedValueOnce({ ok: true, value: SAVED_ITEM });

    const result = await quickSaveUiTemplate(VALID_SPEC);

    expect(result).toEqual(SAVED_ITEM);
    expect(mockCreateUiTemplate).toHaveBeenCalledTimes(1);
    expect(mockCreateUiTemplate).toHaveBeenCalledWith({
      name: "email-draft",
      description: 'Reusable "Email Draft" UI layout (state: to (string))',
      spec: VALID_SPEC,
      defaultState: { to: "" },
      enabled: true,
    });
    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Saved template "email-draft"',
    );
  });

  it("retries once with short hash suffix on CONFLICT and succeeds", async () => {
    const shortHash = hashUiSpecFence(VALID_SPEC).replace(/^ui_/, "");
    const fallbackName = `email-draft-${shortHash}`;
    const fallbackItem = { ...SAVED_ITEM, name: fallbackName };

    mockCreateUiTemplate
      .mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.CONFLICT, message: "Already exists" },
      })
      .mockResolvedValueOnce({ ok: true, value: fallbackItem });

    const result = await quickSaveUiTemplate(VALID_SPEC);

    expect(result).toEqual(fallbackItem);
    expect(mockCreateUiTemplate).toHaveBeenCalledTimes(2);
    expect(mockCreateUiTemplate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ name: fallbackName }),
    );
    expect(mockToastSuccess).toHaveBeenCalledWith(
      `Saved template "${fallbackName}"`,
    );
  });

  it("shows info toast when retry with hash suffix also conflicts", async () => {
    const shortHash = hashUiSpecFence(VALID_SPEC).replace(/^ui_/, "");
    const fallbackName = `email-draft-${shortHash}`;

    mockCreateUiTemplate
      .mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.CONFLICT, message: "Already exists" },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.CONFLICT, message: "Already exists" },
      });

    const result = await quickSaveUiTemplate(VALID_SPEC);

    expect(result).toBeNull();
    expect(mockCreateUiTemplate).toHaveBeenCalledTimes(2);
    expect(mockToastInfo).toHaveBeenCalledWith(
      `Template already saved as "${fallbackName}"`,
    );
  });

  it("shows error toast on non-conflict failure from first or retry call", async () => {
    mockCreateUiTemplate.mockResolvedValueOnce({
      ok: false,
      error: { code: ERROR_CODE.INTERNAL, message: "Database unavailable" },
    });

    expect(await quickSaveUiTemplate(VALID_SPEC)).toBeNull();
    expect(mockCreateUiTemplate).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith("Database unavailable");

    vi.clearAllMocks();
    mockCreateUiTemplate
      .mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.CONFLICT, message: "Already exists" },
      })
      .mockResolvedValueOnce({
        ok: false,
        error: { code: ERROR_CODE.INTERNAL, message: "Retry failed" },
      });

    expect(await quickSaveUiTemplate(VALID_SPEC)).toBeNull();
    expect(mockCreateUiTemplate).toHaveBeenCalledTimes(2);
    expect(mockToastError).toHaveBeenCalledWith("Retry failed");
  });
});
