// Extracted from server.mjs. Shared server state is passed in explicitly.
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { summarizeInstallError } from './dependency-gate.mjs';
import { ownedSpawnOptions } from './execution-ownership.mjs';
import { attachPreviewDependencies, previewCommand } from './preview-room.mjs';
import { commandExists } from './tool-check.mjs';

export function registerPreviewRoutes({ app, attachPreviewProcessObservers, authorizePreviewDependencies, availablePreviewPort, cleanupPreview, cleanupPreviewTunnel, cloudflaredStatus, dependencySetupRequest, ensureProjectDependencies, installCloudflared, latestPreviewSource, previewTunnels, previews, projectDependencySetupPlans, readProjects, restrictedExecutionEnv, stopPreviewProcess, waitForPreview, waitForPreviewTunnel }) {
app.get('/api/projects/:id/preview', (req, res) => {
  const preview = previews.get(req.params.id);
  if (!preview || preview.process.exitCode !== null) return res.json({ running: false });
  res.json({ running: true, url: preview.url, source: preview.source, runId: preview.runId });
});
app.get('/api/projects/:id/preview-status', (req, res) => {
  const project = readProjects().find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const preview = previews.get(project.id);
  const running = Boolean(preview && preview.process.exitCode === null);
  res.json({ available: Boolean(project.repoPath || project.deployedUrl), running, url: running ? preview.url : project.deployedUrl || null, mode: running ? 'local' : project.deployedUrl ? 'deployed' : null });
});
app.get('/api/projects/:id/preview-share', (req, res) => {
  const tunnel = previewTunnels.get(req.params.id);
  if (!tunnel || tunnel.process.exitCode !== null) return res.json({ running: false, url: null });
  res.json({ running: true, url: tunnel.url || null, startedAt: tunnel.startedAt });
});
app.get('/api/tools/cloudflared', (_req, res) => res.json(cloudflaredStatus()));
app.post('/api/tools/cloudflared/install', async (req, res) => {
  if (req.body?.consent !== true) return res.status(400).json({ error: 'Explicit consent is required before Orbit installs Cloudflare Tunnel.' });
  try { res.json(await installCloudflared()); }
  catch (error) { res.status(422).json({ error: error.message }); }
});
app.post('/api/projects/:id/preview-share', async (req, res) => {
  const project = readProjects().find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const preview = previews.get(project.id);
  if (!preview || preview.process.exitCode !== null) return res.status(409).json({ error: 'Start the local preview before sharing it.' });
  const existing = previewTunnels.get(project.id);
  if (existing?.process.exitCode === null && existing.url) return res.json({ running: true, url: existing.url, startedAt: existing.startedAt });
  if (!commandExists('cloudflared')) return res.status(422).json({ error: 'Cloudflare Tunnel is not installed. Install cloudflared first, then try again.' });
  const child = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', preview.url], { stdio: ['ignore', 'pipe', 'pipe'] });
  const tunnel = { process: child, url: null, startedAt: new Date().toISOString(), log: '' };
  previewTunnels.set(project.id, tunnel);
  const capture = chunk => {
    const text = String(chunk);
    tunnel.log = `${tunnel.log}${text}`.slice(-8000);
    const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (match) tunnel.url = match[0];
  };
  child.stdout.on('data', capture); child.stderr.on('data', capture);
  child.once('error', () => cleanupPreviewTunnel(project.id, tunnel));
  child.once('close', () => cleanupPreviewTunnel(project.id, tunnel));
  try {
    const url = await waitForPreviewTunnel(tunnel);
    res.status(201).json({ running: true, url, startedAt: tunnel.startedAt });
  } catch (error) {
    cleanupPreviewTunnel(project.id, tunnel);
    res.status(422).json({ error: error.message });
  }
});
app.delete('/api/projects/:id/preview-share', (req, res) => {
  cleanupPreviewTunnel(req.params.id);
  res.json({ ok: true });
});
app.post('/api/projects/:id/dependencies/prepare', async (req, res) => {
  const project = readProjects().find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  if (req.body?.consent !== true) return res.status(400).json({ error: 'Explicit approval is required before Orbit installs project dependencies.' });
  const plans = projectDependencySetupPlans(project);
  if (!plans.length) return res.json({ ok: true, message: 'Project dependencies are already available.', results: [] });
  const setupRequest = dependencySetupRequest(project, plans);
  if (req.body?.hash !== setupRequest.hash) return res.status(409).json({ error: 'The dependency setup changed. Review the current commands and files before approving.', setupHash: setupRequest.hash, setupPlans: plans, setupInputs: setupRequest.inputs });
  const results = await ensureProjectDependencies(project, plans, null, { allowScripts: req.body?.allowScripts === true, allowPackageCode: req.body?.allowPackageCode === true, approvedHash: setupRequest.hash });
  const failed = results.filter(item => !item.ok);
  if (failed.length) {
    const changed = failed.find(item => item.changed);
    if (changed) return res.status(409).json({ error: changed.output, setupHash: changed.currentHash, setupPlans: plans, setupInputs: changed.currentInputs, results });
    return res.status(422).json({ error: `Dependency setup failed: ${failed.map(item => summarizeInstallError(item.output)).join(' · ')}`, results });
  }
  res.json({
    ok: true,
    message: req.body?.allowPackageCode === true
      ? 'Approved dependencies were installed. This install can run package code.'
      : req.body?.allowScripts === true
      ? 'Approved dependencies were installed with package scripts explicitly enabled.'
      : 'Approved dependencies were installed with package scripts disabled.',
    results
  });
});
app.post('/api/projects/:id/preview', async (req, res) => {
  const project = readProjects().find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  if (!project.repoPath || !existsSync(project.repoPath)) return res.status(400).json({ error: 'Connect the local repository before launching a preview.' });
  const existing = previews.get(project.id);
  if (existing?.process.exitCode === null) return res.json({ running: true, url: existing.url, source: existing.source, runId: existing.runId });
  try {
    const source = latestPreviewSource(project);
    const authorization = await authorizePreviewDependencies(source, project);
    if (!authorization.ok) return res.status(authorization.status).json(authorization);
    const port = await availablePreviewPort();
    const command = previewCommand(source.path, port);
    const dependencyLinks = attachPreviewDependencies(source.path, project.repoPath);
    const child = spawn(command.command, command.args, ownedSpawnOptions({ cwd: source.path, env: restrictedExecutionEnv({ PORT: String(port) }), stdio: ['ignore', 'pipe', 'pipe'] }));
    const preview = { process: child, url: `http://127.0.0.1:${port}`, source: source.label, runId: source.runId, startedAt: new Date().toISOString(), log: '', dependencyLinks };
    previews.set(project.id, preview);
    attachPreviewProcessObservers(preview, {
      onError: () => cleanupPreview(project.id, preview),
      onClose: () => cleanupPreview(project.id, preview)
    });
    try { await waitForPreview(preview); }
    catch (error) { await stopPreviewProcess(preview); cleanupPreview(project.id, preview); throw error; }
    res.status(202).json({ running: true, url: preview.url, source: preview.source, runId: preview.runId });
  } catch (error) { res.status(422).json({ error: error.message }); }
});
app.delete('/api/projects/:id/preview', async (req, res) => {
  const preview = previews.get(req.params.id);
  cleanupPreviewTunnel(req.params.id);
  const termination = await stopPreviewProcess(preview);
  if (!termination.terminated) return res.status(409).json({ error: 'Orbit could not confirm that the preview process tree stopped.' });
  cleanupPreview(req.params.id, preview);
  res.json({ ok: true });
});
}
