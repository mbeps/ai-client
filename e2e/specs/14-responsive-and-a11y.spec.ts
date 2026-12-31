import { expect, test } from "../fixtures/test";

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`Subagents dialog restores focus at ${viewport.width}px`, async ({
    ownerPage: page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page
      .getByRole("button", { name: "Attach files, tools & more" })
      .click();
    await page.getByRole("button", { name: /^Subagents/ }).click();
    await page.getByRole("switch", { name: "Toggle subagents" }).check();
    await page.getByRole("button", { name: "Dismiss" }).click();
    if (viewport.width < 768) {
      await expect(
        page.getByRole("dialog", { name: /subagents/i }),
      ).toBeHidden();
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("button", { name: "Upload File" }),
      ).toBeHidden();
    }
    const trigger = page.getByRole("button", { name: "Manage subagents" });
    await expect(trigger).toBeVisible();
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: /subagents/i });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Dismiss" }).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

test("keeps Subagents open across the desktop breakpoint", async ({
  ownerPage: page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Attach files, tools & more" })
    .click();
  await page.getByRole("button", { name: /^Subagents/ }).click();
  const dialog = page.getByRole("dialog", { name: /subagents/i });
  await dialog.getByRole("switch", { name: "Toggle subagents" }).check();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    dialog.getByRole("switch", { name: "Toggle subagents" }),
  ).toBeChecked();
  await dialog.getByRole("button", { name: "Dismiss" }).click();
  await expect(dialog).toBeHidden();
});
