# build-monitor

A live progress dashboard for a Claude Code build — phases, tasks, and a
plain-English activity feed — backed by two flat files and one Node process.
No dependencies, no build step, no external service.

![status](https://img.shields.io/badge/deps-zero-blue) ![status](https://img.shields.io/badge/node-%3E%3D18-green)

## Why

Watching a long Claude Code build (or a fan-out of sub-agents) usually means
staring at scrollback full of raw tool calls:

```
Bash: cd "/repo" && sed -n '1,200p' research/00-canonical-decisions.md | grep -n ""
```

build-monitor turns that into a live dashboard with two parts:

- **Progress** — phases and tasks (`todo` → `in_progress` → `done`/`blocked`),
  driven by a `progress.json` you define for the build and a small CLI agents
  call to update it.
- **Activity** — every hook-sourced event (file reads/writes, bash commands,
  sub-agent starts/stops, grep/glob/web calls), translated into a sentence at
  render time:

  | Raw event | Activity feed shows |
  |---|---|
  | `Read` on `src/lib/scoring.ts` | Reading `src/lib/scoring.ts` |
  | `Bash: pnpm run test` | Running the test suite |
  | `Bash: git commit -m "add scoring"` | Committing: "add scoring" |
  | `Grep` for `OVR weight` in `src/lib` | Searching for "OVR weight" in `src/lib` |

  Hover any line to see the raw command/path it came from — nothing is
  hidden, just summarized.

## Install as a Claude Code skill

```bash
git clone https://github.com/aidan244/build-monitor ~/.claude/skills/build-monitor
```

Claude Code picks it up automatically; ask it to "set up a build dashboard for
this project" or invoke it directly.

## Use in a project

```bash
node ~/.claude/skills/build-monitor/install.js   # run from the project root
```

Scaffolds `./monitor/`, creates a starter `progress.json`, and wires the
hooks that feed it into `.claude/settings.json` (merged in, nothing
overwritten). Then:

```bash
node monitor/server.js                 # → http://localhost:4545
node monitor/update.js my-task in_progress "starting on the scoring engine"
```

Full details, the hook list, and how to extend the plain-English translator
are in [`SKILL.md`](./SKILL.md).

## How it works

- `hook.js` is wired to Claude Code's `PostToolUse` / `SubagentStart` /
  `SubagentStop` / `TaskCreated` / `TaskCompleted` / `Stop` hooks and appends
  one structured JSON line per event to `log.jsonl` — raw fields (file, cmd,
  pattern, ...), never prose.
- `server.js` watches `progress.json` and `log.jsonl`, and pushes updates to
  the browser over SSE.
- `translate.js` turns a raw log line into a sentence, at render time, in the
  browser — it's a plain ES module the dashboard imports directly, so
  improving the translator's vocabulary needs no rebuild or restart.
- `update.js` is the CLI agents (or you) use to move a task's status or drop a
  freeform note.

## License

MIT
