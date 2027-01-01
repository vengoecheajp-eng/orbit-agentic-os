import { describe, expect, it } from 'vitest';
import { projectDirectoryName, starterWorkspaceFiles } from '../starter-workspace.mjs';

describe('starter workspace', () => {
  it('turns a project name into a safe folder name', () => {
    expect(projectDirectoryName('Mi Proyecto!!')).toBe('mi-proyecto');
    expect(projectDirectoryName('!!!')).toBe('orbit-mvp');
    expect(projectDirectoryName('../secret')).toBe('secret');
  });

  it('builds the starter files without a real secret file', () => {
    const files = starterWorkspaceFiles({ name: 'Hello "Orbit"', summary: 'A small start', tasks: [{ title: 'Make the first screen' }, { title: 'Add a button' }] });
    expect(Object.keys(files)).not.toContain('.env');
    expect(files['.env.example']).toMatch(/non-secret/);
    expect(JSON.parse(files['package.json']).name).toBe('hello-orbit');
    expect(files['src/App.jsx']).toContain(JSON.stringify('Hello "Orbit"'));
    expect(files['src/App.jsx']).toContain('Make the first screen');
    expect(files['src/App.jsx']).toContain('Add a button');
  });
});
