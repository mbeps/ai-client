import { createServer } from "node:http";

let fixtureHeaderSeen = false;
const counters = { "mcp-a": 0, "mcp-b": 0 };

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1:4001");
  if (url.pathname === "/__e2e/counters" && request.method === "GET") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ ...counters, fixtureHeaderSeen }));
    return;
  }
  if (url.pathname === "/__e2e/reset" && request.method === "POST") {
    fixtureHeaderSeen = false;
    counters["mcp-a"] = 0;
    counters["mcp-b"] = 0;
    response.writeHead(204).end();
    return;
  }
  const endpoint = url.pathname.slice(1);
  if (endpoint !== "mcp-a" && endpoint !== "mcp-b") {
    response.writeHead(404).end();
    return;
  }
  if (request.method !== "POST") {
    response.writeHead(405, { Allow: "POST" }).end();
    return;
  }
  if (request.headers["x-e2e-marker"] === "connector-header-921") {
    fixtureHeaderSeen = true;
  }
  try {
    let body = "";
    for await (const chunk of request) body += chunk;
    const message = JSON.parse(body) as {
      id?: string | number;
      method?: string;
    };
    if (message.id === undefined) {
      response.writeHead(202).end();
      return;
    }
    let result: unknown;
    switch (message.method) {
      case "initialize":
        result = {
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: endpoint, version: "1.0.0" },
        };
        break;
      case "tools/list":
        result = {
          tools: [
            {
              name: "qa_echo",
              description: `Echo from ${endpoint}`,
              inputSchema: {
                type: "object",
                properties: { text: { type: "string" } },
              },
            },
          ],
        };
        break;
      case "tools/call":
        counters[endpoint] += 1;
        result = {
          content: [
            {
              type: "text",
              text: endpoint === "mcp-a" ? "MARKER_A" : "MARKER_B",
            },
          ],
        };
        break;
      case "ping":
        result = {};
        break;
      default:
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: message.id,
            error: { code: -32601, message: "Method not found" },
          }),
        );
        return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
  } catch {
    response.writeHead(400).end();
  }
});

server.listen(4001, "127.0.0.1");
