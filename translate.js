// translate.js — turns one raw log.jsonl entry into a plain-English sentence.
// Pure, dependency-free, and runs unmodified in both the browser (dashboard.html
// imports it as an ES module) and Node (a future CLI could reuse it). Keep it
// free of Node/DOM-only APIs so both stay in sync from this single file.

function cut(s, n = 140) {
  if (!s) return '';
  const t = String(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function shortenPath(p) {
  if (!p) return '';
  const cleaned = String(p).replace(/^['"]|['"]$/g, '');
  const parts = cleaned.split('/').filter(Boolean);
  return parts.length > 2 ? '…/' + parts.slice(-2).join('/') : cleaned;
}

// Best-effort classifier for raw shell commands. Order matters — first match wins.
function classifyBash(raw) {
  let cmd = (raw || '').trim();
  if (!cmd) return 'Ran a shell command';
  cmd = cmd.replace(/^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/, '');
  const first = cmd.split(/&&|;|\|/)[0].trim();

  if (/^git\s+commit\b/.test(first)) {
    const m = cmd.match(/-m\s+"([^"]{1,80})"/) || cmd.match(/-m\s+'([^']{1,80})'/);
    return m ? `Committing: "${m[1]}"` : 'Committing changes';
  }
  if (/^git\s+push\b/.test(first)) return 'Pushing to the remote';
  if (/^git\s+(pull|fetch)\b/.test(first)) return 'Pulling the latest changes';
  if (/^git\s+(status|diff|log|show)\b/.test(first)) return 'Checking git history/status';
  if (/\b(pnpm|npm|yarn)\s+(run\s+)?(test|vitest)\b/.test(cmd)) return 'Running the test suite';
  if (/\bplaywright\b/.test(cmd)) return 'Running end-to-end tests';
  if (/\b(pnpm|npm|yarn)\s+(run\s+)?build\b|\bvite\s+build\b/.test(cmd)) return 'Building the app';
  if (/\b(pnpm|npm|yarn)\s+(run\s+)?(dev|start)\b/.test(cmd)) return 'Starting the dev server';
  if (/\btsc\b|\btypecheck\b/.test(cmd)) return 'Type-checking the code';
  if (/\beslint\b|\bbiome\s+(check|lint)\b/.test(cmd)) return 'Linting the code';
  if (/\b(pnpm|npm|yarn)\s+(add|install)\b/.test(cmd)) return 'Installing dependencies';
  if (/monitor[\\/]update\.js/.test(cmd)) return 'Updating build progress';
  if (/^mkdir\b/.test(first)) return 'Creating a directory';
  if (/^rm\s/.test(first)) return 'Deleting files';
  if (/^mv\s/.test(first)) return 'Moving/renaming files';
  if (/^cp\s/.test(first)) return 'Copying files';
  if (/^find\s/.test(first)) return 'Looking through the project files';
  if (/^(curl|wget)\s/.test(first)) {
    const m = cmd.match(/https?:\/\/\S+/);
    return m ? `Fetching ${m[0]}` : 'Fetching a URL';
  }
  const grepM =
    cmd.match(/\b(?:grep|rg)\s+(?:-\w+\s+)*"([^"]{1,60})"(?:\s+(\S+))?/) ||
    cmd.match(/\b(?:grep|rg)\s+(?:-\w+\s+)*'([^']{1,60})'(?:\s+(\S+))?/);
  if (grepM) return `Searching${grepM[2] ? ' ' + shortenPath(grepM[2]) : ''} for "${grepM[1]}"`;
  const readM = cmd.match(/\b(?:cat|head|tail|sed\s+-n[^|]*?)\s+(?:-\S+\s+)*['"]?([\w./-]+\.\w+)['"]?/);
  if (readM) return `Reading ${shortenPath(readM[1])}`;
  if (/^ls\b/.test(first)) return 'Listing files';
  return `Ran: ${cut(first, 70)}`;
}

function translateTool(e) {
  const tool = e.tool || '';
  switch (tool) {
    case 'Read':
      return `Reading ${shortenPath(e.file)}`;
    case 'Write':
      return `Writing ${shortenPath(e.file)}`;
    case 'Edit':
    case 'MultiEdit':
      return `Editing ${shortenPath(e.file)}`;
    case 'NotebookEdit':
      return `Editing notebook ${shortenPath(e.file)}`;
    case 'Grep':
      return `Searching for "${e.pattern || ''}"${e.path ? ' in ' + shortenPath(e.path) : ''}`;
    case 'Glob':
      return `Listing files matching ${e.pattern || ''}${e.path ? ' in ' + shortenPath(e.path) : ''}`;
    case 'WebFetch':
      return `Reading ${e.url || 'a URL'}`;
    case 'WebSearch':
      return `Searching the web for "${e.query || ''}"`;
    case 'TodoWrite':
      return 'Updating the task list';
    case 'Task':
      return `Delegating to a sub-agent${e.description ? ': ' + cut(e.description, 100) : ''}`;
    case 'Bash':
      return classifyBash(e.cmd);
    default:
      return tool ? `Used ${tool}` : 'Did something';
  }
}

// entry is one parsed line from log.jsonl. Manual entries (from update.js — task
// status changes, freeform log lines) are already plain English and pass through
// untouched. Hook-sourced entries (raw Claude Code tool-call events) get translated.
export function translate(e) {
  if (!e || typeof e !== 'object') return '';
  if (!e.ev) return e.msg || '';

  const hasStructuredFields =
    e.cmd !== undefined || e.file !== undefined || e.path !== undefined ||
    e.pattern !== undefined || e.url !== undefined || e.query !== undefined ||
    e.description !== undefined;
  if (!hasStructuredFields) return e.msg || e.ev; // written before the translator existed

  switch (e.ev) {
    case 'PostToolUse':
      return translateTool(e);
    case 'SubagentStart':
      return 'Sub-agent started';
    case 'SubagentStop':
      return `Finished${e.text ? ' — ' + cut(e.text, 140) : ''}`;
    case 'Stop':
      return `Paused${e.stopReason ? ' (' + e.stopReason + ')' : ''}${e.text ? ' — ' + cut(e.text, 140) : ''}`;
    case 'TaskCreated':
      return `New task: ${cut(e.taskSubject, 140)}`;
    case 'TaskCompleted':
      return `Task completed: ${cut(e.taskSubject, 140)}`;
    default:
      return e.msg || e.ev;
  }
}
