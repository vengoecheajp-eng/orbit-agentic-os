import { describe, expect, it } from 'vitest';
import { containsSensitiveReviewMaterial, redactReviewText, sanitizeReviewText } from '../review-redaction.mjs';

describe('review redaction', () => {
  it('hides a pasted token and a private key, and keeps a normal sentence', () => {
    const token = 'ghp_' + 'a'.repeat(36);
    const hidden = sanitizeReviewText(`note ${token}\n-----BEGIN ${'PRIVATE'} KEY-----\nsecret\n-----END PRIVATE KEY-----`);
    expect(hidden).not.toContain(token);
    expect(hidden).not.toContain('BEGIN PRIVATE KEY');
    expect(hidden).toContain('[REDACTED TOKEN]');
    expect(hidden).toContain('[REDACTED PRIVATE KEY]');
    expect(sanitizeReviewText('The button should say hello.')).toBe('The button should say hello.');
  });

  it('notices sensitive text and can keep a short excerpt', () => {
    expect(containsSensitiveReviewMaterial('Authorization: Bearer abcdefghijklmnop')).toBe(true);
    expect(containsSensitiveReviewMaterial('plain note')).toBe(false);
    expect(redactReviewText('abcdefghij', 4)).toBe('abcd');
  });
});
