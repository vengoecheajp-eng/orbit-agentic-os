import { extname } from 'node:path';
import { editableSourcePath } from './workspace-patch.mjs';

const SOURCE_EXTENSIONS = ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.py'];
const MAX_FILES = 180;
const MAX_PIECES = 40;

export function isSourcePath(file) {
  return editableSourcePath(file) && SOURCE_EXTENSIONS.includes(extname(file).toLowerCase());
}

function takeNames(content, pattern) {
  const names = [];
  for (const match of content.matchAll(pattern)) names.push(match[1]);
  return names;
}

function piecesIn(content) {
  const names = [
    ...takeNames(content, /(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g),
    ...takeNames(content, /(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/g),
    ...takeNames(content, /export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g),
    ...takeNames(content, /^(?:async\s+def|def|class)\s+([A-Za-z_][\w]*)/gm)
  ];
  return [...new Set(names.filter(name => name.length <= 80))].slice(0, MAX_PIECES);
}

function pythonRelative(spec) {
  const dots = spec.match(/^\.+/)?.[0] || '';
  const rest = spec.slice(dots.length).replaceAll('.', '/');
  const up = dots.length <= 1 ? './' : '../'.repeat(dots.length - 1);
  return `${up}${rest}`;
}

function quotedSpecs(content) {
  const specs = [];
  const patterns = [
    /(?:import|export)\s[^'"\n]*?\sfrom\s*['"](\.[^'"]+)['"]/g,
    /import\s*['"](\.[^'"]+)['"]/g,
    /require\(\s*['"](\.[^'"]+)['"]\s*\)/g
  ];
  for (const pattern of patterns) specs.push(...takeNames(content, pattern));
  for (const match of content.matchAll(/^from\s+(\.+[\w.]*)\s+import/gm)) specs.push(pythonRelative(match[1]));
  return specs;
}

function resolveSpec(fromFile, spec, known) {
  const fromParts = fromFile.split('/');
  const baseParts = spec.startsWith('.') ? fromParts.slice(0, -1) : [];
  for (const part of spec.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') baseParts.pop();
    else baseParts.push(part);
  }
  const base = baseParts.join('/');
  const candidates = [base, ...SOURCE_EXTENSIONS.map(extension => base + extension), ...SOURCE_EXTENSIONS.map(extension => `${base}/index${extension}`)];
  return candidates.find(candidate => known.has(candidate)) || '';
}

export function buildSourceGraph(files = []) {
  const list = files.filter(file => file && isSourcePath(file.path) && typeof file.content === 'string').slice(0, MAX_FILES);
  const known = new Set(list.map(file => file.path));
  const nodes = list.map(file => ({
    path: file.path,
    pieces: piecesIn(file.content),
    imports: [...new Set(quotedSpecs(file.content).map(spec => resolveSpec(file.path, spec, known)).filter(Boolean))]
  }));
  return { files: nodes.length, truncated: files.length > MAX_FILES, nodes };
}

export function sourceImpact(graph, paths = []) {
  const wanted = [...new Set(paths.map(path => String(path || '').replace(/\\/g, '/').replace(/^\.\//, '')))].filter(Boolean).slice(0, 40);
  const nodes = graph?.nodes || [];
  const byPath = new Map(nodes.map(node => [node.path, node]));
  const pieces = wanted.map(path => ({ path, names: byPath.get(path)?.pieces || [] }));
  const usedBy = [];
  for (const node of nodes) {
    const hits = node.imports.filter(imported => wanted.includes(imported));
    if (!hits.length || wanted.includes(node.path)) continue;
    usedBy.push({ path: node.path, imports: hits });
  }
  return { paths: wanted, pieces, usedBy: usedBy.slice(0, 40) };
}

export function sourceImpactNote(impact) {
  if (!impact?.paths?.length) return '';
  const pieces = impact.pieces.filter(item => item.names.length).slice(0, 8).map(item => `${item.path} (${item.names.slice(0, 6).join(', ')})`).join('; ');
  const users = impact.usedBy.slice(0, 12).map(item => item.path).join(', ');
  return `\n\nSource map for the selected files. Named pieces: ${pieces || 'none found'}. Other files that ask for these files: ${users || 'none found'}. Look at those files before changing a shared piece.`;
}
