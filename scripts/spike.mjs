#!/usr/bin/env node
/**
 * Wire-compat spike: run omp against the local echo server and report whether
 * the JSON it sends would be accepted by NaN's strict OpenAI-compatible schema.
 *
 * Usage: npm run spike
 * Output: tmp/spike-report.md + tmp/requests-<thinking>.jsonl
 */

import { spawn } from "node:child_process";
import { mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { startEchoServer } from "./echo-server.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const tmp = fileURLToPath(new URL("../tmp/", import.meta.url));
const agentDir = "/tmp/opencode/omp-nan-spike-agent";

const PROMPT = "Call the read tool on package.json, then reply with exactly: ok";

/** Covers the three reasoning-off encodings and the max_completion_tokens model. */
const CASES = [
  { model: "nan/qwen3.6", thinking: "off" },
  { model: "nan/qwen3.6", thinking: "high" },
  { model: "nan/glm5.3", thinking: "off" },
  { model: "nan/qwen3.8-max", thinking: "high" },
];

function runOmp({ model, thinking, baseUrl }) {
  return new Promise((resolve) => {
    const child = spawn(
      "omp",
      [
        "-p",
        PROMPT,
        "--model",
        model,
        "--thinking",
        thinking,
        "--no-session",
        "--no-extensions",
        "--no-skills",
        "--no-lsp",
        "-e",
        "./src/index.ts",
      ],
      {
        cwd: repoRoot,
        env: {
          ...process.env,
          PI_CODING_AGENT_DIR: agentDir,
          NAN_API_KEY: "sk-spike",
          NAN_BASE_URL: baseUrl,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function analyze(requests) {
  const chat = requests.filter((r) => r.path?.endsWith("/chat/completions"));
  const offenders = [];
  const observations = [];
  const note = (bucket, message) => bucket.push(message);

  for (const [index, req] of chat.entries()) {
    const body = req.body ?? {};
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const where = `request #${index + 1}`;

    if ("store" in body) note(offenders, `${where}: top-level store=${JSON.stringify(body.store)} (NaN schema does not list it)`);
    if (Array.isArray(body.tools) && body.tools.length === 0) note(offenders, `${where}: empty tools array (NaN rejects it)`);
    if (messages.some((m) => m?.role === "developer")) note(offenders, `${where}: sends role "developer" (NaN expects "system")`);
    if (messages.some((m) => "reasoning_details" in m || (Array.isArray(m?.content) && m.content.some((p) => p?.type === "thinking")))) {
      note(offenders, `${where}: sends reasoning_details / thinking content parts (NaN schema does not list them)`);
    }

    const assistantWithToolCalls = messages.filter(
      (m) => m?.role === "assistant" && Array.isArray(m.content) && Array.isArray(m.tool_calls),
    );
    if (assistantWithToolCalls.length > 0) {
      note(offenders, `${where}: ${assistantWithToolCalls.length} assistant message(s) mix a content array with tool_calls`);
    }

    for (const m of messages) {
      if (!Array.isArray(m?.tool_calls)) continue;
      for (const call of m.tool_calls) {
        if (!call?.id) note(offenders, `${where}: tool_call with empty/missing id (${call?.function?.name ?? "?"})`);
        if (call?.type && call.type !== "function") note(offenders, `${where}: tool_call with type=${call.type}`);
      }
    }
    for (const m of messages) {
      if (m?.role === "tool" && !m.tool_call_id) note(offenders, `${where}: tool message without tool_call_id`);
    }

    if (body.stream_options !== undefined) {
      note(observations, `${where}: stream_options=${JSON.stringify(body.stream_options)} (NaN honors include_usage)`);
    }
    if ("max_completion_tokens" in body) note(observations, `${where}: max_completion_tokens=${body.max_completion_tokens}`);
    if ("max_tokens" in body) note(observations, `${where}: max_tokens=${body.max_tokens}`);
    if ("reasoning_effort" in body) note(observations, `${where}: reasoning_effort=${JSON.stringify(body.reasoning_effort)}`);
    for (const key of Object.keys(body)) {
      const known = [
        "model", "messages", "stream", "stream_options", "temperature", "top_p", "max_tokens",
        "max_completion_tokens", "reasoning_effort", "tools", "tool_choice", "parallel_tool_calls",
        "response_format", "stop", "presence_penalty", "frequency_penalty", "seed", "user",
        "enable_thinking", "chat_template_kwargs", "thinking", "reasoning", "metadata",
      ];
      if (!known.includes(key)) note(offenders, `${where}: unexpected top-level field "${key}"`);
    }
  }
  return { offenders: [...new Set(offenders)], observations: [...new Set(observations)] };
}

async function main() {
  await mkdir(tmp, { recursive: true });
  await rm(agentDir, { recursive: true, force: true });

  const runs = [];
  for (const testCase of CASES) {
    const label = `${testCase.model.replace("/", "-")}-${testCase.thinking}`;
    const capturePath = `${tmp}requests-${label}.jsonl`;
    await rm(capturePath, { force: true });
    const server = await startEchoServer({ capturePath });
    const { port } = server.address();
    const result = await runOmp({ ...testCase, baseUrl: `http://127.0.0.1:${port}/v1` });
    server.close();
    const raw = await readFile(capturePath, "utf8").catch(() => "");
    const requests = raw
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    runs.push({ ...testCase, result, requests, findings: analyze(requests) });
  }

  const lines = ["# NaN ↔ omp wire-compat spike", "", `Date: ${new Date().toISOString()}`, ""];
  for (const run of runs) {
    lines.push(`## ${run.model} · thinking=${run.thinking}`, "");
    lines.push(`- omp exit: ${run.result.code}`);
    lines.push(`- requests captured: ${run.requests.filter((r) => r.path?.endsWith("/chat/completions")).length}`);
    if (run.findings.offenders.length === 0) {
      lines.push("- offenders: none — no payload field known to violate NaN's schema");
    } else {
      lines.push("- offenders:");
      for (const finding of run.findings.offenders) lines.push(`  - ${finding}`);
    }
    if (run.findings.observations.length > 0) {
      lines.push("- observations:");
      for (const observation of run.findings.observations) lines.push(`  - ${observation}`);
    }
    const stdout = run.result.stdout.trim();
    if (stdout) lines.push(`- stdout: ${stdout.slice(0, 400).replace(/\n/g, " ⏎ ")}`);
    const stderr = run.result.stderr.trim();
    if (stderr) lines.push(`- stderr: ${stderr.slice(0, 400).replace(/\n/g, " ⏎ ")}`);
    lines.push("");
  }

  await mkdir(tmp, { recursive: true });
  const reportPath = `${tmp}spike-report.md`;
  await import("node:fs/promises").then(({ writeFile }) => writeFile(reportPath, lines.join("\n"), "utf8"));
  console.log(lines.join("\n"));
  console.log(`\nFull report: ${reportPath}`);
}

await main();
