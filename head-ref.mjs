export function validStoredHeadRef(ref) {
  const literal = String(ref || '');
  return /^refs\/heads\/[A-Za-z0-9][A-Za-z0-9._\/-]{0,240}$/.test(literal)
    && !literal.includes('..')
    && !literal.includes('@{')
    && !literal.endsWith('.')
    && !literal.endsWith('/');
}
