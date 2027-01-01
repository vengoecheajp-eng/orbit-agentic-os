import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findQuestion, humanizeCommand, missingDependencyName, parseAgentStream } from '../agent-notebook.mjs';
import { allowedProjectMemoryStatus, parsePorcelainV2Z } from '../git-notes.mjs';
import { findPreviewDirectory, pathEntryExists, previewCommand } from '../preview-room.mjs';

const roots = [];

describe('several boxes', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('reads the latest question and names a missing package', () => {
    expect(findQuestion('ORBIT_QUESTION: old\nORBIT_ANSWER: yes\nORBIT_QUESTION: which color?')).toBe('which color?');
    expect(missingDependencyName("Cannot find package 'left-pad'")).toBe('left-pad');
    expect(missingDependencyName("Can't resolve './local'")).toBeNull();
    const parsed = parseAgentStream(JSON.stringify({ type: 'item.started', item: { type: 'command_execution', id: '1', command: 'npm test' } }));
    expect(parsed.steps[0].title).toBe('Run project tests');
    expect(humanizeCommand('npm run build')).toBe('Build project for production');
  });

  it('reads a Git status note and allows only the project memory file', () => {
    const ordinary = parsePorcelainV2Z(Buffer.from('1 .M N... 100644 100644 100644 abc def notes.txt\0'));
    expect(ordinary).toEqual([{ kind: 'ordinary', xy: '.M', submodule: 'N...', path: 'notes.txt', originalPath: null }]);
    expect(allowedProjectMemoryStatus([{ kind: 'untracked', xy: '?', submodule: 'N...', path: 'PROJECT_MEMORY.md', originalPath: null }])).toBe(true);
    expect(allowedProjectMemoryStatus(ordinary)).toBe(false);
    expect(() => parsePorcelainV2Z(Buffer.from('1 .M N... oops'))).toThrow(/incomplete/);
  });

  it('finds the app folder and keeps the preview on this computer', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-preview-room-'));
    roots.push(root);
    const app = join(root, 'web');
    mkdirSync(app);
    writeFileSync(join(app, 'package.json'), JSON.stringify({ scripts: { dev: 'next dev' } }));
    expect(findPreviewDirectory(root)).toBe(app);
    const command = previewCommand(app, 4321);
    expect(command.args).toEqual(['run', 'dev', '--', '-H', '127.0.0.1', '-p', '4321', '--webpack']);
    const link = join(root, 'link');
    symlinkSync(app, link);
    expect(pathEntryExists(link)).toBe(true);
  });
});
