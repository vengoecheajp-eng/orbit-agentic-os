import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { boardVerdict, evaluationSummary, evaluationVerdict, normalizeProjectBrain, reliabilityBoard, scanProjectCompatibility } from '../project-intelligence.mjs';
import { grokSeat } from '../helper-seat.mjs';

describe('project intelligence', () => {
  it('reports runtime configuration without reading instructions or MCP secrets', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-intelligence-'));
    try {
      mkdirSync(join(root, '.agents', 'skills', 'safe-skill'), { recursive: true });
      mkdirSync(join(root, '.github', 'workflows'), { recursive: true });
      writeFileSync(join(root, 'AGENTS.md'), 'Do not expose this content.');
      writeFileSync(join(root, '.mcp.json'), '{"token":"never-returned"}');
      writeFileSync(join(root, '.agents', 'skills', 'safe-skill', 'SKILL.md'), '# Skill');
      writeFileSync(join(root, '.github', 'workflows', 'verify.yml'), 'name: verify');
      const report = scanProjectCompatibility(root);
      expect(report.files.find(file => file.id === 'agents')?.found).toBe(true);
      expect(report.skillLocations.find(item => item.path === '.agents/skills')?.skills).toBe(1);
      expect(report.mcpFiles).toEqual(['.mcp.json']);
      expect(JSON.stringify(report)).not.toContain('never-returned');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('adds missing brain sections without removing existing notes', () => {
    const brain = normalizeProjectBrain('# Project Brain\n\nKeep this decision.', { name: 'Demo', summary: 'Ship safely' }, { stack: 'React' });
    expect(brain).toContain('Keep this decision.');
    expect(brain).toContain('## Goals & Success Criteria');
    expect(brain).toContain('## Decision Log');
  });

  it('summarizes model evaluation evidence rather than choosing a winner', () => {
    expect(evaluationSummary([{ status: 'awaiting_review', gateStatus: 'verified_ready', estimatedCostUsd: 0.2 }, { status: 'failed', gateStatus: 'needs_attention', estimatedCostUsd: 0 }])).toEqual({ total: 2, complete: true, verified: 1, attention: 1, estimatedCostUsd: 0.2 });
  });

  it('keeps a scoreboard of who passed the checks, without grading unfinished plans', () => {
    const board = reliabilityBoard([
      { provider: 'xai', model: 'grok-4', status: 'awaiting_review', gateStatus: 'verified_ready' },
      { provider: 'xai', model: 'grok-4', status: 'failed', gateStatus: 'needs_attention' },
      { provider: 'local', model: 'qwen', status: 'completed', gateStatus: null },
      { provider: 'local', model: 'qwen', status: 'running' }
    ]);
    expect(board[0]).toMatchObject({ provider: 'xai', model: 'grok-4', passed: 1, failed: 1, passRate: 50 });
    expect(board.find(row => row.provider === 'local')).toMatchObject({ passed: 0, failed: 0, ungraded: 1, working: 1, passRate: null });
  });

  it('says which helper to keep when the tests pick one', () => {
    const verdict = evaluationVerdict([
      { provider: 'xai', model: 'grok-4', id: 'run-grok', status: 'awaiting_review', gateStatus: 'verified_ready' },
      { provider: 'claude', model: 'sonnet', status: 'failed', gateStatus: 'needs_attention' }
    ]);
    expect(verdict.es).toBe('Grok (grok-4) pasó las pruebas. Los demás no. Ese es el que te conviene.');
    expect(verdict.winnerId).toBe('run-grok');
    expect(evaluationVerdict([{ provider: 'local', status: 'running' }]).es).toContain('Todavía');
    expect(grokSeat([{ id: 'xai', available: false }]).es).toContain('apagado');
    expect(grokSeat([{ id: 'xai', available: true }]).ready).toBe(true);
    expect(boardVerdict([
      { provider: 'xai', model: 'grok-4', passRate: 80, judged: 5 },
      { provider: 'claude', model: 'sonnet', passRate: 40, judged: 5 }
    ]).es).toContain('Grok');
  });
});
