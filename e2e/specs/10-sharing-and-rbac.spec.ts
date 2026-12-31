import { expect, test } from "../fixtures/test";

test("shares a project with a viewer but not an unrelated account", async ({
  ownerPage: page,
  actors,
  openActor,
}) => {
  await page.goto("/projects/new");
  await page
    .getByRole("textbox", { name: "Project Name" })
    .fill("QA shared project");
  await page
    .getByRole("tabpanel", { name: "Settings" })
    .getByRole("button", { name: "Create Project", exact: true })
    .click();
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+/);
  const projectPath = new URL(page.url()).pathname;
  await page.getByRole("tab", { name: "Sharing", exact: true }).click();
  await page
    .getByRole("textbox", { name: "User email" })
    .fill(actors.recipient.email);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    page.getByText(actors.recipient.email, { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Danger Zone" })).toBeVisible();

  const viewer = await openActor("recipient");
  await viewer.goto(`${projectPath}?tab=danger`);
  await expect(
    viewer.getByRole("heading", { name: "QA shared project", exact: true }),
  ).toBeVisible();
  await expect(
    viewer.getByRole("tab", { name: "Chats", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(viewer.getByRole("tab", { name: "Danger Zone" })).toHaveCount(0);
  await expect(
    viewer.getByRole("tab", { name: "Sharing", exact: true }),
  ).toHaveCount(0);

  const role = page.getByRole("combobox", {
    name: `Role for ${actors.recipient.email}`,
  });
  await role.click();
  await page.getByRole("option", { name: "Editor", exact: true }).click();
  await expect(role).toHaveText("Editor");
  await expect(async () => {
    await viewer.reload();
    await expect(
      viewer.getByRole("tab", { name: "Settings", exact: true }),
    ).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(viewer.getByRole("tab", { name: "Danger Zone" })).toHaveCount(0);

  const unrelated = await openActor("unrelated");
  await unrelated.goto(projectPath);
  await expect(
    unrelated.getByText("Project not found", { exact: true }),
  ).toBeVisible();
});
