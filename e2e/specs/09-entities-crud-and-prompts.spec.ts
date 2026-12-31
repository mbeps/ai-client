import { expect, test } from "../fixtures/test";

test("creates a project and persists edits after reload", async ({
  ownerPage: page,
}) => {
  await page.goto("/projects/new");
  await page.getByRole("textbox", { name: "Project Name" }).fill("QA project");
  await page
    .getByRole("tabpanel", { name: "Settings" })
    .getByRole("button", { name: "Create Project", exact: true })
    .click();
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+/);
  await page.getByRole("tab", { name: "Settings", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Project Name" })
    .fill("QA project renamed");
  await page.getByRole("button", { name: "Save Details" }).click();
  await expect(
    page.getByText("QA project renamed", { exact: true }).first(),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Project Name" })).toHaveValue(
    "QA project renamed",
  );
});

test("persists Rich Text typed immediately before creating a prompt", async ({
  ownerPage: page,
}) => {
  const text = "Persist this BlockNote content without switching editors.";
  await page.goto("/settings/prompts/new");
  await page
    .getByRole("textbox", { name: "Title", exact: true })
    .fill("QA rich text prompt");
  await page.getByPlaceholder("brief", { exact: true }).fill("qa-rich");
  await page
    .getByRole("tabpanel", { name: "Rich Text" })
    .getByRole("textbox")
    .pressSequentially(text);
  await page
    .getByRole("button", { name: "Create Prompt", exact: true })
    .click();
  await expect(page).toHaveURL(/\/settings\/prompts$/);
  await page.reload();
  await expect(
    page.getByRole("link", { name: /QA rich text prompt/ }),
  ).toContainText(text);
});

test("creates, edits, and deletes a global memory", async ({
  ownerPage: page,
}) => {
  await page.goto("/settings/memory");
  await page.getByRole("button", { name: "Add Memory", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Memory details" })
    .fill("QA prefers compact answers.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("QA prefers compact answers.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit memory", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Memory details" })
    .fill("QA prefers concise examples.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("QA prefers concise examples.", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("QA prefers concise examples.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Delete memory", exact: true })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(
    page.getByText("QA prefers concise examples.", { exact: true }),
  ).toBeHidden();
});

test("creates a manual skill and reloads its metadata", async ({
  ownerPage: page,
}) => {
  await page.goto("/settings/skills/new");
  await page
    .getByRole("textbox", { name: "Display Name" })
    .fill("QA summary skill");
  await page.getByPlaceholder("clean-code", { exact: true }).fill("qa-summary");
  await page
    .getByRole("textbox", { name: "Description", exact: true })
    .fill("Summarize the fixture text.");
  await page.getByRole("tab", { name: "Raw Text", exact: true }).click();
  await page
    .getByRole("tabpanel", { name: "Raw Text" })
    .getByRole("textbox")
    .fill("# QA skill\n\nSummarize in one sentence.");
  await page.getByRole("button", { name: "Create Skill", exact: true }).click();
  await page.waitForURL(/\/settings\/skills(?:\/[\da-f-]+)?$/);
  await page.goto("/settings/skills");
  await expect(
    page.getByText("QA summary skill", { exact: true }),
  ).toBeVisible();
});

test("imports a ZIP skill bundle and reads its saved metadata", async ({
  ownerPage: page,
}) => {
  await page.goto("/settings/skills/new");
  await page.getByRole("tab", { name: "Upload Package", exact: true }).click();
  await page
    .locator('input[type="file"]')
    .setInputFiles("e2e/fixtures/qa-skill.zip");
  await page.getByRole("button", { name: "Import Skill", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/skills$/);
  await page.reload();
  await expect(
    page.getByText("Exercise the local skill importer.", { exact: true }),
  ).toBeVisible();
});
