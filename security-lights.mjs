export function safeSecurityProjectId(id) {
  const value = String(id || '');
  if (!/^[a-z0-9][a-z0-9_-]{0,100}$/i.test(value)) throw new Error('Invalid project identifier for security evidence.');
  return value;
}
export function rankSecurityChecks(checks) {
  const blocked = checks.filter(check => check.status === 'blocked');
  const warnings = checks.filter(check => ['warning', 'needs_review', 'not_run', 'not_available', 'unknown', 'stale'].includes(check.status));
  return { status: blocked.length ? 'red' : warnings.length ? 'yellow' : 'green', blocked, warnings };
}
export function centerFromSecuritySnapshot(snapshot) {
  const center = JSON.parse(JSON.stringify(snapshot.center));
  center.snapshot = { id: snapshot.id, generatedAt: snapshot.generatedAt, stale: Boolean(center.checks?.some(check => check.stale)) };
  return center;
}
export function securityReviewFor(project) {
  return project?.securityReviews?.privacy || null;
}
export function refreshSecurityGate(center, language = 'en') {
  const ranked = rankSecurityChecks(center.checks || []);
  center.gate = {
    ...center.gate, ...ranked,
    label: ranked.status === 'red' ? (language === 'es' ? 'No lanzar' : 'Do not launch') : ranked.status === 'yellow' ? (language === 'es' ? 'Revisión humana requerida' : 'Human review required') : (language === 'es' ? 'Controles técnicos en verde' : 'Technical checks clear'),
    canLaunch: ranked.status === 'green'
  };
  if (center.checks?.some(check => check.stale)) {
    center.gate.summary = language === 'es'
      ? 'La evidencia de dependencias está desactualizada. Los hallazgos previos siguen vigentes; ejecuta una nueva auditoría antes de lanzar.'
      : 'Dependency evidence is out of date. Previous findings remain in effect; run a fresh audit before launch.';
  }
  for (const mapping of center.frameworkMappings || []) {
    mapping.status = center.checks?.find(check => check.id === mapping.id)?.status || 'needs_review';
  }
  return center;
}
