#!/usr/bin/env node
// monitor/update.js — agents call this to move a task and append to the log.
//   node monitor/update.js <taskId> <todo|in_progress|done|blocked> "<note>" [--owner name]
//   node monitor/update.js log "<message>" [--owner name] [--level info|warn|error]
//   node monitor/update.js phase <phaseId>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PROGRESS = path.join(DIR, 'progress.json');
const LOG = path.join(DIR, 'log.jsonl');
const STATUSES = ['todo', 'in_progress', 'done', 'blocked'];
const now = () => new Date().toISOString();

const args = process.argv.slice(2);
const flag = (n, d = null) => { const i = args.indexOf(`--${n}`); return i > -1 ? (args.splice(i, 2)[1] ?? d) : d; };
const owner = flag('owner', process.env.MONITOR_OWNER || process.env.CLAUDE_AGENT_NAME || 'agent');
const level = flag('level', 'info');
const [a, b, ...rest] = args;

function log(entry) { fs.appendFileSync(LOG, JSON.stringify({ ts: now(), level: 'info', src: owner, ...entry }) + '\n'); }
function save(p) { p.updatedAt = now(); fs.writeFileSync(PROGRESS + '.tmp', JSON.stringify(p, null, 2)); fs.renameSync(PROGRESS + '.tmp', PROGRESS); }

if (!a || a === '-h' || a === '--help') { console.log('usage: update.js <taskId> <status> "<note>" | log "<msg>" | phase <id>'); process.exit(0); }
const p = JSON.parse(fs.readFileSync(PROGRESS, 'utf8'));

if (a === 'log') { log({ level, msg: [b, ...rest].filter(Boolean).join(' ') }); process.exit(0); }
if (a === 'phase') {
  if (!p.phases.some((x) => x.id === b)) { console.error(`unknown phase ${b}`); process.exit(1); }
  p.phase = b; save(p); log({ msg: `phase → ${b}` }); process.exit(0);
}
const task = p.tasks.find((t) => t.id === a);
if (!task) { console.error(`unknown task "${a}". known: ${p.tasks.map((t) => t.id).join(', ')}`); process.exit(1); }
if (!STATUSES.includes(b)) { console.error(`status must be one of ${STATUSES.join('|')}`); process.exit(1); }
const note = rest.join(' ').trim();
const ts = now();
if (b === 'in_progress' && !task.startedAt) task.startedAt = ts;
if (b === 'done') task.doneAt = ts; else delete task.doneAt;
task.status = b; task.updatedAt = ts; task.owner = owner;
task.notes ??= []; if (note) task.notes.push(note);
// auto-advance phase to the earliest phase with unfinished work
const open = p.phases.find((ph) => p.tasks.some((t) => t.phase === ph.id && t.status !== 'done'));
if (open) p.phase = open.id;
save(p);
log({ taskId: a, level: b === 'blocked' ? 'warn' : 'info', msg: `${a} → ${b}${note ? ': ' + note : ''}` });
console.log(`${a} → ${b}${note ? ' (' + note + ')' : ''}`);
