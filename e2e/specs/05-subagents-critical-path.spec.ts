import { expect, mockRequests, scriptReply, test } from "../fixtures/test";

test("retains a selected worker and dispatches a separate model request", async ({
  ownerPage: page,
}) => {
  const workerName = "QA dispatch worker";
  await page.goto("/agents/new");
  await page.getByRole("textbox", { name: "Agent Name" }).fill(workerName);
  await page
    .getByRole("tabpanel", { name: "Details & Model" })
    .getByRole("button", { name: "Create Agent", exact: true })
    .click();
  await expect(page).toHaveURL(/\/agents\/[\da-f-]+$/);
  const workerId = new URL(page.url()).pathname.split("/").pop();
  await page.goto("/");
  await page
    .getByRole("button", { name: "Attach files, tools & more" })
    .click();
  await page.getByRole("button", { name: /^Subagents/ }).click();
  await page.getByRole("switch", { name: "Toggle subagents" }).check();
  const worker = page.getByRole("checkbox", {
    name: workerName,
    exact: true,
  });
  const customGroup = page.getByRole("button", { name: /Custom Agents/ });
  await customGroup.click();
  await page
    .getByRole("checkbox", { name: "Select all Built-in Agents" })
    .uncheck();
  await worker.check();
  await page.getByRole("button", { name: "Dismiss" }).click();
  await page.getByRole("button", { name: "Manage subagents" }).click();
  await customGroup.click();
  await expect(worker).toBeChecked();
  await page.getByRole("button", { name: "Dismiss" }).click();

  await scriptReply({
    tool: {
      id: "call_qa_delegate",
      name: "delegate_task",
      arguments: JSON.stringify({
        agent: workerId,
        taskBrief: "Verify the COBALT-921 fixture.",
      }),
    },
  });
  await scriptReply({ text: "Worker confirmed COBALT-921." });
  await scriptReply({ text: "Delegation finished." });
  await page
    .getByRole("textbox", { name: "Chat message" })
    .fill("Delegate this fixture check");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect
    .poll(async () => JSON.stringify(await mockRequests()), { timeout: 15_000 })
    .toContain("Verify the COBALT-921 fixture.");
  await expect.poll(mockRequests).toHaveLength(3);
  await expect(
    page.getByText("Delegation finished.", { exact: true }),
  ).toBeVisible();
});
