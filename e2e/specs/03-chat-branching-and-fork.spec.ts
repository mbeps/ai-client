import { expect, scriptReply, test } from "../fixtures/test";

test("persists an edited branch and forks it without changing the source", async ({
  ownerPage: page,
}) => {
  await scriptReply({ text: "Reply on the original branch." });
  await page.goto("/");
  await page
    .getByRole("textbox")
    .filter({ visible: true })
    .fill("Original prompt");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("Reply on the original branch.", { exact: true }),
  ).toBeVisible();

  await scriptReply({ text: "Reply on the edited branch." });
  await page.getByRole("button", { name: "Edit message" }).click();
  await page
    .getByRole("textbox")
    .filter({ hasText: "Original prompt" })
    .fill("Edited prompt");
  await page.getByRole("button", { name: "Save & Submit" }).click();
  await expect(
    page.getByText("Reply on the edited branch.", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("Reply on the edited branch.", { exact: true }),
  ).toBeVisible();

  await scriptReply({ text: "Regenerated branch reply." });
  await page.getByRole("button", { name: "Regenerate response" }).click();
  await expect(
    page.getByText("Regenerated branch reply.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Previous response version" }).click();
  await expect(
    page.getByText("Reply on the edited branch.", { exact: true }),
  ).toBeVisible();

  const originalURL = page.url();
  await page.getByRole("button", { name: "Fork from here" }).first().click();
  await expect(page).not.toHaveURL(originalURL);
  await expect(
    page.getByText("Forked from", { exact: true }).first(),
  ).toBeVisible();
  await page.goto(originalURL);
  await expect(
    page.getByText("Reply on the edited branch.", { exact: true }),
  ).toBeVisible();
});
