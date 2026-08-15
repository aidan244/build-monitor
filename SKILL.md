---
name: build-monitor
description: Set up or use a live build-progress dashboard for a Claude Code project — a phases/tasks tracker fed by hooks, with a plain-English activity feed. Use when the user wants to watch a long-running build or multi-agent fan-out in a browser, wants a "tracker" or "dashboard" for build progress, asks to set one up in a new project, or asks to see what agents are actually doing in human terms rather than raw tool calls.
---

# Build monitor

A small self-hosted dashboard: a phases/tasks progress view plus a live activity
feed, backed by two flat files (`progress.json`, `log.jsonl`) that Claude Code
hooks and your own agents write to as they work. Zero dependencies, no build
step, one Node process.

This is different from the `subagent-monitor` skill: that one is read-only and
reconstructs agent activity after the fact from Claude Code's own transcripts,
with no setup. This one is push-based — it needs hooks wired into the project
and a `progress.json` that reflects real phases/tasks you define — in exchange
it tracks *your* task breakdown, not just tool calls, and works for any process
that wants to report progress (not only sub-agents).

## Set up in a project

From the project root:

```bash
node ~/.claude/skills/build-monitor/install.js
```

This copies `monitor/{server.js,hook.js,update.js,translate.js,dashboard.html,progress.schema.json}`
into `./monitor/`, creates a starter `monitor/progress.json` if one doesn't
already exist, and wires the hooks below into `.claude/settings.json` (merging
in, never overwriting existing hooks). Safe to re-run.

After installing, replace the placeholder phase/tasks in `monitor/progress.json`
with the real breakdown for this build — an id, title, phase and status
(`todo|in_progress|done|blocked`) per task. See `progress.schema.json`.

## Run it

```bash
node monitor/server.js                 # → http://localhost:4545
MONITOR_PORT=9000 node monitor/server.js
```

Binds to `127.0.0.1` only. Polls the two files every 2s and pushes over SSE, so
the page updates itself — no refresh needed.

## Report progress

Agents (or you) call `update.js` to move a task or drop a freeform note:

```bash
node monitor/update.js <taskId> in_progress "what I'm doing"
node monitor/update.js <taskId> done "what shipped"
node monitor/update.js <taskId> blocked "why, and on what"
node monitor/update.js log "freeform note"
node monitor/update.js phase P1
```

If a project's system prompt or `CLAUDE.md` directs sub-agents to call this as
they work, the task list becomes a real-time plan, not just a hook feed.

## The hooks

`install.js` wires `PostToolUse`, `SubagentStart`, `SubagentStop`,
`TaskCreated`, `TaskCompleted` and `Stop` to `monitor/hook.js`, which appends
one structured JSON line per event to `log.jsonl` — tool name, file path,
command, grep pattern, etc., not prose. Setting `MONITOR_ENFORCE=1` on the
`Stop` hook (the default `install.js` wires in) makes the main agent's Stop
hook refuse to end the turn while `progress.json` still has open tasks —
strip that env var from the `Stop` entry in `.claude/settings.json` if you
don't want that.

## Plain-English activity feed

`log.jsonl` entries are raw and structured on purpose — `hook.js` never
prettifies anything, it just records what happened. `translate.js` turns each
entry into a sentence at *render* time (`dashboard.html` imports it as an ES
module, served by `server.js` at `/translate.js`), so:

- A `Read` on `src/lib/scoring.ts` reads as "Reading `src/lib/scoring.ts`".
- A `Bash` call running `pnpm run test` reads as "Running the test suite";
  `git commit -m "..."` reads as `Committing: "..."`; an unrecognized command
  falls back to a trimmed `Ran: <command>`.
- A `Grep` for a pattern reads as `Searching for "pattern" in path`.
- Manual `update.js log "..."` notes and task-status changes pass through
  unchanged — they're already human-authored.

The raw detail (command, file, pattern, ...) is kept as the row's `title`
attribute, so hovering a translated line still shows exactly what ran.
Translating at render time (rather than baking prose into `log.jsonl` at write
time) means old log lines re-translate automatically if `translate.js` gets
better, and the underlying event log stays structured data instead of frozen
sentences.

To extend the vocabulary — a tool or command shape it doesn't recognize yet —
edit `translate.js` in this skill directory (or the copy under a project's
`monitor/`, if you want a one-off change there instead) and add a case; no
other file needs to change.

## Files

- `server.js` — HTTP + SSE server. Serves `dashboard.html`, `translate.js`,
  `/api/state`, `/events`, and accepts `POST /api/log`.
- `hook.js` — Claude Code hook sink; stdin → one JSON line appended to
  `log.jsonl`.
- `update.js` — CLI for agents to move tasks/phases and drop log lines.
- `translate.js` — raw log entry → plain-English sentence. Pure, no deps,
  shared between hook.js's data shape and the dashboard's renderer.
- `dashboard.html` — the whole UI, one file, dark/light via
  `prefers-color-scheme`.
- `progress.schema.json` — the shape of `progress.json`.
- `install.js` — scaffolds all of the above into a project and wires hooks.

## Notes

- The dashboard never blocks a hook — `hook.js` always appends and exits;
  errors reading `progress.json` show up as an `error` field in `/api/state`
  rather than crashing the server.
- `install.js` merges into `.claude/settings.json` rather than overwriting it,
  and skips hooks that already reference `monitor/hook.js`, so re-running it
  after editing other hooks in that file won't duplicate anything.
- No token counts, no cost estimates — this tracks task/phase state and raw
  tool activity, not model spend. Pair with the `subagent-monitor` skill for
  that.
