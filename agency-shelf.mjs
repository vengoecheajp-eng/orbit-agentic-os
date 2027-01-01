import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

const RECOMMENDED_AGENCY_SKILLS = new Set([
  'design-system', 'ui-ux-pro-max', 'context7-mcp', 'find-skills', 'brand', 'slides',
  'engineering-database-optimizer', 'engineering-database-reliability-engineer', 'engineering-backend-architect'
]);
// Metadata only: Orbit never bundles third-party skill instructions. Each source
// still goes through the same download, static scan, and explicit approval flow.
export const RECOMMENDED_SKILL_SOURCES = Object.freeze([
  {
    id: 'strix-security',
    name: 'Strix Security Audits',
    description: 'Security testing workflows for authorized applications and repositories.',
    category: 'Security',
    author: 'Strix',
    license: 'Apache-2.0',
    sourceUrl: 'https://github.com/usestrix/strix',
    learnMore: 'https://github.com/usestrix/strix'
  },
  {
    id: 'context7-docs',
    name: 'Context7 Documentation',
    description: 'Current, version-specific library documentation for implementation tasks.',
    category: 'Development',
    author: 'Upstash',
    license: 'MIT',
    sourceUrl: 'https://github.com/upstash/context7/blob/master/plugins/agent-plugins/context7/skills/context7-mcp/SKILL.md',
    learnMore: 'https://github.com/upstash/context7'
  },
  {
    id: 'openai-docs',
    name: 'OpenAI Documentation',
    description: 'Official OpenAI product and API documentation guidance.',
    category: 'Documentation',
    author: 'OpenAI',
    license: 'See source',
    sourceUrl: 'https://github.com/openai/skills/blob/main/skills/.curated/openai-docs/SKILL.md',
    learnMore: 'https://github.com/openai/skills'
  },
  {
    id: 'claude-seo',
    name: 'Claude SEO',
    description: 'Claude Code SEO workflows for technical audits, schema, content quality, and AI-search readiness. Review its optional browser, API, and model-cost requirements before approval.',
    category: 'SEO & Marketing',
    author: 'Agrici Daniel',
    license: 'MIT',
    sourceUrl: 'https://github.com/AgriciDaniel/claude-seo',
    learnMore: 'https://github.com/AgriciDaniel/claude-seo'
  }
]);
export function localSkillFrontmatter(content) {
  const matched = String(content || '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fields = {};
  if (matched) for (const line of matched[1].split('\n')) {
    const index = line.indexOf(':');
    if (index > 0) fields[line.slice(0, index).trim()] = line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '');
  }
  return fields;
}
export function createAgencyShelf({ directories }) {
  const AGENCY_SKILLS_DIRS = directories;
  function agencySkillsCatalog() {
    const found = [];
    const seenFolders = new Set();
    for (const dir of AGENCY_SKILLS_DIRS) {
      if (!existsSync(dir)) continue;
      try {
        const root = realpathSync(dir);
        const visit = (directory, depth = 0) => {
          if (depth > 5 || found.length >= 150) return;
          for (const entry of readdirSync(directory, { withFileTypes: true })) {
            const location = join(directory, entry.name);
            if (entry.isDirectory()) visit(location, depth + 1);
            else if (entry.isFile() && entry.name === 'SKILL.md') {
              try {
                const actual = realpathSync(location);
                if (!actual.startsWith(`${root}/`)) continue;
                const content = readFileSync(actual, 'utf8');
                const fields = localSkillFrontmatter(content);
                const path = relative(root, actual);
                const folderName = basename(dirname(actual));
                if (seenFolders.has(folderName)) continue;
                seenFolders.add(folderName);
                const isRecommended = RECOMMENDED_AGENCY_SKILLS.has(folderName) || (fields.name && RECOMMENDED_AGENCY_SKILLS.has(fields.name));
                found.push({
                  sourceId: `agency:${path}`,
                  path,
                  rootDir: root,
                  name: fields.name || folderName,
                  description: fields.description || 'Local Agency Agents capability',
                  recommended: Boolean(isRecommended),
                  source: 'Agency Agents · this computer'
                });
              } catch { /* Skip unreadable or unsafe links. */ }
            }
          }
        };
        visit(root);
      } catch { /* Skip unreadable directory */ }
    }
    return found.sort((a, b) => Number(b.recommended) - Number(a.recommended) || a.name.localeCompare(b.name));
  }
  function agencySkillSource(sourceId) {
    if (typeof sourceId !== 'string' || !sourceId.startsWith('agency:')) return null;
    return agencySkillsCatalog().find(skill => skill.sourceId === sourceId) || null;
  }
  return { agencySkillSource, agencySkillsCatalog };
}
