import { describe, expect, it } from 'vitest';
import { sanitizeGeneratedSvg } from '../svg-safety.mjs';

const drawing = (inside = '<circle cx="20" cy="20" r="8"/>') => `<svg viewBox="0 0 200 200">${inside}</svg>`;

describe('drawing guard', () => {
  it('keeps a plain drawing and removes a local link', () => {
    expect(sanitizeGeneratedSvg(`note ${drawing()} tail`)).toBe(drawing());
    expect(sanitizeGeneratedSvg(drawing('<circle cx="20" cy="20" r="8" href="#dot"/>'))).toBe(drawing('<circle cx="20" cy="20" r="8"/>'));
  });

  it('rejects a drawing that can run, load a page, or miss its frame', () => {
    expect(() => sanitizeGeneratedSvg(drawing('<script>bad</script>'))).toThrow(/disallowed elements/);
    expect(() => sanitizeGeneratedSvg(drawing('<circle onclick="bad"/>'))).toThrow(/disallowed attributes/);
    expect(() => sanitizeGeneratedSvg(drawing('<a href="https://example.com"/>'))).toThrow(/disallowed attributes/);
    expect(() => sanitizeGeneratedSvg('<svg></svg>')).toThrow(/viewBox/);
  });
});
