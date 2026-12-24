import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProjectSettingsTab } from "@/components/project/project-settings-tab";

describe("ProjectSettingsTab", () => {
  it("renders memory and automatic memory saving switches and invokes handlers", async () => {
    const user = userEvent.setup();
    const onMemoryEnabledChange = vi.fn();
    const onAutoSaveMemoryChange = vi.fn();

    render(
      <ProjectSettingsTab
        name="Alpha"
        onNameChange={vi.fn()}
        description=""
        onDescriptionChange={vi.fn()}
        memoryEnabled={true}
        onMemoryEnabledChange={onMemoryEnabledChange}
        autoSaveMemory={true}
        onAutoSaveMemoryChange={onAutoSaveMemoryChange}
        onSave={vi.fn()}
      />,
    );

    const memorySwitch = screen.getByRole("switch", { name: /enable memory/i });
    const autoSaveSwitch = screen.getByRole("switch", {
      name: /automatic memory saving/i,
    });

    expect(memorySwitch).toBeChecked();
    expect(autoSaveSwitch).toBeChecked();
    expect(autoSaveSwitch).toBeEnabled();

    await user.click(memorySwitch);
    expect(onMemoryEnabledChange).toHaveBeenCalledWith(false);

    await user.click(autoSaveSwitch);
    expect(onAutoSaveMemoryChange).toHaveBeenCalledWith(false);
  });

  it("disables automatic memory saving switch when project memory is disabled", () => {
    render(
      <ProjectSettingsTab
        name="Alpha"
        onNameChange={vi.fn()}
        description=""
        onDescriptionChange={vi.fn()}
        memoryEnabled={false}
        onMemoryEnabledChange={vi.fn()}
        autoSaveMemory={true}
        onAutoSaveMemoryChange={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("switch", { name: /enable memory/i }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("switch", { name: /automatic memory saving/i }),
    ).toBeDisabled();
  });
});
