# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`@xuebing/context-monitor` — a CLI-shipped dashboard that monitors live Claude Code sessions in real time (context usage, token spend, tool calls, agents, history). It is **not** a Claude plugin; it works by tailing files under `~/.claude/` that the Claude Code CLI writes locally.

## Workspace layout (pnpm monorepo)

- `packages/server` — Node.js + Express + `ws` backend; published as the CLI binary `context-monitor`. Source TS → `dist/`. Built UI is bundled into `packages/server/public/` and served statically with SPA fallback.
- `packages/web` — Vue 3 + vue-router + Tailwind 4 + ECharts SPA. Talks to the server over REST (`/api/*`) and a WebSocket on the same port.
- `scripts/copy-web.js` — copies `packages/web/dist` → `packages/server/public` between the web and server builds. Required for the release build.

TypeScript version is pinned through the root `pnpm-workspace.yaml` catalog (`typescript: catalog:`) — don't add `typescript` to individual packages directly, use `"typescript": "catalog:"`.

## Commands

Run from the repo root unless noted.

| Task | Command |
|---|---|
| Dev (server + web in parallel) | `pnpm dev` |
| Dev server only | `pnpm dev:server` (tsx watch with `--inspect`) |
| Dev web only | `pnpm dev:web` |
| Build everything | `pnpm build` |
| **Release build** (web → copy → server) | `pnpm build:release` |
| Publish CLI to npm | `pnpm publish:cli` |
| Run the built CLI locally | `node packages/server/dist/cli.js` or `node packages/server/bin/context-monitor.js` |
| Server type-check only | `pnpm --filter ./packages/server build` |
| Web type-check only | `pnpm --filter web build` (runs `vue-tsc --noEmit && vite build`) |

There is no test suite and no linter configured — don't invent commands for them.

The server defaults to **port 3456**. Override with `--port <n>` or `PORT=<n>`. `--no-open` skips the browser auto-open. The CLI entry order is `bin/context-monitor.js` → `dist/cli.js` (arg parsing + dynamic `open`) → `dist/index.js` (server bootstrap).

## Architecture

The server has three independent watchers/scanners that fan events into a single WebSocket broadcast loop in `packages/server/src/index.ts`. Understanding which one owns what state is the key to working in this codebase.

### Data sources under `~/.claude/`

- `sessions/<pid>.json` — one file per *running* Claude Code process. Created/updated/deleted by the CLI itself. Watched by `SessionWatcher`.
- `projects/<encoded-cwd>/<sessionId>.jsonl` — append-only transcript per session (also retained after the session ends → used as the history corpus). Tailed by `TranscriptWatcher`, batch-scanned by `HistoryScanner`.
- `settings.json` — read once at startup to detect extended-context (`[1m]`) model defaults via `ANTHROPIC_DEFAULT_*_MODEL` env keys.

The cwd-encoding convention is enforced in `config.ts`: `C:\foo\bar` → `C--foo-bar`, `/foo/bar` → `-foo-bar`. Underscores in path components are also converted to hyphens (e.g. `D:\projects\to_md` → `D--projects-to-md`), matching Claude Code CLI's on-disk naming. `TranscriptWatcher.startWatching` also tries a lowercase fallback because Claude Code writes the encoded path with the original case but the directory may differ on case-insensitive filesystems.

### Watcher → state ownership

- **`SessionWatcher`** (`watcher/session-watcher.ts`) — owns the set of *live* sessions. Uses chokidar on the sessions dir plus a 5 s PID liveness check (`tasklist.exe` on Windows, `process.kill(pid, 0)` elsewhere) and a 3 s status poll. Detects the post-`/clear` case (same PID, new sessionId) and emits `session:removed` + `session:added` to swap them.
- **`TranscriptWatcher`** (`watcher/transcript-watcher.ts`) — tails each live session's `.jsonl` via `fs.watch` + size-tracked `createReadStream`. Parses NDJSON events and emits `usage:update`, `tool:call`, `agent:result`, `skills:update`, `message:new`, `status:change`. Holds `pendingAgentCalls` to correlate `Agent` `tool_use` events with their later `tool_result` so the dashboard can surface subagent stats. `status:change` is derived from event flow (user msg → `busy`, `turn_duration` system event or `stop_reason=end_turn` → `idle`).
- **`HistoryScanner`** (`services/history-scanner.ts`) — owns the *historical* sessions cache, independent of live watching. Full scan at boot, then mtime-keyed incremental refresh every 60 s. `setActiveSessionIds()` is called from `index.ts` whenever live sessions change so the history view can show an "is active" flag without duplicating state. Skips the `subagents/` subdir.

The in-memory `sessionStates` map in `index.ts` is the single source of truth for the WebSocket clients. `MAX_MESSAGES = 500` and `toolCalls` capped at 200 — both are ring buffers, intentional, do not unbound them. `sessionMessages` keeps full blocks server-side; the WebSocket and `/api/sessions/:id/messages` strip `blocks` to keep payloads small. The full message body is only returned by `GET /api/sessions/:id/messages/:msgId`, which re-reads the JSONL on demand via `TranscriptWatcher.getMessageDetail`.

### Model / context handling

`cost-calculator.getContextLimit(model)` is the authoritative resolver. Priority:
1. Model string contains `[1m]` (case-insensitive suffix) → 1,000,000.
2. Model is in `extendedContextModels` (populated from `~/.claude/settings.json` env entries whose value matches `[1m]`) → 1,000,000.
3. Normalized model name family matches an `extendedContextFamilies` entry → 1,000,000.
4. Exact match in `MODEL_PRICING` → that `contextWindow`.
5. Substring match either direction in `MODEL_PRICING` → that `contextWindow`.
6. Fallback: 200,000.

`normalizeModelName` strips a leading provider prefix (anything before the last `/`) and a trailing `[1m]`/`[1M]` suffix before lookup. When adding new models, update `MODEL_PRICING` in `config.ts` rather than hardcoding limits elsewhere.

### ESM import convention

The server is pure ESM (`"type": "module"`, tsc with `module: ESNext`, `moduleResolution: bundler`). Source files import each other with explicit `.js` extensions (`from './config.js'`) even though the source is `.ts` — keep this convention or the compiled output will break at runtime.

## Frontend notes

- The Vue app lives in `packages/web/src` with `views/` (Dashboard, History, SessionDetail), `components/` (MessagePanel, MessageItem, ToolPanel, AgentDrawer), and `composables/` (`useWebSocket`, `useSessionMessages`).
- Dev-mode the SPA hits the server at `http://localhost:3456` for REST and WS; production it is served from the same origin via `express.static(publicDir)` so no CORS proxy is needed.
- After editing the web app, `pnpm build:release` is what produces the artifact the published CLI actually serves — `pnpm build` alone won't refresh `packages/server/public`.
