# omp-nan-provider — NaN Builders provider for omp

Objective: port the useful part of `@gtrabanco/pi-nan-provider` to omp (oh-my-pi) as a native omp extension that registers the `nan` provider, its generated model catalog, live model discovery, and NaN's OpenAI-compatible compat flags.
Branch: `main` (local repo, no remote yet) · Delivery: local commits · Test runner: `node --test` (Node 26)

## Specs

- **S1** — Repo lives at `~/work/adgarboc/omp-nan-provider`, initialized as a git repo, and the working session runs from it.
- **S2** — The project is an omp plugin: `package.json` declares `omp.extensions`, and the default-exported factory receives omp's `pi` API.
- **S3** — Register provider `nan` against `https://api.nan.builders/v1` with `api: "openai-completions"` and `apiKey: "NAN_API_KEY"` (environment-variable name, omp style, no `$` prefix). Allow a `NAN_BASE_URL` override for tests.
- **S4** — Ship a static fallback catalog generated from `https://models.dev/api.json` provider `nan`, plus the NaN-docs manual-only models the plugin adds (`qwen4-35b-a3b`, `qwen4-max`, `hy4-flash`). Model ids and documented limits are authoritative over models.dev; nothing is invented.
- **S5** — Non-chat endpoint ids (embedding, rerank, TTS, STT, image, video) never register as chat models.
- **S6** — `fetchDynamicModels` merges the live `GET /v1/models` ids over the static catalog, never throws, and leaves the static catalog as the offline fallback.
- **S7** — Per-model compat mirrors the reference: `supportsStore: false`, `supportsDeveloperRole: false`, `supportsReasoningEffort: true`, `supportsUsageInStreaming: true`, `maxTokensField: "max_tokens"` (`qwen3.8-max`: `max_completion_tokens`), plus the documented thinking ladder and off-mode (`none-effort` / `lowest-effort`) per model.
- **S8** — Wire-compat spike: a local echo server captures the exact JSON omp sends to a NaN-shaped endpoint, and the captured payloads are checked for the fields NaN rejects (`store`, `reasoning_details`, assistant content arrays carrying tool calls, empty tool-call ids, unexpected `stream_options`). Findings are recorded in this document.
- **S9** — `omp models nan -e ./src/index.ts` lists the catalog with a dummy key, proving the extension loads and registers.
- **S10** — Out of scope for this iteration: `/nan-usage`, `/nan-debug`, nan-media MCP bridge.
- **S11** — `/login nan` through omp's OAuth callback surface: masked prompt, `sk-` enforcement, `nan_pat_` rejection, validation against `GET /v1/models` before persisting; a stored login outranks `NAN_API_KEY`.
- **S12** — `flux-2-klein` and `qwen-image-2.1` register on omp's `openai-images` runner (never as chat) and survive live discovery.
- **S13** — Publishable package: scoped name (`@adgarboc/omp-nan-provider`), exports/types/files/engines, MIT LICENSE, CI test workflow, release workflow with tag/version check and npm provenance.
- **S14** — Native `usage` provider: credits (allowance/used/remaining, billing period) and per-model consumption from `GET /v1/usage`; no hardcoded quota caps; failures return null and keep the last good report.
- **S15** — README documents the plugin's contracts, not duplicated catalog data: no hardcoded model list/count, no copied NaN limits or quota tables; point at `omp models nan` and the generator.

## Tasks

- **T1** — Scaffold repo, manifest, ignore rules. Status: done.
- **T2** — Catalog generator (models.dev + overrides) and generated static catalog. Status: done (14 models).
- **T3** — omp extension: provider registration, compat, `fetchDynamicModels`. Status: done.
- **T4** — Smoke test with `omp models nan -e`. Status: done (14 models listed).
- **T5** — Wire-compat spike with local echo server; record findings. Status: done (no offenders).
- **T6** — Unit tests, README, first commit. Status: done (`de8f0dc`).
- **T7** — Integrate `/login nan`, image endpoints, and the shared base-URL config module. Status: done.
- **T8** — Publish metadata, LICENSE, CI + release workflows, README. Status: done (22 tests, 16 registered models).
- **T9** — Native usage provider with mapping tests. Status: done (31 tests).
- **T10** — README anti-staleness trim + usage section. Status: done.

## Log

- **L1** (user, verbatim): "podriamos construir un plugin basado en este pero para omp? dice que se trae la data de https://models.dev/providers/nan/ cierto? es complejo?"
- **L2** (user, verbatim): "si, pero hay que crear el repo en ~/work/adgarboc/un-folder-con-buen-naming-aca-todo-ingles y trasladar esta sesion para alla"
- **L3** (decision): repo folder name is `omp-nan-provider` (English, mirrors the upstream `pi-nan-provider`); session moved there on 2026-12-06.
- **L4** (evidence): models.dev provider `nan` exposes 11 models via `https://models.dev/api.json`; the reference plugin ships 14 by adding 3 manual-only ids from the NaN docs. omp has no `nan` provider in its built-in catalog (checked `~/.omp/agent/models.db`).
- **L5** (evidence): omp's `registerProvider(name, config)` supports `models`, `fetchDynamicModels`, `usage`, `compat`; its compat includes `supportsStore`, `supportsDeveloperRole`, `supportsReasoningEffort`, `supportsUsageInStreaming`, `maxTokensField`, `extraBody`, `qwenPreserveThinking`, `replayReasoningContent`, but not the reference's `supportsFinishReason` / `supportsMidConvoSystemMessages`.
- **L6** (evidence, spike 2026-12-06): `omp models nan -e ./src/index.ts` lists 14 models. The echo-server spike captured omp's exact payloads for `qwen3.6` (off/high), `glm5.3` (off) and `qwen3.8-max` (high): no `store`, no `developer` role, no reasoning content parts, no empty tool-call ids, no empty `tools` array. `thinking: off` reaches the wire as `reasoning_effort: "none"` (qwen3.6) and `"minimal"` (glm5.3, `lowest-effort`); `qwen3.8-max` uses `max_completion_tokens`. `stream_options.include_usage` is sent and NaN honors it.
- **L7** (decision, spike): omp auto-detects loopback/private base URLs as a local llama.cpp/vLLM backend and adds `preserve_thinking: true` (not in NaN's schema). The provider pins `qwenPreserveThinking: false` and `replayReasoningContent: false` on every model, so the payload is deterministic and production-safe; the spike re-ran clean after the fix.
- **L8** (limitation): omp has no `filterModels` equivalent, so a model removed upstream can still appear from the static fallback until the catalog is regenerated. Documented in the README.
- **L9** (user, verbatim): "integra"
- **L10** (evidence, 2026-12-06): integrated `/login nan` (key validated against `/v1/models` before storing; `sk-` enforced; `nan_pat_` rejected), `flux-2-klein` and `qwen-image-2.1` on `openai-images`, and publish scaffolding (scoped npm name `@adgarboc/omp-nan-provider` 0.2.0, LICENSE, `ci.yml`, `publish.yml` with provenance). `omp models nan` → 14 chat; `omp models nan --kind all` → 16 (chat + images); offline endpoint down still lists the 14 static chat models; 22 `node --test` cases pass; `npm pack --dry-run` ships 10 files. Package name/scope and repository URL assume the `adgarboc` identity — change both if the remote differs.

- **L11** (evidence, 2026-12-06): published `@adgarboc/omp-nan-provider@0.2.0` to npm (`latest`), GitHub repo public with CI green, tag `v0.2.0` on the published tree (`054e038`), release created; the release workflow ran green by skipping the already-published version. `omp plugin install --dry-run @adgarboc/omp-nan-provider` resolves. Next: configure npm trusted publishing for future releases; live-key smoke against api.nan.builders; then `/nan-usage` and `/nan-debug`.

- **L12** (evidence, 2026-12-06): trusted publishing validated end to end. Release `v0.2.2` published through GitHub Actions with OIDC and a signed provenance statement (`+ @adgarboc/omp-nan-provider@0.2.2`); registry dist-tags `latest: 0.2.2`. A new trusted publisher config must complete its first publish within 2 days, which this release did. Remaining: a live-key smoke against api.nan.builders, then `/nan-usage` and `/nan-debug`.

- **L13** (evidence, 2026-12-06): live smoke passed against `https://api.nan.builders/v1` using the stored `/login nan` credential (no `NAN_API_KEY` in the environment). `qwen3.6` with thinking off executed a `read` tool call and answered with the `package.json` name (`@adgarboc/omp-nan-provider`); `deepseek-v4-flash` replied `hello`. Streaming, tool calling, auth resolution and the compat flags all work on the real gateway.

- **L14** (user, verbatim): "dale" — proceed with the native usage provider and the README trim.
- **L15** (evidence, 2026-12-06): `omp usage --provider nan` returned the live report: Credits 714.3 / 14K (5.1% used, resets in 27d), per-model credits/tokens/requests (DeepSeek, Kimi, GLM, Qwen, Gemma) and capacity. 31 `node --test` cases pass. README now points at `omp models nan` instead of listing models/counts and documents why the catalog is generated.
