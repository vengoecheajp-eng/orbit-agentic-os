import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { readManifestText, runBaseCommit, sha256 } from '../fingerprint.mjs';
import { createStarterRoom } from '../starter-room.mjs';
import { createTelegramBook } from '../telegram-book.mjs';

const roots = [];

describe('keep going eight', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.ORBIT_TELEGRAM_USER_ID;
  });

  it('turns a package note into a fingerprint and finds the starting commit', () => {
    expect(readManifestText('{"name":"toy"}').name).toBe('toy');
    expect(readManifestText('nope')).toBeNull();
    expect(sha256('hola')).toHaveLength(64);
    const root = mkdtempSync(join(tmpdir(), 'orbit-base-'));
    roots.push(root);
    const work = join(root, 'work');
    mkdirSync(work);
    spawnSync('git', ['init', '-q'], { cwd: work });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: work });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: work });
    spawnSync('git', ['commit', '--allow-empty', '-qm', 'start'], { cwd: work, env: { ...process.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'commit.gpgsign', GIT_CONFIG_VALUE_0: 'false' } });
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: work, encoding: 'utf8' }).stdout.trim();
    expect(runBaseCommit({ worktreePath: work }, { repoPath: work })).toBe(head);
    expect(runBaseCommit({ baseCommit: 'abc', worktreePath: work }, { repoPath: work })).toBe('abc');
  });

  it('keeps Telegram off until the token and the person are set', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-telegram-book-'));
    roots.push(root);
    const book = createTelegramBook({
      stateFile: join(root, 'state.json'),
      conversationsFile: join(root, 'chats.json'),
      readProviderSettings: () => ({ telegramEnabled: true }),
      polling: { active: false }
    });
    expect(book.telegramConfig().enabled).toBe(false);
    process.env.TELEGRAM_BOT_TOKEN = 'token';
    process.env.ORBIT_TELEGRAM_USER_ID = '123456';
    expect(book.telegramConfig().enabled).toBe(true);
    book.writeTelegramState({ offset: 4 });
    expect(book.readTelegramState().offset).toBe(4);
    book.writeTelegramConversations({ 7: ['hola'] });
    expect(book.readTelegramConversations()['7']).toEqual(['hola']);
  });

  it('refuses to build a starter room on top of an existing folder', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-starter-'));
    roots.push(root);
    mkdirSync(join(root, 'toy'));
    const room = createStarterRoom({ projectsRoot: root, generateDefaultMemory: () => 'memory\n' });
    expect(() => room.writeStarterWorkspace({ name: 'Toy' })).toThrow(/already exists/);
  });
});
