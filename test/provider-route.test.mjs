import { describe, expect, it } from 'vitest';
import { chooseProvider, isSimpleLocalTask } from '../provider-route.mjs';

const helpers = [
  { id: 'local', label: 'Local', mode: 'write' },
  { id: 'claude', label: 'Claude', mode: 'write' },
  { id: 'xai', label: 'Grok', mode: 'plan' },
  { id: 'codex', label: 'Codex', mode: 'write' }
];

describe('provider route', () => {
  it('keeps a small wording change on this computer', () => {
    expect(isSimpleLocalTask('Fix the button label')).toBe(true);
    expect(isSimpleLocalTask('Redesign the payment api')).toBe(false);
    expect(chooseProvider('Fix the button label', 'auto', helpers).provider).toBe('local');
  });

  it('sends careful work to Claude and research to Grok', () => {
    expect(chooseProvider('Review the security of this login', 'auto', helpers).provider).toBe('claude');
    expect(chooseProvider('Compare the latest competitor sources', 'auto', helpers).provider).toBe('xai');
  });

  it('keeps a helper the person picked, and uses another if the favorite is missing', () => {
    expect(chooseProvider('Fix the button label', 'claude', helpers)).toEqual({ provider: 'claude', reason: 'Provider chosen manually.' });
    const route = chooseProvider('Compare the latest competitor sources', 'auto', [{ id: 'codex', label: 'Codex', mode: 'write' }]);
    expect(route.provider).toBe('codex');
    expect(route.reason).toMatch(/under your control/);
  });
});
