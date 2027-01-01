import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectBrain } from '../project-brain.mjs';
import { rankSecurityChecks, refreshSecurityGate, safeSecurityProjectId } from '../security-lights.mjs';
import { createTelegramDesk } from '../telegram-desk.mjs';

const roots = [];
const projects = [{ id: 'app-1', name: 'My App', summary: 'A small app', next: 'Fix login', progress: 20 }];
const desk = createTelegramDesk({ readProjects: () => projects });
const brain = createProjectBrain({
  unsafeProjectMemory(message) { return Object.assign(new Error(message), { code: 'ORBIT_UNSAFE_PROJECT_MEMORY' }); },
  skillFileIdentity: stat => ({ dev: String(stat.dev), ino: String(stat.ino) }),
  sameSkillFileIdentity: (stat, expected) => Boolean(expected) && String(stat.dev) === String(expected.dev) && String(stat.ino) === String(expected.ino)
});

describe('more boxes', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('understands a Telegram task and lists the projects', () => {
    expect(desk.telegramProjectAndPrompt('My App: fix the login button')).toEqual({ project: projects[0], prompt: 'fix the login button' });
    expect(desk.isTelegramProjectTask('/task my app: hello')).toBe(true);
    expect(desk.isTelegramProjectTask('hello there')).toBe(false);
    expect(desk.telegramProjectsSummary()).toContain('My App');
    expect(desk.telegramProjectContext()[0].next).toBe('Fix login');
  });

  it('turns security checks into a traffic light', () => {
    expect(safeSecurityProjectId('app-1')).toBe('app-1');
    expect(() => safeSecurityProjectId('../secret')).toThrow(/Invalid project identifier/);
    expect(rankSecurityChecks([{ status: 'passed' }]).status).toBe('green');
    expect(rankSecurityChecks([{ status: 'warning' }]).status).toBe('yellow');
    const center = refreshSecurityGate({ checks: [{ id: 'deps', status: 'blocked' }], gate: {}, frameworkMappings: [{ id: 'deps' }] }, 'es');
    expect(center.gate.status).toBe('red');
    expect(center.gate.label).toBe('No lanzar');
    expect(center.gate.canLaunch).toBe(false);
  });

  it('reads the app stack and writes the first project memory', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-project-brain-'));
    roots.push(root);
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { react: '1', next: '1' }, scripts: { dev: 'next dev', test: 'vitest' } }));
    const scan = brain.scanProjectStack(root);
    expect(scan.stack).toContain('React');
    expect(scan.stack).toContain('Next.js');
    const memory = brain.generateDefaultMemory({ name: 'My App', repoPath: root, summary: 'A small app', next: 'Fix login', tasks: [['Login', '', true]] });
    expect(memory).toContain('# Project Memory: My App');
    expect(memory).toContain('npm run dev');
    expect(memory).toContain('- Completed: Login');
    expect(memory.startsWith('# Project Memory')).toBe(true);
  });
});
