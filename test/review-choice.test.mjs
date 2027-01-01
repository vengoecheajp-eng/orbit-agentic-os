import { describe, expect, it } from 'vitest';
import { isDirectReviewProvider, reviewMode } from '../review-choice.mjs';

describe('review choice', () => {
  it('lets a local helper, Gemini, DeepSeek, or a cloud reviewer look', () => {
    const cloud = provider => provider === 'xai';
    expect(isDirectReviewProvider('local', cloud)).toBe(true);
    expect(isDirectReviewProvider('gemini', cloud)).toBe(true);
    expect(isDirectReviewProvider('deepseek', cloud)).toBe(true);
    expect(isDirectReviewProvider('xai', cloud)).toBe(true);
    expect(isDirectReviewProvider('codex', cloud)).toBe(false);
  });

  it('only allows off, advisory, or required', () => {
    expect(reviewMode('')).toBe('off');
    expect(reviewMode('required')).toBe('required');
    expect(() => reviewMode('maybe')).toThrow(/off, advisory, or required/);
  });
});
