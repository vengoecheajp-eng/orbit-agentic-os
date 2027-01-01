import { describe, expect, it } from 'vitest';
import { canonicalSkillFilePath, strictSkillFileBytes, validSkillId } from '../skill-box.mjs';

describe('skill box', () => {
  it('accepts a plain name and rejects one that could escape', () => {
    expect(validSkillId('login-helper')).toBe(true);
    expect(validSkillId('../login')).toBe(false);
    expect(validSkillId('')).toBe(false);
    expect(canonicalSkillFilePath('notes/SKILL.md')).toBe('notes/SKILL.md');
    expect(() => canonicalSkillFilePath('../secret')).toThrow(/unsafe file path/);
    expect(() => canonicalSkillFilePath('/etc/passwd')).toThrow(/unsafe file path/);
    expect(() => canonicalSkillFilePath('CON')).toThrow(/unsafe file path/);
    expect(() => canonicalSkillFilePath('.git/config')).toThrow(/unsafe file path/);
  });

  it('reads text and honest base64, and rejects a fake code', () => {
    expect(strictSkillFileBytes({ content: 'hola' }).toString()).toBe('hola');
    expect(strictSkillFileBytes({ content: 'aG9sYQ==', encoding: 'base64' }).toString()).toBe('hola');
    expect(() => strictSkillFileBytes({ content: '!!!!', encoding: 'base64' })).toThrow(/invalid base64/);
  });
});
