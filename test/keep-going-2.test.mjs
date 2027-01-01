import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createDependencyReader } from '../dependency-reader.mjs';
import { calculateRealProgress, createHomeCards } from '../home-cards.mjs';
import { createModelChoice } from '../model-choice.mjs';

const roots = [];
const sha256 = text => createHash('sha256').update(text).digest('hex');

describe('keep going again', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
    delete process.env.ORBIT_AUTHORIZED_PHONE;
    delete process.env.ORBIT_PUBLIC_URL;
    delete process.env.TWILIO_AUTH_TOKEN;
  });

  it('reads a package file and refuses a shortcut', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-dep-reader-'));
    roots.push(root);
    writeFileSync(join(root, 'package.json'), '{"dependencies":{"left-pad":"1.0.0"}}\n');
    const reader = createDependencyReader({ mergeGit() { throw new Error('not used'); }, sha256 });
    const record = reader.dependencyFileRecord(root, 'package.json');
    expect(record.snapshot.ecosystem).toBe('npm');
    expect(record.snapshot.sha256).toHaveLength(64);
    symlinkSync(join(root, 'package.json'), join(root, 'package-lock.json'));
    expect(() => reader.dependencyFileRecord(root, 'package-lock.json')).toThrow(/symbolic links/);
  });

  it('picks the saved model and rejects a sneaky model name', () => {
    const choice = createModelChoice({
      CLAUDE_MODEL: 'sonnet',
      CLOUD_PLAN_PROVIDERS: { xai: true },
      DEFAULT_CODEX_MODEL: 'gpt',
      catalogDefault: (_provider, fallback) => fallback,
      cloudPlanConfig: () => ({ model: 'grok-4' }),
      readProviderSettings: () => ({ claudeModel: 'opus' }),
      resolveLocalModel: () => 'local-coder'
    });
    expect(choice.providerRunModel('claude')).toBe('opus');
    expect(choice.providerRunModel('xai')).toBe('grok-4');
    expect(choice.isCloudPlanProvider('xai')).toBe(true);
    expect(choice.requestedRunModel('claude', 'auto')).toBe('opus');
    expect(() => choice.requestedRunModel('claude', '--help')).toThrow(/valid model ID/);
  });

  it('counts finished tasks and only turns WhatsApp on when the door is complete', () => {
    expect(calculateRealProgress({ tasks: [['a', '', true], ['b', '', false]] })).toBe(50);
    expect(calculateRealProgress({ mode: 'connected', tasks: [] })).toBe(25);
    const cards = createHomeCards({ readProviderSettings: () => ({ whatsappEnabled: true }) });
    expect(cards.whatsappConfig().enabled).toBe(false);
    process.env.ORBIT_AUTHORIZED_PHONE = '+1 (407) 555-0100';
    process.env.ORBIT_PUBLIC_URL = 'https://orbit.example';
    process.env.TWILIO_AUTH_TOKEN = 'token';
    const ready = cards.whatsappConfig();
    expect(ready.enabled).toBe(true);
    expect(ready.webhookUrl).toBe('https://orbit.example/api/webhooks/twilio-whatsapp');
  });
});
