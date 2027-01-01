import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { safeSecurityProjectId } from './security-lights.mjs';

export function createSecurityFile({ evidenceDirectory }) {
  const EVIDENCE_DIR = evidenceDirectory;
  function securitySnapshotPath(projectId) {
    const directory = join(EVIDENCE_DIR, 'security');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    return join(directory, `${safeSecurityProjectId(projectId)}.json`);
  }
  function readSecuritySnapshot(project) {
    try {
      const snapshot = JSON.parse(readFileSync(securitySnapshotPath(project.id), 'utf8'));
      return snapshot?.projectId === project.id && snapshot?.center ? snapshot : null;
    } catch { return null; }
  }
  function writeSecuritySnapshot(project, center, dependencyAudit = null) {
    const snapshot = {
      version: 1, id: randomUUID(), projectId: project.id, generatedAt: new Date().toISOString(),
      evidenceFingerprint: center.repository?.evidenceFingerprint || null,
      exposureFingerprint: createHash('sha256').update(JSON.stringify(center.runtime || {})).digest('hex'),
      dependencyAudit, center
    };
    writeFileSync(securitySnapshotPath(project.id), `${JSON.stringify(snapshot, null, 2)}\n`, { mode: 0o600 });
    chmodSync(securitySnapshotPath(project.id), 0o600);
    return snapshot;
  }
  return { readSecuritySnapshot, securitySnapshotPath, writeSecuritySnapshot };
}
