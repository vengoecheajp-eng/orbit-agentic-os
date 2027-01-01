import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { plainProgress, whoDecides } from '../src/work-state.mjs';

const run = { status: 'awaiting_review', gateStatus: 'needs_attention' };

describe('run window wording', () => {
  it('does not say tests failed when there was nothing to run', () => {
    const unchecked = { ...run, gateMessage: 'Completion Gate found no executable build, test, or visual check.' };
    expect(plainProgress(unchecked).tone).toBe('unchecked');
    expect(whoDecides(unchecked).en).toContain('no tests to run');
  });

  it('still reports a real failure', () => {
    expect(plainProgress({ ...run, gateMessage: 'Tests failed.' }).tone).toBe('look');
  });

  it('sends the gate message to the dashboard list, which chooses the wording from it', () => {
    const server = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    expect(server).toMatch(/const fields = \[[^\]]*'gateMessage'/);
  });
});
