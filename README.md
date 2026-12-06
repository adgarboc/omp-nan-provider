# omp-nan-provider

[![npm](https://img.shields.io/npm/v/@adgarboc/omp-nan-provider)](https://www.npmjs.com/package/@adgarboc/omp-nan-provider)
[![omp status](https://omppackages.com/badge/@adgarboc/omp-nan-provider.svg)](https://omppackages.com/packages/@adgarboc/omp-nan-provider)

NaN Builders (`api.nan.builders`) model provider for **omp** (oh-my-pi).

A smaller, omp-native port of [`@gtrabanco/pi-nan-provider`](https://github.com/gtrabanco/pi-nan-provider):
same model catalog and gateway compatibility, without pi's provider plumbing —
omp already has declarative provider registration, model caching and discovery.

## Status

- Verified on **omp 19.4.5** (Linux, Node 26).
- The generated chat catalog and the two `openai-images` endpoints register at
  startup; `omp models nan` (or `--kind all`) shows the current list.
- Live smoke against `api.nan.builders` with the stored `/login nan` credential:
  `qwen3.6` executed a `read` tool call and answered with its output; `deepseek-v4-flash`
  replied. No `NAN_API_KEY` in the environment.
- `omp usage --provider nan` shows NaN credits and per-model consumption natively,
  read from `GET /v1/usage`; no quota caps are embedded.
- `/login nan` validates the key against `GET /v1/models` before storing it; a
  stored login outranks `NAN_API_KEY`.
- Wire-compat spike (local echo server) found **no payload field known to violate NaN's schema**:
  no `store`, no `developer` role, no reasoning content parts, no empty tool-call ids,
  no empty `tools` array. `stream_options`, `reasoning_effort` and the per-model
  max-token field behave as intended.
- Not included: `/nan-debug`, nan-media MCP bridge.

## Install

Development (no install):

```bash
export NAN_API_KEY="sk-..."
omp -e ./src/index.ts
```

As a local plugin:

```bash
omp plugin link ~/work/adgarboc/omp-nan-provider
```

Published:

```bash
omp plugin install @adgarboc/omp-nan-provider
```

Verify:

```bash
omp models nan            # chat models
omp models nan --kind all # chat + openai-images endpoints
```

## Auth

| Method | How |
| --- | --- |
| Login | `/login nan` (or `omp login nan`) — validates the key before persisting |
| Environment | `export NAN_API_KEY="sk-..."` |
| `models.yml` | `apiKey: NAN_API_KEY` on the `nan` provider |

Inference keys start with `sk-`. Platform tokens (`nan_pat_`) cannot call
models and are rejected by the login. `NAN_BASE_URL` overrides the endpoint,
for tests or a self-hosted gateway.

## What it registers

`pi.registerProvider("nan", …)` with:

- **Static fallback catalog** generated from `https://models.dev/api.json`
  (provider `nan`) plus the manual-only ids from the NaN docs, so the provider
  works offline.
- **Live discovery** via `fetchDynamicModels` (`GET /v1/models`), 3 s timeout;
  a failure keeps the static catalog.
- **Image endpoints** `flux-2-klein` and `qwen-image-2.1` on omp's
  `openai-images` runner (never as chat).
- **`/login nan`** through omp's OAuth callback surface, with key validation.
- **Native usage** through the `usage` provider: credits, billing period and
  per-model consumption from `GET /v1/usage`.
- **NaN gateway compat**: `supportsStore: false`, `supportsDeveloperRole: false`,
  `supportsReasoningEffort: true`, `supportsUsageInStreaming: true`,
  `maxTokensField: max_tokens` (except `qwen3.8-max`), per-model thinking ladders
  and off-mode (`none-effort` / `lowest-effort`). NaN does not publish a
  per-token price, so every model reports cost 0.

Run `omp models nan` (or `--kind all`) for the current catalog. Non-chat
endpoint ids (embedding, rerank, TTS, STT, video) never register.

## Usage

```bash
omp usage --provider nan
omp usage --provider nan --json
```

Credits (allowance, used, remaining, billing period) and the per-model
breakdown (credits, tokens, requests) come from `GET /v1/usage` with the stored
`/login nan` credential or `NAN_API_KEY`. omp caches the report in its shared
database, so the plugin does not hammer the endpoint, and it never embeds quota
caps: a plan change on NaN's side is reflected by the API, not by stale docs.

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

## Publishing

The package name is scoped (`@adgarboc/omp-nan-provider`) because the unscoped
`omp-nan-provider` is already taken on npm. The npm scope and the
`repository` URL in `package.json` assume the `adgarboc` GitHub/npm identity;
change both if the remote differs.

```bash
npm version patch   # or minor/major
git push --tags
gh release create v0.2.0 --generate-notes
```

The `Publish to npm` workflow verifies the release tag matches
`package.json.version`, then publishes with `--provenance` (npm trusted
publishing via OIDC, no long-lived token).

## Tests and spike

```bash
npm test        # node --test, no network
npm run spike   # local echo server + omp, writes tmp/spike-report.md
```

The tests cover the catalog generator invariants, live-model merge, image
runner registration, login validation and the provider registration shape.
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
