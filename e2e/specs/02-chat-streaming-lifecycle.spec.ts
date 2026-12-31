import { expect, mockRequests, scriptReply, test } from "../fixtures/test";

test("creates a chat on first send, streams once, and keeps the reply after reload", async ({
  ownerPage: page,
}) => {
  await scriptReply({ text: "The stream survived a reload." });
  await page.goto("/");
  const composer = page.getByRole("textbox").filter({ visible: true });
  await composer.fill("Start a new test chat");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page).toHaveURL(/\/chats\/[\da-f-]+$/);
  await expect(
    page.getByText("The stream survived a reload.", { exact: true }),
  ).toBeVisible();
  await expect.poll(mockRequests).toHaveLength(1);
  await page.reload();
  await expect(
    page.getByText("The stream survived a reload.", { exact: true }),
  ).toBeVisible();
});

test("stops a paced stream and persists only the received text", async ({
  ownerPage: page,
}) => {
  const partial = "Partial response received.";
  const late = " Delayed tail must not appear.";
  await scriptReply({ text: partial, tail: late, delayMs: 20_000 });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Chat message" })
    .fill("Produce paced text");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText(partial, { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Stop generation", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Stop generation", exact: true }),
  ).toBeHidden();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(partial, { exact: true })).toBeVisible({
      timeout: 1_000,
    });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByText(late.trim())).toHaveCount(0);
});

test("recovers a stream after reloading mid-response", async ({
  ownerPage: page,
}) => {
  await scriptReply({
    text: "First portion.",
    tail: " Second portion.",
    delayMs: 5_000,
  });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Chat message" })
    .fill("Test stream reconnection");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("First portion.", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/chats\/[\da-f-]+$/);
  await page.reload();
  await expect(
    page.getByText("First portion. Second portion.", { exact: true }),
  ).toBeVisible();
});

test("surfaces an upstream provider HTTP 500 without fabricating a reply", async ({
  ownerPage: page,
}) => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await scriptReply({ status: 500 });
  }
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Chat message" })
    .fill("Test provider failure");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("Upstream AI provider returned HTTP 500.", { exact: true }),
  ).toBeVisible();
});
