import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";

interface ScriptedResponse {
  text?: string;
  status?: number;
  delayMs?: number;
  tail?: string;
  tool?: { id: string; name: string; arguments: string };
}

const scripts: ScriptedResponse[] = [];
const requests: unknown[] = [];
const models = ["e2e-chat", "e2e-no-tools", "e2e-structured", "e2e-embed"];

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1:4000");
  if (request.method === "GET" && url.pathname === "/v1/models") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        object: "list",
        data: models.map((id) => ({
          id,
          object: "model",
          created: 0,
          owned_by: "e2e",
        })),
      }),
    );
    return;
  }
  if (request.method === "GET" && url.pathname === "/__e2e/requests") {
    response
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify(requests));
    return;
  }
  if (request.method !== "POST") {
    response.writeHead(404).end();
    return;
  }
  if (url.pathname === "/__e2e/reset") {
    scripts.length = 0;
    requests.length = 0;
    response.writeHead(204).end();
    return;
  }
  try {
    let body = "";
    for await (const chunk of request) body += chunk;
    const data = JSON.parse(body) as Record<string, unknown>;
    if (url.pathname === "/__e2e/script") {
      scripts.push(data as ScriptedResponse);
      response.writeHead(204).end();
      return;
    }
    if (url.pathname === "/v1/embeddings") {
      const inputs = Array.isArray(data.input) ? data.input : [data.input];
      if (!inputs.every((input) => typeof input === "string")) {
        response.writeHead(400).end();
        return;
      }
      requests.push(data);
      const embeddings = inputs.map((input, index) => {
        const hash = createHash("sha256")
          .update(input as string)
          .digest();
        const vector = Array.from(hash, (byte) => (byte - 127.5) / 127.5);
        const magnitude = Math.hypot(...vector);
        return {
          object: "embedding",
          index,
          embedding: vector.map((value) => value / magnitude),
        };
      });
      const result = {
        object: "list",
        data: embeddings,
        model: data.model,
        usage: { prompt_tokens: 1, total_tokens: 1 },
      };
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(result));
      return;
    }
    if (url.pathname !== "/v1/chat/completions") {
      response.writeHead(404).end();
      return;
    }
    requests.push(data);
    const script = scripts.shift() ?? { text: "E2E response" };
    if (script.status && script.status !== 200) {
      response
        .writeHead(script.status, { "Content-Type": "application/json" })
        .end(JSON.stringify({ error: { message: "Scripted failure" } }));
      return;
    }
    const id = `chatcmpl-${randomUUID()}`;
    const model = typeof data.model === "string" ? data.model : "e2e-chat";
    const toolCall = script.tool && {
      id: script.tool.id,
      type: "function",
      function: { name: script.tool.name, arguments: script.tool.arguments },
    };
    const finishReason = toolCall ? "tool_calls" : "stop";
    if (!data.stream) {
      response.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          id,
          object: "chat.completion",
          created: 0,
          model,
          choices: [
            {
              index: 0,
              message: {
                role: "assistant",
                content: script.text ?? null,
                ...(toolCall && { tool_calls: [toolCall] }),
              },
              finish_reason: finishReason,
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
      );
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    });
    const send = (delta: object, finish_reason: string | null) =>
      response.write(
        `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: 0, model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
      );
    send({ role: "assistant" }, null);
    if (script.delayMs && !script.tail) {
      await new Promise((resolve) => setTimeout(resolve, script.delayMs));
    }
    if (response.destroyed) return;
    send(
      toolCall
        ? { tool_calls: [{ index: 0, ...toolCall }] }
        : { content: script.text ?? "" },
      null,
    );
    if (script.tail) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, script.delayMs ?? 0);
        response.once("close", () => {
          clearTimeout(timer);
          resolve();
        });
      });
      if (response.destroyed) return;
      send({ content: script.tail }, null);
    }
    send({}, finishReason);
    response.end("data: [DONE]\n\n");
  } catch {
    response.writeHead(400).end();
  }
});

server.listen(4000, "127.0.0.1");
