import { expect, scriptReply, test } from "../fixtures/test";

test("renders a streamed Mermaid artifact in the Canvas", async ({
  ownerPage: page,
}) => {
  await scriptReply({
    tool: {
      id: "call_qa_diagram",
      name: "manage_artifact",
      arguments: JSON.stringify({
        type: "mermaid",
        title: "QA diagram",
        content: "flowchart LR\nA[QA start] --> B[QA finish]",
      }),
    },
  });
  await scriptReply({ text: "The diagram is ready." });
  await page.setViewportSize({ width: 1205, height: 875 });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Chat message" })
    .fill("Draw a test diagram");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("The diagram is ready.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("svg").filter({ hasText: "QA finish" }),
  ).toBeVisible();
});
