import { expect, scriptReply, test } from "../fixtures/test";

test("finds a new project through workspace search", async ({
  ownerPage: page,
}) => {
  const name = "QA searchable project";
  await page.goto("/projects/new");
  await page.getByRole("textbox", { name: "Project Name" }).fill(name);
  await page
    .getByRole("tabpanel", { name: "Settings" })
    .getByRole("button", { name: "Create Project", exact: true })
    .click();
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+/);
  const projectPath = new URL(page.url()).pathname;
  await page.goto("/search");
  await page.getByPlaceholder("Search everything...").fill(name);
  await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute(
    "href",
    projectPath,
  );
});

test("persists the streamed translation through Inngest after reload", async ({
  ownerPage: page,
}) => {
  const translated = "Bonjour, monde.";
  await scriptReply({ text: translated });
  await page.goto("/translation");
  await page
    .getByPlaceholder("Type or paste text to translate...")
    .fill("Hello, world.");
  await page.getByRole("button", { name: "Translate", exact: true }).click();
  await expect(page.getByPlaceholder("Translation...")).toHaveValue(
    translated,
    { timeout: 30_000 },
  );
  await page.reload();
  await expect(page.getByPlaceholder("Translation...")).toHaveValue(translated);
});
