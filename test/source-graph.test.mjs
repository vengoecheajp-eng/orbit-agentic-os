import { describe, expect, it } from 'vitest';
import { buildSourceGraph, sourceImpact, sourceImpactNote } from '../source-graph.mjs';

const files = [
  { path: 'src/store.js', content: 'export function saveItem(item) {\n  return item;\n}\nexport class Shelf {}\n' },
  { path: 'src/screen.jsx', content: 'import { saveItem } from \'./store\';\nexport function Screen() { return saveItem(\'x\'); }\n' },
  { path: 'src/notes.py', content: 'class Note:\n    pass\n\ndef write_note():\n    return Note()\n' },
  { path: '.env', content: 'SECRET=nope\n' }
];

describe('source graph', () => {
  it('names the pieces in a file and who asks for that file', () => {
    const graph = buildSourceGraph(files);
    expect(graph.files).toBe(3);
    expect(graph.nodes.find(node => node.path === 'src/store.js').pieces).toEqual(['saveItem', 'Shelf']);
    const impact = sourceImpact(graph, ['src/store.js']);
    expect(impact.usedBy).toEqual([{ path: 'src/screen.jsx', imports: ['src/store.js'] }]);
    expect(sourceImpactNote(impact)).toContain('src/screen.jsx');
  });

  it('ignores secret files and files that do not ask for the selected one', () => {
    const graph = buildSourceGraph(files);
    expect(graph.nodes.some(node => node.path === '.env')).toBe(false);
    expect(sourceImpact(graph, ['src/notes.py']).usedBy).toEqual([]);
  });
});
