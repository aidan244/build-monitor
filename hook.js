#!/usr/bin/env node
// monitor/hook.js — Claude Code hook sink. Reads the hook JSON from stdin, appends a
// structured log line, never blocks. Deliberately writes raw fields (cmd, file,
// pattern, ...) rather than a pre-built sentence — the dashboard turns these into
// plain English at render time via translate.js, so the log stays reusable for
// anything else that wants the structured event instead of prose.
// Optional: MONITOR_ENFORCE=1 makes the Stop hook refuse to stop while tasks are
// still open (once; guarded by stop_hook_active).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let h = {};
  try { h = JSON.parse(raw || '{}'); } catch { /* ignore */ }

  const ev = h.hook_event_name || 'unknown';
  const src = h.agent_type ? `${h.agent_type}${h.agent_id ? '#' + h.agent_id.slice(0, 6) : ''}` : 'main';
  const ti = h.tool_input || {};

  const entry = {
    ts: new Date().toISOString(),
    level: ev === 'PostToolUse' ? 'debug' : 'info',
    src,
    ev,
    tool: h.tool_name || null,
    file: ti.file_path || null,
    path: ti.path || null,
    cmd: ti.command || null,
    pattern: ti.pattern || null,
    query: ti.query || null,
    url: ti.url || null,
    description: ti.description || ti.prompt || null,
    agentType: h.agent_type || null,
    text: h.last_assistant_message || null,
    taskSubject: h.task_subject || h.task_id || null,
    stopReason: h.stop_reason || null,
  };
  fs.appendFileSync(path.join(DIR, 'log.jsonl'), JSON.stringify(entry) + '\n');

  if (ev === 'Stop' && process.env.MONITOR_ENFORCE === '1' && !h.stop_hook_active) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(DIR, 'progress.json'), 'utf8'));
      const open = p.tasks.filter((t) => t.status !== 'done' && !(t.status === 'blocked' && (t.notes || []).length));
      if (open.length) {
        process.stdout.write(JSON.stringify({ decision: 'block', reason: `progress.json still has ${open.length} open task(s): ${open.map((t) => `${t.id}[${t.status}]`).join(', ')}. Finish them or mark them blocked with a note via node monitor/update.js, then stop.` }));
      }
    } catch { /* no progress file: don't block */ }
  }
});
