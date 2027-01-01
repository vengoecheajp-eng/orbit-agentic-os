import { describe, expect, it } from 'vitest';
import { generateFallbackConciergeReply } from '../concierge-card.mjs';
import { normalizeProjectTasks, projectTaskDetail } from '../project-desk.mjs';

describe('keep going nine', () => {
  it('answers a setup question in plain Spanish', () => {
    const reply = generateFallbackConciergeReply([{ content: 'quiero usar ollama gratis' }], 'es');
    expect(reply).toContain('Ollama');
    expect(reply).toContain('gratuita');
  });

  it('explains one task and keeps a blank title out', () => {
    const tasks = normalizeProjectTasks([{ title: 'Build the login', due: 'Tomorrow', completed: false }, { title: '   ' }]);
    expect(tasks[0][0]).toBe('Build the login');
    expect(tasks).toHaveLength(1);
    const detail = projectTaskDetail({ name: 'Toy', summary: 'a small app' }, tasks[0]);
    expect(detail.title).toBe('Build the login');
    expect(detail.purpose).toContain('Toy');
  });
});
