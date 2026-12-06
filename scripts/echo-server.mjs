#!/usr/bin/env node
/**
 * Local OpenAI-compatible echo server for the wire-compat spike.
 * Captures every request body to JSONL and answers with a tool call on the
 * first turn and plain text afterwards, so omp performs a full tool loop.
 */

import { createServer } from "node:http";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

export async function startEchoServer({ port = 0, capturePath }) {
  await mkdir(dirname(capturePath), { recursive: true }).catch(() => {});
  let chatTurns = 0;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    if (req.method === "GET" && url.pathname.endsWith("/models")) {
      const auth = req.headers.authorization ?? null;
      await appendFile(
        capturePath,
        `${JSON.stringify({ ts: new Date().toISOString(), method: req.method, path: url.pathname, headers: { authorization: auth } })}\n`,
      );
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          object: "list",
          data: [
            { id: "qwen3.6", object: "model", owned_by: "nan" },
            { id: "flux-2-klein", object: "model", owned_by: "nan" },
          ],
        }),
      );
      return;
    }

    if (req.method !== "POST" || !url.pathname.endsWith("/chat/completions")) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "not found" } }));
      return;
    }

    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      body = { raw: Buffer.concat(chunks).toString("utf8") };
    }
    await appendFile(
      capturePath,
      `${JSON.stringify({
        ts: new Date().toISOString(),
        method: req.method,
        path: url.pathname,
        headers: {
          authorization: req.headers.authorization ?? null,
          "user-agent": req.headers["user-agent"] ?? null,
          "x-pi-provider": req.headers["x-pi-provider"] ?? null,
        },
        body,
      })}\n`,
    );

    const messages = Array.isArray(body?.messages) ? body.messages : [];
    chatTurns += 1;
    // Tool call only on the first turn of the conversation, and never after a
    // safety cap, so a misparsed stream cannot loop forever.
    const afterTool =
      chatTurns > 1 ||
      chatTurns > 8 ||
      messages.some((m) => m?.role === "tool");
    const hasStreamOptions = Boolean(body?.stream_options?.include_usage);
    const id = `chatcmpl-spike-${Date.now()}`;
    const created = Math.floor(Date.now() / 1000);
    const model = body?.model ?? "qwen3.6";

    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });

    const send = (payload) => res.write(`data: ${JSON.stringify(payload)}\n\n`);
    const base = { id, object: "chat.completion.chunk", created, model };

    send({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] });

    if (!afterTool) {
      send({
        ...base,
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: "call_spike_1",
                  type: "function",
                  function: { name: "read", arguments: '{"path":"package.json"}' },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      });
      send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] });
    } else {
      send({ ...base, choices: [{ index: 0, delta: { content: "ok" }, finish_reason: null }] });
      send({ ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
    }

    if (hasStreamOptions) {
      send({
        ...base,
        choices: [],
        usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 },
      });
    }
    res.write("data: [DONE]\n\n");
    res.end();
  });

  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return server;
}
