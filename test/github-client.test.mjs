import { describe, expect, it } from 'vitest';
import { normalizeGithubRepo } from '../github-client.mjs';

describe('github client', () => {
  it('keeps only a safe owner and repo name', () => {
    expect(normalizeGithubRepo('https://github.com/acme/orbit.git')).toBe('acme/orbit');
    expect(normalizeGithubRepo('acme/orbit')).toBe('acme/orbit');
    expect(normalizeGithubRepo('https://evil.example/acme/orbit')).toBe('');
    expect(normalizeGithubRepo('../secret')).toBe('');
  });
});
