export function strictRunId(id) {
  const literal = String(id || '');
  return /^[a-zA-Z0-9_-]{1,120}$/.test(literal) ? literal : null;
}
