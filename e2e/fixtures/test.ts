import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { test as base, expect, type Page } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";
import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { aiModel } from "../../drizzle/schemas/ai-model-schema";
import { aiProvider } from "../../drizzle/schemas/ai-provider-schema";
import { account, user } from "../../drizzle/schemas/auth-schema";

import { userSettings } from "../../drizzle/schemas/user-settings-schema";

const MOCK_URL = "http://127.0.0.1:4000";
type Actor = "owner" | "recipient" | "unrelated";

export const test = base.extend<{
  actors: Record<Actor, { id: string; email: string; name: string }>;
  actorPassword: string;
  ownerPage: Page;
  openActor: (actor: Actor) => Promise<Page>;
}>({
  actorPassword: randomUUID(),
  actors: async ({ baseURL, actorPassword }, use) => {
    if (baseURL !== "http://localhost:3000") {
      throw new Error(
        "Disposable E2E actors require the local app on localhost:3000.",
      );
    }
    for (const path of [
      ".env.production.local",
      ".env.local",
      ".env.production",
      ".env",
    ]) {
      if (existsSync(path)) loadEnvFile(path);
    }
    const databaseURL = process.env.DATABASE_URL;
    if (
      !databaseURL ||
      !["localhost", "127.0.0.1", "[::1]"].includes(
        new URL(databaseURL).hostname,
      )
    ) {
      throw new Error(
        "Set DATABASE_URL to the local PostgreSQL service for E2E.",
      );
    }

    const pool = new Pool({
      connectionString: databaseURL,
      connectionTimeoutMillis: 3000,
    });
    const db = drizzle(pool);
    const runId = randomUUID();
    const actors = {
      owner: {
        id: randomUUID(),
        email: `e2e-owner-${runId}@example.test`,
        name: "QA Owner",
      },
      recipient: {
        id: randomUUID(),
        email: `e2e-recipient-${runId}@example.test`,
        name: "QA Recipient",
      },
      unrelated: {
        id: randomUUID(),
        email: `e2e-unrelated-${runId}@example.test`,
        name: "QA Unrelated",
      },
    };
    const users = Object.values(actors);

    try {
      const hash = await hashPassword(actorPassword);
      await db.transaction(async (transaction) => {
        await transaction
          .insert(user)
          .values(users.map((actor) => ({ ...actor, emailVerified: true })));
        await transaction.insert(account).values(
          users.map((actor) => ({
            id: randomUUID(),
            accountId: actor.id,
            userId: actor.id,
            providerId: "credential",
            password: hash,
            updatedAt: new Date(),
          })),
        );
        const providerId = randomUUID();
        const userId = actors.owner.id;
        await transaction.insert(aiProvider).values({
          id: providerId,
          userId,
          name: "QA Mock",
          baseUrl: `${MOCK_URL}/v1`,
          requiresKey: false,
        });
        const [chatModel, , , embeddingModel] = await transaction
          .insert(aiModel)
          .values(
            [
              { modelId: "e2e-chat", capTools: true },
              { modelId: "e2e-no-tools" },
              { modelId: "e2e-structured", capStructuredOutput: true },
              {
                modelId: "e2e-embed",
                modelType: "embedding",
                embeddingDimensions: 32,
              },
            ].map((model) => ({
              ...model,
              userId,
              providerId,
              label: model.modelId,
            })),
          )
          .returning({ id: aiModel.id });
        await transaction.insert(userSettings).values({
          userId,
          defaultChatModelId: chatModel.id,
          defaultEmbeddingModelId: embeddingModel.id,
          internalToolApprovals: JSON.stringify({ app_help: "ask" }),
        });
      });
      await expect(
        await fetch(`${MOCK_URL}/__e2e/reset`, { method: "POST" }),
      ).toHaveProperty("ok", true);
      await expect(
        await fetch("http://127.0.0.1:4001/__e2e/reset", { method: "POST" }),
      ).toHaveProperty("ok", true);
      await use(actors);
    } finally {
      try {
        await db.delete(user).where(
          inArray(
            user.id,
            users.map(({ id }) => id),
          ),
        );
      } finally {
        await pool.end();
      }
    }
  },
  openActor: async ({ actors, actorPassword, browser, baseURL }, use) => {
    const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    try {
      await use(async (actor) => {
        const context = await browser.newContext({ baseURL });
        contexts.push(context);
        const signIn = () =>
          context.request.post("/api/auth/sign-in/email", {
            headers: { origin: baseURL ?? "" },
            data: {
              email: actors[actor].email,
              password: actorPassword,
            },
          });
        let response = await signIn();
        if (response.status() === 429) {
          const retryAfter = Number(
            response.headers()["x-retry-after"] ??
              response.headers()["retry-after"],
          );
          if (
            Number.isFinite(retryAfter) &&
            retryAfter > 0 &&
            retryAfter < 30
          ) {
            await delay((retryAfter + 1) * 1000);
            response = await signIn();
          }
        }
        expect(response.status(), `Sign-in for QA ${actor}`).toBe(200);
        return context.newPage();
      });
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  },
  ownerPage: async ({ openActor }, use) => use(await openActor("owner")),
});
export { expect };

export async function scriptReply(data: {
  text?: string;
  status?: number;
  delayMs?: number;
  tail?: string;
  tool?: { id: string; name: string; arguments: string };
}) {
  const response = await fetch(`${MOCK_URL}/__e2e/script`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  expect(response.status).toBe(204);
}

export async function mockRequests(): Promise<unknown[]> {
  const response = await fetch(`${MOCK_URL}/__e2e/requests`);
  expect(response.ok).toBe(true);
  return response.json();
}
