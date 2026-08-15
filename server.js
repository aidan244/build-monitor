#!/usr/bin/env node
// monitor/server.js — zero-dependency live build dashboard. Run: node monitor/server.js  → http://localhost:4545
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.MONITOR_PORT || 4545);
const PROGRESS = path.join(DIR, 'progress.json');
const LOG = path.join(DIR, 'log.jsonl');
const HTML = path.join(DIR, 'dashboard.html');
const TRANSLATE = path.join(DIR, 'translate.js');
const LOG_TAIL = 200;

function readState() {
  let progress = { project: 'unknown', phase: null, phases: [], tasks: [] };
  try { progress = JSON.parse(fs.readFileSync(PROGRESS, 'utf8')); } catch (e) { progress.error = String(e.message); }
  let log = [];
  try {
    const lines = fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean);
    log = lines.slice(-LOG_TAIL).map((l) => { try { return JSON.parse(l); } catch { return { ts: null, level: 'warn', msg: l }; } });
  } catch { /* no log yet */ }
  const t = progress.tasks || [];
  const counts = { todo: 0, in_progress: 0, done: 0, blocked: 0 };
  for (const x of t) counts[x.status] = (counts[x.status] || 0) + 1;
  const pct = t.length ? Math.round((counts.done / t.length) * 100) : 0;
  return { progress, log, counts, pct, serverTime: new Date().toISOString() };
}

// ---- SSE fan-out -----------------------------------------------------------
const clients = new Set();
let lastSig = '';
function broadcast(force = false) {
  const state = readState();
  const sig = JSON.stringify([state.progress, state.log.length, state.log.at(-1)]);
  if (!force && sig === lastSig) return;
  lastSig = sig;
  const payload = `event: state\ndata: ${JSON.stringify(state)}\n\n`;
  for (const res of clients) res.write(payload);
}
let debounce;
const kick = () => { clearTimeout(debounce); debounce = setTimeout(() => broadcast(), 80); };
try { fs.watch(DIR, { persistent: true }, (_e, f) => { if (f === 'progress.json' || f === 'log.jsonl') kick(); }); }
catch (e) { console.warn('fs.watch unavailable, polling only:', e.message); }
setInterval(() => broadcast(), 2000);            // polling fallback (also catches editors that replace inodes)
setInterval(() => { for (const r of clients) r.write(': ping\n\n'); }, 15000);

// ---- HTTP -------------------------------------------------------------------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return fs.createReadStream(HTML).pipe(res);
  }
  if (url.pathname === '/translate.js') {
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
    return fs.createReadStream(TRANSLATE).pipe(res);
  }
  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(readState()));
  }
  if (url.pathname === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('retry: 2000\n\n');
    clients.add(res);
    res.write(`event: state\ndata: ${JSON.stringify(readState())}\n\n`);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/api/log' && req.method === 'POST') {   // optional: curl -d '{"msg":"..."}' localhost:4545/api/log
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      try {
        const e = JSON.parse(body || '{}');
        fs.appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), level: e.level || 'info', src: e.src || 'http', msg: String(e.msg || ''), taskId: e.taskId || null }) + '\n');
        res.writeHead(204); res.end();
      } catch (err) { res.writeHead(400); res.end(String(err.message)); }
    });
    return;
  }
  res.writeHead(404); res.end('not found');
});
server.listen(PORT, '127.0.0.1', () => console.log(`monitor → http://localhost:${PORT}  (watching ${DIR})`));
