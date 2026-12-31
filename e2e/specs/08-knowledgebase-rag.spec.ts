import { expect, mockRequests, scriptReply, test } from "../fixtures/test";

test("grounds chat in a document that completed real ingestion", async ({
  ownerPage: page,
}) => {
  await page.goto("/knowledgebases/new");
  await page
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("QA reference collection");
  await page.getByRole("button", { name: "Create Knowledgebase" }).click();
  await expect(page).toHaveURL(/\/knowledgebases\/[\da-f-]+$/);
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Upload Document" });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "qa-reference.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("The fixture reference code is COBALT 921."),
  });
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible({
    timeout: 35_000,
  });
  await page.reload();
  await expect(
    page.getByText("qa-reference.txt", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  const knowledgebaseURL = page.url();
  try {
    const details = page.getByRole("button", {
      name: "Details for qa-reference.txt",
    });
    await details.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("dialog", { name: "qa-reference.txt" }),
    ).toBeVisible();
    await page
      .getByRole("dialog", { name: "qa-reference.txt" })
      .getByRole("button", { name: "Close" })
      .focus();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("dialog", { name: "qa-reference.txt" }),
    ).toBeHidden();
    await expect(details).toBeFocused();

    await scriptReply({
      tool: {
        id: "call_qa_rag",
        name: "search_knowledge_base",
        arguments: JSON.stringify({ query: "fixture reference code" }),
      },
    });
    await scriptReply({ text: "The retrieved reference code is COBALT 921." });
    await scriptReply({ text: "The knowledge base says COBALT 921." });
    await page.goto("/");
    await page
      .getByRole("button", { name: "Attach files, tools & more" })
      .click();
    await page.getByRole("button", { name: "Add Knowledgebase" }).click();
    const picker = page.getByRole("dialog", { name: "Select Knowledge Bases" });
    await picker.getByText("QA reference collection", { exact: true }).click();
    await picker.getByRole("button", { name: "Dismiss", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Chat message" })
      .fill("What is the fixture reference code?");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(
      page.getByText("The knowledge base says COBALT 921.", { exact: true }),
    ).toBeVisible();
    const reader = (await mockRequests()).find((entry) => {
      const request = JSON.stringify(entry);
      return (
        request.includes("search_kb_chunks") &&
        request.includes("The fixture reference code is COBALT 921.")
      );
    });
    expect(
      reader,
      "KB Reader received the indexed excerpt as model context",
    ).toBeDefined();
  } finally {
    await page.goto(knowledgebaseURL);
    await page.getByRole("tab", { name: "Danger Zone" }).click();
    await page
      .getByRole("tabpanel", { name: "Danger Zone" })
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await page
      .getByRole("alertdialog", { name: "Delete Knowledgebase" })
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect(page).toHaveURL(/\/knowledgebases$/);
    await expect(
      page.getByRole("link", { name: /QA reference collection/ }),
    ).toBeHidden();
  }
});
