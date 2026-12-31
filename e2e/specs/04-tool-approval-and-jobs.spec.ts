import { expect, mockRequests, scriptReply, test } from "../fixtures/test";

test("pauses for approval and resumes with the tool result", async ({
  ownerPage: page,
}) => {
  await scriptReply({
    tool: {
      id: "call_qa_help",
      name: "app_help",
      arguments: '{"topic":"workflows"}',
    },
  });
  await scriptReply({ text: "Workflow help was approved." });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Chat message" })
    .fill("How do workflows work?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("button", { name: "Approve", exact: true }),
  ).toBeVisible();
  await expect.poll(mockRequests).toHaveLength(1);
  await page.reload();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(
    page.getByText("Workflow help was approved.", { exact: true }),
  ).toBeVisible();
  await expect.poll(mockRequests).toEqual([
    expect.anything(),
    expect.objectContaining({
      messages: expect.arrayContaining([
        expect.objectContaining({ role: "tool", tool_call_id: "call_qa_help" }),
      ]),
    }),
  ]);
});

test("denies a pending tool from Running Jobs", async ({ ownerPage: page }) => {
  await scriptReply({
    tool: {
      id: "call_qa_deny",
      name: "app_help",
      arguments: '{"topic":"projects"}',
    },
  });
  await scriptReply({ text: "The tool was declined." });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Chat message" })
    .fill("Explain project settings");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("button", { name: "Deny", exact: true }),
  ).toBeVisible();
  const chatURL = page.url();
  await page.goto("/jobs");
  await expect(
    page.getByRole("heading", { name: "Running Jobs", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Deny", exact: true }).click();
  await expect(
    page.getByText("Tool execution denied", { exact: true }),
  ).toBeVisible();
  await expect(async () => {
    await page.goto(chatURL);
    await expect(
      page.getByText("The tool was declined.", { exact: true }),
    ).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
});
