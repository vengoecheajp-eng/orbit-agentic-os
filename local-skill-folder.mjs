import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { MAX_SKILL_BUNDLE_BYTES, MAX_SKILL_BUNDLE_FILES } from './skill-box.mjs';
import { fileExtension } from './skill-source.mjs';

export const SKILL_TEXT_EXTENSIONS = new Set([
  '.md', '.mdx', '.txt', '.json', '.yaml', '.yml', '.toml', '.csv', '.xml', '.svg',
  '.sh', '.bash', '.zsh', '.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.css', '.html'
]);
export const SKILL_BINARY_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.docx', '.pptx', '.xlsx']);
export const SKILL_BUNDLE_EXTENSIONS = new Set([...SKILL_TEXT_EXTENSIONS, ...SKILL_BINARY_EXTENSIONS]);
export function loadLocalSkillBundle(mainFile) {
  const root = realpathSync(dirname(mainFile));
  const main = realpathSync(mainFile);
  const candidates = [];
  const visit = (directory, depth = 0) => {
    if (depth > 8 || candidates.length >= MAX_SKILL_BUNDLE_FILES) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (candidates.length >= MAX_SKILL_BUNDLE_FILES) break;
      if (entry.isSymbolicLink()) continue;
      const location = join(directory, entry.name);
      if (entry.isDirectory()) visit(location, depth + 1);
      else if (entry.isFile() && SKILL_BUNDLE_EXTENSIONS.has(fileExtension(entry.name))) candidates.push(realpathSync(location));
    }
  };
  visit(root);
  if (!candidates.includes(main)) candidates.unshift(main);
  const ordered = candidates.sort((a, b) => Number(a !== main) - Number(b !== main) || a.localeCompare(b));
  let totalBytes = 0;
  const files = [];
  for (const file of ordered) {
    if (!file.startsWith(`${root}/`) && file !== main) continue;
    const bytes = readFileSync(file);
    totalBytes += bytes.length;
    if (totalBytes > MAX_SKILL_BUNDLE_BYTES) throw new Error('This local skill package is too large to inspect safely. Reduce it below 500 KB.');
    const binary = SKILL_BINARY_EXTENSIONS.has(fileExtension(file));
    files.push({
      path: relative(root, file).replaceAll('\\', '/') || 'SKILL.md',
      content: bytes.toString(binary ? 'base64' : 'utf8'),
      ...(binary ? { encoding: 'base64', byteSize: bytes.length } : {}),
      contentHash: createHash('sha256').update(bytes).digest('hex'),
      main: file === main
    });
  }
  return { content: readFileSync(main, 'utf8'), files, bundled: files.length > 1 };
}
