import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("returns HTTP 404 for a missing chat after sign-in", async ({ page }) => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "Set E2E_EMAIL and E2E_PASSWORD in .env.e2e at the repository root or in the process environment.",
    );
  }

  const missingChatPath = `/chats/${randomUUID()}`;
  await page.goto(missingChatPath);
  await expect(page).toHaveURL("/auth/login");

  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL("/");

  // A not-found UI alone can still be served under HTTP 200 after SSR streams.
  const response = await page.goto(missingChatPath);
  expect(response?.status()).toBe(404);
  await expect(page).toHaveURL(missingChatPath);
  await expect(page.getByText("Chat not found", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to chats" })).toBeVisible();

  const agentResponse = await page.goto(`/agents/${randomUUID()}`);
  expect(agentResponse?.status()).toBe(404);
  await expect(
    page.getByText("Agent not found", { exact: true }),
  ).toBeVisible();

  const malformedResponse = await page.goto("/agents/%E0%A4%A");
  expect(malformedResponse?.status()).toBe(400);

  const builtInResponse = await page.goto("/agents/builtin%3Aresearcher");
  expect(builtInResponse?.status()).toBe(200);
  await expect(
    page
      .getByRole("navigation", { name: "breadcrumb" })
      .getByText("Researcher"),
  ).toBeVisible();
});
