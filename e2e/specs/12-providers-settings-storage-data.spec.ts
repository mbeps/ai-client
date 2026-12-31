import { readFile } from "node:fs/promises";
import { expect, test } from "../fixtures/test";

test("checks the mock provider and loads the storage dashboard with real data", async ({
  ownerPage: page,
}) => {
  await page.goto("/settings/providers");
  await page.getByRole("button", { name: "Provider actions" }).click();
  await expect(page.getByText("QA Mock", { exact: true })).toBeVisible();
  await page
    .getByRole("menuitem", { name: "Test Connection", exact: true })
    .click();
  await expect(
    page.getByText("Connection successful", { exact: true }),
  ).toBeVisible();
  await page.goto("/settings/storage");
  await expect(
    page.getByText("Total Storage Used", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/failed to load storage/i)).toHaveCount(0);
});

test("saves an app preference and reloads the server-backed value", async ({
  ownerPage: page,
}) => {
  await page.goto("/settings/app");
  await page.getByRole("tab", { name: "Auto-Approve", exact: true }).click();
  const setting = page.getByRole("switch", {
    name: "Auto-approve by default for all chats",
  });
  await expect(setting).not.toBeChecked();
  await setting.click();
  await expect(
    page.getByText("Auto-approve enabled by default for all chats", {
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  await expect(setting).toBeChecked();
});

test("imports a workspace export into a separate account", async ({
  ownerPage: page,
  openActor,
}) => {
  await page.goto("/settings/data");
  const downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Export Selected (JSON)", exact: true })
    .click();
  const download = await downloadPromise;
  const path = await download.path();
  const recipient = await openActor("recipient");
  await recipient.goto("/settings/data");
  await recipient.getByRole("tab", { name: "Import", exact: true }).click();
  await recipient.locator('input[type="file"]').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: "application/json",
    buffer: await readFile(path),
  });
  await recipient
    .getByRole("button", { name: "Import Selected", exact: true })
    .click();
  await expect(recipient.getByText(/import complete/i).first()).toBeVisible();
  await recipient.goto("/settings/providers");
  await expect(recipient.getByText("QA Mock", { exact: true })).toBeVisible();
});
