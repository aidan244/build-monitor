#!/usr/bin/env node
// install.js — scaffolds this skill into the current project's ./monitor/ and wires
// the Claude Code hooks that feed it. Run from the project root:
//   node ~/.claude/skills/build-monitor/install.js
// Safe to re-run: never overwrites progress.json, log.jsonl, or an existing hook entry.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = process.cwd();
const DEST = path.join(PROJECT, 'monitor');

const COPY_FILES = ['server.js', 'hook.js', 'update.js', 'translate.js', 'dashboard.html', 'progress.schema.json'];

fs.mkdirSync(DEST, { recursive: true });
for (const f of COPY_FILES) {
  fs.copyFileSync(path.join(SRC, f), path.join(DEST, f));
}
fs.writeFileSync(path.join(DEST, 'package.json'), JSON.stringify({ type: 'module' }, null, 2) + '\n');

const progressPath = path.join(DEST, 'progress.json');
if (!fs.existsSync(progressPath)) {
  const starter = {
    $schema: './progress.schema.json',
    project: path.basename(PROJECT),
    phase: 'P0',
    phases: [{ id: 'P0', title: 'Getting started' }],
    tasks: [],
  };
  fs.writeFileSync(progressPath, JSON.stringify(starter, null, 2) + '\n');
  console.log('created monitor/progress.json (empty — fill in real phases/tasks for this project)');
} else {
  console.log('monitor/progress.json already exists, left untouched');
}

const logPath = path.join(DEST, 'log.jsonl');
if (!fs.existsSync(logPath)) fs.writeFileSync(logPath, '');

// ---- wire hooks into .claude/settings.json, merging rather than clobbering ----
const settingsDir = path.join(PROJECT, '.claude');
const settingsPath = path.join(settingsDir, 'settings.json');
fs.mkdirSync(settingsDir, { recursive: true });
let settings = {};
if (fs.existsSync(settingsPath)) {
  try { settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8')); } catch (e) {
    console.error(`could not parse existing ${settingsPath}: ${e.message}`);
    process.exit(1);
  }
}
settings.hooks ??= {};

const HOOK_CMD = 'node "$CLAUDE_PROJECT_DIR/monitor/hook.js"';
const ENFORCE_CMD = 'MONITOR_ENFORCE=1 node "$CLAUDE_PROJECT_DIR/monitor/hook.js"';
const alreadyWired = (arr) => (arr || []).some((entry) => (entry.hooks || []).some((h) => h.command === HOOK_CMD || h.command === ENFORCE_CMD));

function addHook(event, matcher, command, extra = {}) {
  settings.hooks[event] ??= [];
  if (alreadyWired(settings.hooks[event])) return;
  const block = { hooks: [{ type: 'command', command, ...extra }] };
  if (matcher) block.matcher = matcher;
  settings.hooks[event].push(block);
}

addHook('PostToolUse', 'Edit|Write|MultiEdit|Bash|NotebookEdit', HOOK_CMD, { async: true, timeout: 10 });
addHook('SubagentStart', null, HOOK_CMD, { async: true });
addHook('SubagentStop', null, HOOK_CMD, { timeout: 10 });
addHook('TaskCreated', null, HOOK_CMD, { async: true });
addHook('TaskCompleted', null, HOOK_CMD, { async: true });
addHook('Stop', null, ENFORCE_CMD, { timeout: 10 });

fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');

console.log(`
build-monitor installed into ${path.relative(PROJECT, DEST)}/
hooks wired into ${path.relative(PROJECT, settingsPath)}

Next steps:
  1. Edit monitor/progress.json — list this project's real phases and tasks.
  2. Start the dashboard:  node monitor/server.js   (http://localhost:4545)
  3. Have agents report progress:
       node monitor/update.js <taskId> in_progress "what I'm doing"
       node monitor/update.js <taskId> done "what shipped"
`);
