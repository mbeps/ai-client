import { expect, test } from "../fixtures/test";

test("discovers the tool from a saved MCP connector after reload", async ({
  ownerPage: page,
}) => {
  await page.goto("/settings/connectors/new");
  await page
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("QA Echo A");
  await page
    .getByRole("textbox", { name: "Endpoint URL" })
    .fill("http://127.0.0.1:4001/mcp-a");
  await page.getByRole("tab", { name: "API Key", exact: true }).click();
  await page.getByLabel("API Key", { exact: true }).fill("test-key");
  await page.getByRole("button", { name: "Advanced Settings" }).click();
  await page.getByRole("button", { name: "Add Header" }).click();
  await page
    .getByRole("textbox", { name: "Header Name 1" })
    .fill("X-E2E-Marker");
  await page
    .getByRole("textbox", { name: "Header Value 1" })
    .fill("connector-header-921");
  await page.getByRole("button", { name: "Add Server", exact: true }).click();
  await page.getByRole("link", { name: "QA Echo A" }).click();
  await page.getByRole("tab", { name: "Tools", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "qa_echo", exact: true }),
  ).toBeVisible();
  await fetch("http://127.0.0.1:4001/__e2e/reset", { method: "POST" });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "qa_echo", exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const response = await fetch("http://127.0.0.1:4001/__e2e/counters");
      return response.json();
    })
    .toMatchObject({ fixtureHeaderSeen: true });

  await page.goto("/settings/connectors");
  const connector = page.getByRole("link", { name: /QA Echo A/ });
  await expect(connector).toBeVisible();
  await connector
    .locator("xpath=ancestor::*[@data-slot='card'][1]")
    .getByRole("button", { name: "Delete server" })
    .click();
  await page
    .getByRole("alertdialog", { name: "Delete Server" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(connector).toBeHidden();
});
