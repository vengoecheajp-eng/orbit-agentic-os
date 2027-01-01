import { describe, expect, it } from 'vitest';
import { fileExtension, githubContentPath, githubRawSkillLocation, githubRepositoryFromUrl, skillCandidateScore, validateGithubSkillUrl } from '../skill-source.mjs';

describe('skill source', () => {
  it('turns a GitHub file link into a raw file and rejects a stranger', () => {
    const raw = validateGithubSkillUrl('https://github.com/orbit/skills/blob/main/skills/login/SKILL.md');
    expect(raw.hostname).toBe('raw.githubusercontent.com');
    expect(raw.pathname).toBe('/orbit/skills/main/skills/login/SKILL.md');
    expect(validateGithubSkillUrl('https://raw.githubusercontent.com/orbit/skills/main/skill.json').hostname).toBe('raw.githubusercontent.com');
    expect(() => validateGithubSkillUrl('https://example.com/SKILL.md')).toThrow(/Only github.com/);
    expect(() => validateGithubSkillUrl('https://github.com/orbit/skills/blob/main/readme.txt')).toThrow(/\.md or \.json/);
  });

  it('reads the owner, the file place, and which note comes first', () => {
    expect(githubRepositoryFromUrl('https://github.com/orbit/skills.git')).toEqual({ owner: 'orbit', repo: 'skills' });
    expect(githubRepositoryFromUrl('https://example.com/orbit/skills')).toBeNull();
    expect(githubRawSkillLocation(new URL('https://raw.githubusercontent.com/orbit/skills/main/skills/login/SKILL.md'))).toEqual({
      owner: 'orbit', repo: 'skills', branch: 'main', path: 'skills/login/SKILL.md'
    });
    expect(fileExtension('Notes.MD')).toBe('.md');
    expect(githubContentPath('skills/my note.md')).toBe('skills/my%20note.md');
    expect(skillCandidateScore('SKILL.md')).toBeLessThan(skillCandidateScore('docs/SKILL.md'));
  });
});
