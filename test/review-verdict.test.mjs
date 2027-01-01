import { describe, expect, it } from 'vitest';
import { normalizedReviewerOutput, safeReviewCheckSummary } from '../review-verdict.mjs';

const reply = body => `\`\`\`json\n${JSON.stringify(body)}\n\`\`\``;

describe('review verdict', () => {
  it('keeps a clean approval and turns a serious finding into changes', () => {
    expect(normalizedReviewerOutput(reply({ verdict: 'approved', summary: 'Looks good.', findings: [] }), ['src/App.jsx']).verdict).toBe('approved');
    const serious = normalizedReviewerOutput(reply({
      verdict: 'approved',
      summary: 'One problem.',
      findings: [{ severity: 'high', message: 'This can break the login.', path: 'src/App.jsx', line: 2 }]
    }), ['src/App.jsx'], { 'src/App.jsx': 10 });
    expect(serious.verdict).toBe('changes_requested');
    expect(serious.findings[0].path).toBe('src/App.jsx');
  });

  it('does not trust a messy answer or a file that was not part of the review', () => {
    expect(normalizedReviewerOutput(reply({ verdict: 'approved', summary: 'Fine.' })).verdict).toBe('inconclusive');
    const outside = normalizedReviewerOutput(reply({
      verdict: 'approved',
      summary: 'Fine.',
      findings: [{ severity: 'low', message: 'Rename this.', path: 'secrets.env', line: 1 }]
    }), ['src/App.jsx']);
    expect(outside.verdict).toBe('inconclusive');
    expect(outside.summary).toMatch(/outside the supplied file set/);
  });

  it('shares only known checks and hides a token inside them', () => {
    const token = `ghp_${'a'.repeat(36)}`;
    const summary = safeReviewCheckSummary({ tests: 'passed', mystery: 'skip', build: `see ${token}` });
    expect(summary.tests).toBe('passed');
    expect(summary.additionalChecks).toMatch(/1 additional check/);
    expect(JSON.stringify(summary)).not.toContain(token);
  });
});
