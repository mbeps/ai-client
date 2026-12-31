import { expect, mockRequests, scriptReply, test } from "../fixtures/test";

test("runs the default trigger and AI step through Inngest", async ({
  ownerPage: page,
}) => {
  await scriptReply({ text: "QA workflow completed its AI step." });
  await page.goto("/workflow-builder/new");
  await page.getByRole("tab", { name: "Settings", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Workflow Name" })
    .fill("QA manual workflow");
  await page.getByRole("button", { name: "Save Workflow" }).click();
  await expect(page).toHaveURL(/\/workflow-builder\/[\da-f-]+/);
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.getByRole("button", { name: "Start Run", exact: true }).click();
  await expect(page).toHaveURL(/\/workflow-builder\/[\da-f-]+\/[\da-f-]+/);
  await expect.poll(mockRequests, { timeout: 30_000 }).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        model: "e2e-chat",
        messages: expect.arrayContaining([
          expect.objectContaining({ role: "user" }),
        ]),
      }),
    ]),
  );
  await expect(page.getByText(/^completed$/i).first()).toBeVisible({
    timeout: 20_000,
  });
  await page.reload();
  await expect(page.getByText(/^completed$/i).first()).toBeVisible();
});
