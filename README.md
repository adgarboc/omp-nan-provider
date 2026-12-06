# omp-nan-provider

NaN Builders (`api.nan.builders`) model provider for **omp** (oh-my-pi).

A smaller, omp-native port of [`@gtrabanco/pi-nan-provider`](https://github.com/gtrabanco/pi-nan-provider):
same model catalog and gateway compatibility, without pi's provider plumbing —
omp already has declarative provider registration, model caching and discovery.

## Status

- Verified on **omp 19.4.5** (Linux, Node 26).
- `omp models nan` registers **14 chat models**.
- Wire-compat spike (local echo server) found **no payload field known to violate NaN's schema**:
  no `store`, no `developer` role, no reasoning content parts, no empty tool-call ids,
  no empty `tools` array. `stream_options`, `reasoning_effort` and the per-model
  max-token field behave as intended.
- Not included yet: `/nan-usage`, `/nan-debug`, image models, nan-media MCP bridge.

## Install

Development (no install):

```bash
export NAN_API_KEY="sk-..."
omp -e ./src/index.ts
```

As a plugin:

```bash
omp plugin link ~/work/adgarboc/omp-nan-provider
```

Verify:

```bash
omp models nan
```

The plugin reads `NAN_API_KEY` (omp resolves the environment variable named in
`apiKey`). `NAN_BASE_URL` overrides the endpoint, for tests or a self-hosted
gateway.

## What it registers

`pi.registerProvider("nan", …)` with:

- **Static fallback catalog** generated from `https://models.dev/api.json`
  (provider `nan`) plus the manual-only ids from the NaN docs, so the provider
  works offline.
- **Live discovery** via `fetchDynamicModels` (`GET /v1/models`), 3 s timeout;
  a failure keeps the static catalog.
- **NaN gateway compat**: `supportsStore: false`, `supportsDeveloperRole: false`,
  `supportsReasoningEffort: true`, `supportsUsageInStreaming: true`,
  `maxTokensField: max_tokens` (except `qwen3.8-max`), per-model thinking ladders
  and off-mode (`none-effort` / `lowest-effort`). NaN does not publish a
  per-token price, so every model reports cost 0.

Chat models: `deepseek-v4-flash`, `deepseek-v4-pro`, `gemma4`, `glm5.3`,
`glm5.3-flash`, `hy4`, `hy4-flash`, `kimi-k3.1-pro`, `mimo-v2.6-flash`,
`qwen3.6`, `qwen3.8-flash`, `qwen3.8-max`, `qwen4-35b-a3b`, `qwen4-max`.
Non-chat endpoint ids (embedding, rerank, TTS, STT, image, video) never register
as chat models.

## Regenerate the catalog

```bash
npm run generate
```

Sources of truth:

- **Which models exist**: <https://nan.builders/docs/models>.
- **Numeric limits**: <https://models.dev/api.json>, provider `nan`.
- **Corrections** (docs win over models.dev) are explicit in
  `scripts/generate-models.mjs` with the reason inline.

Review the generated diff before committing: a models.dev change should not
silently move a documented ceiling.

## Tests and spike

```bash
npm test        # node --test, no network
npm run spike   # local echo server + omp, writes tmp/spike-report.md
```

The spike runs omp against a local OpenAI-compatible server and captures the
exact JSON bodies. Because omp auto-detects loopback base URLs as a local
llama.cpp/vLLM backend, the provider pins `qwenPreserveThinking` and
`replayReasoningContent` off; without that, omp adds `preserve_thinking`,
which is not part of NaN's published schema.

## Attribution

- Catalog data and gateway notes are mirrored from
  [`gtrabanco/pi-nan-provider`](https://github.com/gtrabanco/pi-nan-provider) (MIT)
  and the [NaN docs](https://nan.builders/docs/models).
- `omp` itself: [`can1357/oh-my-pi`](https://github.com/can1357/oh-my-pi).
