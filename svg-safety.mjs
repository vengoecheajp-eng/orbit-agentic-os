export function sanitizeGeneratedSvg(value) {
  const svg = String(value || '').match(/<svg\b[\s\S]*?<\/svg>/i)?.[0];
  if (!svg || svg.length > 50000) throw new Error('The model did not return a valid and safe SVG.');
  if (/<\/?(?:script|foreignObject|iframe|object|embed|image|audio|video|animate|set)\b/i.test(svg)) throw new Error('The SVG included disallowed elements. Try generating another style.');
  if (/\son\w+\s*=|(?:javascript:|data:text|https?:\/\/)/i.test(svg)) throw new Error('The SVG included disallowed attributes. Try generating another style.');
  const cleaned = svg.replace(/\s(?:href|xlink:href|style)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  if (!/viewBox\s*=\s*["']0\s+0\s+200\s+200["']/i.test(cleaned)) throw new Error('The SVG does not have the required viewBox. Try generating another style.');
  return cleaned;
}
