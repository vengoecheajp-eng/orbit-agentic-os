export function findQuestion(text) {
  const answerIndex = text.lastIndexOf('ORBIT_ANSWER:');
  const latestTurn = answerIndex >= 0 ? text.slice(answerIndex) : text;
  const match = latestTurn.match(/ORBIT_QUESTION:\s*([^\n]+)/i);
  return match ? match[1].trim() : '';
}

export function missingDependencyName(output) {
  const text = String(output || '');
  const match = text.match(/(?:Cannot find package|Could not resolve|Can't resolve)\s+['"]([^'"]+)['"]/i);
  const name = match?.[1]?.trim();
  if (!name || name.startsWith('.') || name.startsWith('/') || name.startsWith('node:')) return null;
  return /^[a-z0-9@][a-z0-9@._/-]*$/i.test(name) ? name : null;
}

export function missingDependencyApprovalQuestion(name) {
  return `Orbit found a missing dependency: ${name}. It is not currently declared by this project. Approve adding it to package.json and installing it inside the isolated workspace?`;
}
export function cleanCommand(cmd) {
  if (!cmd) return '';
  let c = cmd.trim();
  const match = c.match(/^\/bin\/(?:zsh|bash|sh)\s+-l?c\s+["']([\s\S]*)["']$/);
  if (match) c = match[1];
  return c.replace(/\\"/g, '"').replace(/\\\\/g, '\\').trim();
}

export function humanizeCommand(cmd) {
  if (!cmd) return 'Run command';
  const c = cleanCommand(cmd);
  if (/git\s+branch|git\s+status|git\s+diff/i.test(c)) return 'Inspect Git status and branch';
  if (/npm\s+test|vitest|playwright|jest/i.test(c)) return 'Run project tests';
  if (/npm\s+run\s+build|vite\s+build/i.test(c)) return 'Build project for production';
  if (/npm\s+run\s+lint|eslint/i.test(c)) return 'Check code rules (linter)';
  if (/tsc|typecheck/i.test(c)) return 'Check TypeScript types';
  if (/npm\s+install|pnpm\s+add|yarn\s+add/i.test(c)) return 'Install packages and dependencies';
  if (/sed|cat|head|tail|grep|rg/i.test(c)) return 'Inspect files and configuration';
  return c.split('&&')[0].trim().slice(0, 50);
}

export function parseAgentStream(log) {
  if (!log) return { steps: [], formatted: '', currentStep: null };
  const lines = log.split('\n');
  const steps = [];
  const stepsMap = new Map();
  const terminalLines = [];
  let currentStep = null;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    if (rawLine.includes('rmcp::transport::worker') || rawLine.includes('Reading additional input from stdin')) {
      continue;
    }

    if (rawLine.startsWith('[⏹ Process terminated')) {
      terminalLines.push('\n[⏹ Run cancelled by user]\n');
      const stopStep = { id: 'stopped', type: 'stopped', title: 'Run stopped', detail: 'The user stopped this agent run.', status: 'cancelled' };
      steps.push(stopStep);
      currentStep = { action: 'stopped', detail: 'Run stopped by user' };
      continue;
    }

    try {
      const parsed = JSON.parse(rawLine);

      if (parsed.type === 'thread.started') {
          terminalLines.push('🚀 Session started in an isolated workspace');
        continue;
      }
      if (parsed.type === 'turn.started') continue;

      if (parsed.type === 'item.completed' && parsed.item?.type === 'error') {
        const msg = parsed.item.message || '';
        if (msg.includes('skills context budget')) {
          terminalLines.push('ℹ️ Context calibrated for efficient execution.');
        } else {
          terminalLines.push(`⚠️ Note: ${msg}`);
        }
        continue;
      }

      if (parsed.type === 'item.completed' && parsed.item?.type === 'agent_message') {
        const text = parsed.item.text || '';
        terminalLines.push(`\n💬 AGENT:\n${text}\n`);
        const step = {
          id: parsed.item.id || `msg-${steps.length + 1}`,
          type: 'plan',
          title: 'Agent action plan',
          detail: text,
          status: 'completed'
        };
        steps.push(step);
        currentStep = { action: 'message', detail: text.slice(0, 90) };
        continue;
      }

      if (parsed.type === 'item.started' && parsed.item?.type === 'command_execution') {
        const cmd = cleanCommand(parsed.item.command);
        const title = humanizeCommand(cmd);
        terminalLines.push(`⚡ $ ${cmd}`);
        const step = {
          id: parsed.item.id || `cmd-${steps.length + 1}`,
          type: 'command',
          title,
          detail: cmd,
          status: 'running'
        };
        steps.push(step);
        if (parsed.item.id) stepsMap.set(parsed.item.id, step);
        currentStep = { action: 'bash', detail: `Running: ${title}` };
        continue;
      }

      if (parsed.type === 'item.completed' && parsed.item?.type === 'command_execution') {
        const cmd = cleanCommand(parsed.item.command);
        const exitCode = parsed.item.exit_code ?? 0;
        const out = parsed.item.aggregated_output || '';
        const title = humanizeCommand(cmd);

        if (out) {
          const outLines = out.trim().split('\n');
          if (outLines.length > 20) {
            terminalLines.push(outLines.slice(0, 10).join('\n'));
            terminalLines.push(`... [${outLines.length - 15} lines omitted from this summary] ...`);
            terminalLines.push(outLines.slice(-5).join('\n'));
          } else {
            terminalLines.push(out.trim());
          }
        }
        terminalLines.push(`✔ ${title} completed (exit: ${exitCode})\n`);

        const existing = parsed.item.id ? stepsMap.get(parsed.item.id) : null;
        if (existing) {
          existing.status = exitCode === 0 ? 'completed' : 'failed';
          existing.exitCode = exitCode;
          existing.output = out.slice(0, 3000);
        } else {
          steps.push({
            id: parsed.item.id || `cmd-${steps.length + 1}`,
            type: 'command',
            title,
            detail: cmd,
            output: out.slice(0, 3000),
            status: exitCode === 0 ? 'completed' : 'failed',
            exitCode
          });
        }
        currentStep = { action: 'progress', detail: `Completed: ${title}` };
        continue;
      }

      if (parsed.item?.type === 'file_change' || parsed.item?.type === 'file_write') {
        const p = parsed.item.path || parsed.item.file || 'file';
        terminalLines.push(`📝 Changed: ${p}`);
        steps.push({
          id: parsed.item.id || `file-${steps.length + 1}`,
          type: 'file',
          title: `Editing ${p.split('/').pop()}`,
          detail: p,
          status: 'completed'
        });
        currentStep = { action: 'file', detail: `Editing: ${p}` };
        continue;
      }

      if (parsed.type === 'tool_use') {
        const name = parsed.name || 'Tool';
        const input = parsed.input || {};
        if (input.command) {
          const title = humanizeCommand(input.command);
          terminalLines.push(`⚡ $ ${input.command}`);
          steps.push({ id: `tool-${steps.length + 1}`, type: 'command', title, detail: input.command, status: 'completed' });
          currentStep = { action: 'bash', detail: `Running: ${title}` };
        } else if (input.file_path || input.path) {
          const f = input.file_path || input.path;
          terminalLines.push(`🛠️ ${name}: ${f}`);
          steps.push({ id: `file-${steps.length + 1}`, type: 'file', title: `${name === 'Edit' ? 'Editing' : 'Reading'} ${f.split('/').pop()}`, detail: f, status: 'completed' });
          currentStep = { action: 'file', detail: `${name}: ${f}` };
        }
        continue;
      }

      if (parsed.type === 'assistant_message' && parsed.message?.content) {
        const texts = parsed.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
        if (texts) {
          terminalLines.push(`\n💬 AGENT:\n${texts}\n`);
          steps.push({ id: `msg-${steps.length + 1}`, type: 'plan', title: 'Agent update', detail: texts, status: 'completed' });
          currentStep = { action: 'message', detail: texts.slice(0, 90) };
        }
        continue;
      }
    } catch {
      terminalLines.push(rawLine);
      if (rawLine.startsWith('$ ') || rawLine.startsWith('> ')) {
        const c = rawLine.slice(2).trim();
        steps.push({ id: `cmd-${steps.length + 1}`, type: 'command', title: humanizeCommand(c), detail: c, status: 'completed' });
      }
    }
  }

  const lastRunning = [...steps].reverse().find(s => s.status === 'running');
  if (lastRunning) {
    currentStep = { action: 'bash', detail: `Running: ${lastRunning.title}` };
  }

  return { steps, formatted: terminalLines.join('\n'), currentStep };
}

export function extractActiveStep(log) {
  const parsed = parseAgentStream(log);
  return parsed.currentStep;
}
