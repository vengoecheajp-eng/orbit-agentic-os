// Extracted from server.mjs. Shared server state is passed in explicitly.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createShareToken, hashShareToken, shareTokenMatches } from './portal-security.mjs';
import { buildProjectLaunchAdvisory } from './launch-advisor.mjs';
import { buildProjectSecurityCenter, securityEvidenceMarkdown, inspectRepositorySecurity } from './security-center.mjs';
import { runNpmDependencyAudit } from './dependency-audit.mjs';
import { normalizeGithubRepo } from './github-client.mjs';
import { evaluationSummary, evaluationVerdict, boardVerdict, normalizeProjectBrain, reliabilityBoard, scanProjectCompatibility } from './project-intelligence.mjs';
import { normalizeProjectTasks, projectTaskDetail, readProjectSourceGraph } from './project-desk.mjs';
import { buildTaskGraph } from './task-graph.mjs';
import { sourceImpact } from './source-graph.mjs';
import { centerFromSecuritySnapshot } from './security-lights.mjs';
import { calculateRealProgress } from './home-cards.mjs';
import { isInternalTask } from './trigger-cards.mjs';
import { isGitRepo } from './tool-check.mjs';

export function registerProjectRoutes({ RUNS_DIR, app, createSecuritySnapshot, getProjectLastActivity, localSecurityPosture, readProfile, readProjectMemoryRecord, readProjects, readSecuritySnapshot, scanProjectStack, securityAuditLocks, syncStarterWorkspaceToGithub, updateProjectMemory, writeProjects, writeStarterWorkspace }) {
app.get('/api/projects', (_req, res) => {
  const projects = readProjects();
  const enriched = projects.map(project => ({
    ...project,
    progress: Number.isFinite(project.progress) ? project.progress : calculateRealProgress(project),
    lastUpdatedAt: getProjectLastActivity(project)
  }));
  res.json(enriched);
});
app.post('/api/projects/:id/share-link', (req, res) => {
  const projects = readProjects();
  const project = projects.find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });

  const token = createShareToken();
  project.clientShareTokenHash = hashShareToken(token);
  project.clientShareCreatedAt = new Date().toISOString();
  writeProjects(projects);
  res.status(201).json({
    ok: true,
    path: `/share/${encodeURIComponent(project.id)}?token=${encodeURIComponent(token)}`,
    createdAt: project.clientShareCreatedAt
  });
});
app.delete('/api/projects/:id/share-link', (req, res) => {
  const projects = readProjects();
  const project = projects.find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  delete project.clientShareTokenHash;
  delete project.clientShareCreatedAt;
  writeProjects(projects);
  res.json({ ok: true });
});
app.get('/api/share/:id', (req, res) => {
  const project = readProjects().find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!shareTokenMatches(token, project.clientShareTokenHash)) {
    return res.status(401).json({ error: 'This client portal link is invalid or has been revoked.' });
  }
  const profile = readProfile();
  const inviteEmail = profile?.email || process.env.DEV_INVITE_EMAIL || 'engineering@orbit.local';
  res.json({
    clientPortal: true,
    id: project.id,
    sharedAt: project.clientShareCreatedAt || null,
    lastUpdatedAt: getProjectLastActivity(project),
    name: project.name,
    kind: project.kind,
    status: project.status,
    progress: project.progress,
    summary: project.summary,
    nextMilestone: project.next,
    deployedUrl: project.deployedUrl || null,
    inviteEmail,
    infra: project.infra || {
      status: 'pending',
      supabaseRef: '',
      supabaseUrl: '',
      invited: false,
      lastUpdatedAt: null
    },
    tasksSummary: (project.tasks || []).filter(task => !isInternalTask(task)).map(task => ({ title: task[0], completed: Boolean(task[2]) }))
  });
});
app.post('/api/share/:id/infra', (req, res) => {
  const projects = readProjects();
  const project = projects.find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  if (!shareTokenMatches(token, project.clientShareTokenHash)) {
    return res.status(401).json({ error: 'This client portal link is invalid or has been revoked.' });
  }

  const { supabaseRef, supabaseUrl, invited, notes } = req.body || {};
  project.infra = {
    ...(project.infra || {}),
    status: (supabaseRef || invited) ? 'configured' : 'pending',
    supabaseRef: supabaseRef ? String(supabaseRef).trim() : project.infra?.supabaseRef || '',
    supabaseUrl: supabaseUrl ? String(supabaseUrl).trim() : project.infra?.supabaseUrl || '',
    invited: Boolean(invited),
    invitedAt: invited ? new Date().toISOString() : project.infra?.invitedAt || null,
    notes: notes ? String(notes).trim().slice(0, 500) : project.infra?.notes || '',
    lastUpdatedAt: new Date().toISOString()
  };
  writeProjects(projects);
  res.json({ ok: true, infra: project.infra });
});
app.get('/api/projects/:id/memory', (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  try {
    const record = readProjectMemoryRecord(project);
    res.json({
      ok: true,
      projectId: project.id,
      projectName: project.name,
      path: record.path,
      exists: true,
      content: record.content
    });
  } catch (error) {
    res.status(error.code === 'ORBIT_UNSAFE_PROJECT_MEMORY' || ['ELOOP', 'EISDIR'].includes(error.code) ? 409 : 500).json({ error: error.message });
  }
});
app.put('/api/projects/:id/memory', (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const content = String(req.body.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Memory content cannot be empty.' });
  try {
    const record = readProjectMemoryRecord(project);
    updateProjectMemory(project, content, { expectedIdentity: record.identity });
    res.json({ ok: true, message: 'Project memory updated successfully.', content });
  } catch (error) {
    res.status(error.code === 'ORBIT_UNSAFE_PROJECT_MEMORY' || ['ELOOP', 'EISDIR'].includes(error.code) ? 409 : 500).json({ error: error.message });
  }
});
app.post('/api/projects/:id/memory/refresh', (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  try {
    const scan = scanProjectStack(project.repoPath);
    const record = readProjectMemoryRecord(project);
    let content = record.content;

    const stackSection = `## 2. Technical Stack & Architecture\n- Frameworks: ${scan.stack}\n- Repository Root: ${project.repoPath || 'Unlinked'}\n- Deployment: ${project.deployedUrl || 'Vercel / Production environment'}`;
    const devCmd = scan.scripts.dev ? 'npm run dev' : scan.scripts.start ? 'npm start' : 'n/a';
    const buildCmd = scan.scripts.build ? 'npm run build' : 'n/a';
    const testCmd = scan.scripts.test ? 'npm test' : 'n/a';
    const cmdSection = `## 3. Dev, Test & Build Commands\n- Run dev server: \`${devCmd}\`\n- Run build verification: \`${buildCmd}\`\n- Run tests: \`${testCmd}\``;

    if (content.includes('## 2. Technical Stack & Architecture')) {
      content = content.replace(/## 2\. Technical Stack & Architecture[\s\S]*?(?=## 3\.|\n\n##|$)/, `${stackSection}\n\n`);
    }
    if (content.includes('## 3. Dev, Test & Build Commands')) {
      content = content.replace(/## 3\. Dev, Test & Build Commands[\s\S]*?(?=## 4\.|\n\n##|$)/, `${cmdSection}\n\n`);
    }

    updateProjectMemory(project, content, { expectedIdentity: record.identity });
    res.json({ ok: true, message: 'Project tech stack refreshed from repository.', content, scan });
  } catch (error) {
    res.status(error.code === 'ORBIT_UNSAFE_PROJECT_MEMORY' || ['ELOOP', 'EISDIR'].includes(error.code) ? 409 : 500).json({ error: error.message });
  }
});
app.post('/api/projects/:id/memory/normalize', (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  try {
    const record = readProjectMemoryRecord(project);
    const content = normalizeProjectBrain(record.content, project, scanProjectStack(project.repoPath));
    updateProjectMemory(project, content, { expectedIdentity: record.identity });
    res.json({ ok: true, message: 'Project Brain now includes goals, decisions, risks, and runtime compatibility sections.', content });
  } catch (error) {
    res.status(error.code === 'ORBIT_UNSAFE_PROJECT_MEMORY' || ['ELOOP', 'EISDIR'].includes(error.code) ? 409 : 500).json({ error: error.message });
  }
});
app.get('/api/projects/:id/compatibility', (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  res.json({ ok: true, projectId: project.id, report: scanProjectCompatibility(project.repoPath) });
});
app.get('/api/projects/:id/evaluations', (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const groups = new Map();
  for (const file of readdirSync(RUNS_DIR).filter(file => file.endsWith('.json'))) {
    try {
      const run = JSON.parse(readFileSync(join(RUNS_DIR, file), 'utf8'));
      if (run.projectId !== project.id || !run.evaluation || !run.groupId) continue;
      const group = groups.get(run.groupId) || { groupId: run.groupId, label: run.evaluationLabel || 'Model evaluation', createdAt: run.createdAt, runs: [] };
      group.runs.push(run);
      if (String(run.createdAt || '') > String(group.createdAt || '')) group.createdAt = run.createdAt;
      groups.set(run.groupId, group);
    } catch { /* One malformed historical run must not hide the rest. */ }
  }
  const evaluations = [...groups.values()].map(group => ({
    ...group,
    summary: evaluationSummary(group.runs),
    verdict: evaluationVerdict(group.runs),
    runs: group.runs.map(run => ({ id: run.id, provider: run.provider, model: run.model, status: run.status, gateStatus: run.gateStatus, changedFiles: run.changedFiles || [], estimatedCostUsd: run.estimatedCostUsd || 0 }))
  })).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const board = reliabilityBoard(evaluations.flatMap(group => group.runs));
  res.json({ ok: true, board, boardVerdict: boardVerdict(board), evaluations: evaluations.slice(0, 12) });
});
app.get('/api/projects/:id/summary-brief', (req, res) => {
  const project = readProjects().find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const runs = readdirSync(RUNS_DIR)
    .filter(file => file.endsWith('.json'))
    .flatMap(file => { try { return [JSON.parse(readFileSync(join(RUNS_DIR, file), 'utf8'))]; } catch { return []; } })
    .filter(run => run.projectId === project.id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const completed = (project.tasks || []).filter(task => task[2]).map(task => task[0]);
  const pending = (project.tasks || []).filter(task => !task[2]).map(task => task[0]);
  const nextStepExplanations = {
    'Define the v1 user experience': {
      title: 'Define the v1 user experience',
      explanation: 'Establish navigation map, core screens, and user journeys so early testers experience zero friction.',
      suggestedPrompt: 'Design the v1 user flow: list primary screens, key CTAs, and step-by-step actions to complete the first task.'
    },
    'Validate the launch checklist': {
      title: 'Validate the launch checklist',
      explanation: 'Audit environment variables, security configurations, automated tests, and deployment health before releasing.',
      suggestedPrompt: 'Review and generate a production launch checklist: environment keys, security policies, automated checks, and release steps.'
    },
    'Close the operating proposal': {
      title: 'Close the operating proposal',
      explanation: 'Define milestones, service level agreements, and cost projections for the commercial kickoff.',
      suggestedPrompt: 'Structure the operating proposal: define scope boundaries, milestone deadlines, and team responsibilities.'
    }
  };
  const currentNext = pending[0] || project.next || 'Define next milestone';
  const stepDetails = nextStepExplanations[currentNext] || {
    title: currentNext,
    explanation: 'Advance the next planned milestone for this project.',
    suggestedPrompt: `Advance the next milestone for this project: ${currentNext}`
  };
  res.json({
    description: project.summary || 'No detailed summary provided.',
    githubRepo: project.githubRepo || null,
    isLinked: project.mode === 'connected',
    completed: completed.length ? completed : ['Initial repository integration completed.'],
    pending: pending.length ? pending : ['All active milestones are complete. Choose the next milestone.'],
    lastAgent: runs[0] ? `${runs[0].provider}: "${String(runs[0].prompt || '').slice(0, 70)}…" (${runs[0].status})` : 'No agents have run on this project yet.',
    nextStep: {
      title: stepDetails.title,
      explanation: stepDetails.explanation,
      prompt: stepDetails.suggestedPrompt
    }
  });
});
app.get('/api/projects/:id/tasks/:index/explain', (req, res) => {
  const project = readProjects().find(item => item.id === req.params.id);
  const index = Number(req.params.index);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  if (!Number.isInteger(index) || index < 0 || index >= (project.tasks || []).length) return res.status(404).json({ error: 'Task not found.' });
  res.json({ ok: true, task: projectTaskDetail(project, project.tasks[index]) });
});
app.get('/api/projects/:id/task-graph', (req, res) => {
  const project = readProjects().find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  res.json(buildTaskGraph(project.tasks || []));
});
app.get('/api/projects/:id/source-graph', (req, res) => {
  const project = readProjects().find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  if (!isGitRepo(project.repoPath)) return res.status(422).json({ error: 'Connect a local Git repository first.' });
  try {
    const graph = readProjectSourceGraph(project.repoPath);
    const focus = String(req.query.path || '').trim();
    res.json(focus ? sourceImpact(graph, [focus]) : { files: graph.files, truncated: graph.truncated, nodes: graph.nodes });
  } catch (error) {
    res.status(422).json({ error: error.message });
  }
});
// Tasks from the browser: [title, due, done, description?, purpose?], sizes capped.
app.post('/api/projects', (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Project name is required.' });
  const projects = readProjects();
  if (projects.some(project => project.name.toLowerCase() === name.toLowerCase())) return res.status(409).json({ error: 'A project with that name already exists.' });
  const createStarter = req.body.createStarter === true;
  let repoPath = String(req.body.repoPath || '').trim();
  if (createStarter && repoPath) return res.status(400).json({ error: 'Choose either a connected repository or a new Orbit starter workspace, not both.' });
  const tasks = normalizeProjectTasks(req.body.tasks);
  const next = String(req.body.next || (tasks[0] ? tasks[0][0] : 'Define the first milestone')).trim();
  const project = {
    id: `project-${Date.now()}-${randomUUID().slice(0, 8)}`,
    name,
    repoPath,
    githubRepo: normalizeGithubRepo(req.body.githubRepo),
    mode: isGitRepo(repoPath) ? 'connected' : 'unlinked',
    summary: String(req.body.summary || '').trim() || 'New project. Connect a repository to activate agents.',
    kind: String(req.body.kind || 'New initiative').trim(),
    status: req.body.status || 'Planning',
    progress: 0,
    color: req.body.color || 'sky',
    owner: String(req.body.owner || 'JV').trim(),
    next,
    tasks
  };
  let githubSync = null;
  try {
    if (createStarter) {
      project.repoPath = writeStarterWorkspace(project);
      project.mode = 'connected';
      if (req.body.createGithubRepo === true) {
        githubSync = syncStarterWorkspaceToGithub(project);
        if (githubSync.ok) project.githubRepo = githubSync.repo;
      }
    }
    projects.push(project);
    writeProjects(projects);
    res.status(201).json({ ...project, workspaceCreated: createStarter, githubSync });
  } catch (error) {
    res.status(500).json({ error: `Could not create the local starter workspace: ${error.message}` });
  }
});
app.delete('/api/projects/:id', (req, res) => {
  const projects = readProjects(); const index = projects.findIndex(project => project.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: 'Project not found.' });
  const [removed] = projects.splice(index, 1); writeProjects(projects); res.json({ ok: true, removed: removed.name });
});
app.patch('/api/projects/:id/tasks', (req, res) => {
  const projects = readProjects(); const project = projects.find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const tasksUpdated = Array.isArray(req.body.tasks);
  if (tasksUpdated) {
    project.tasks = req.body.tasks;
    project.progress = calculateRealProgress(project);
  }
  for (const field of ['progress', 'status', 'next']) if (req.body[field] !== undefined && !(tasksUpdated && field === 'progress')) project[field] = field === 'progress' ? Number(req.body[field]) : String(req.body[field]).trim();
  writeProjects(projects); res.json(project);
});
app.post('/api/projects/:id/tasks', (req, res) => {
  const title = String(req.body.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Task title is required.' });
  if (title.length > 300) return res.status(400).json({ error: 'Task title must be 300 characters or fewer.' });
  const projects = readProjects();
  const project = projects.find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });

  if (!Array.isArray(project.tasks)) project.tasks = [];
  const due = String(req.body.due || 'Next sprint').trim();
  const description = req.body.description ? String(req.body.description).trim() : undefined;
  const purpose = req.body.purpose ? String(req.body.purpose).trim() : undefined;
  if (due.length > 100 || description?.length > 4000 || purpose?.length > 2000) {
    return res.status(400).json({ error: 'Task details exceed the allowed length.' });
  }

  const newTask = description || purpose
    ? [title, due, false, description, purpose]
    : [title, due, false];

  project.tasks.push(newTask);
  project.progress = calculateRealProgress(project);
  writeProjects(projects);
  res.status(201).json({ ok: true, project, task: newTask, taskIndex: project.tasks.length - 1 });
});
app.post('/api/projects/:id/tasks/suggest', async (req, res) => {
  const projects = readProjects();
  const project = projects.find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });

  const existingTitles = (project.tasks || []).map(t => Array.isArray(t) ? t[0] : t?.title).filter(Boolean);

  const fallbackSuggestions = [
    {
      title: `Add end-to-end integration and smoke tests for ${project.name}`,
      due: 'This week',
      description: `Create automated end-to-end tests validating key user journeys and API flows in ${project.name}.`,
      purpose: 'Ensure regression prevention and reliable deployments.'
    },
    {
      title: `Optimize performance, asset loading, and bundle size for ${project.name}`,
      due: 'Next sprint',
      description: `Analyze bottlenecks, optimize database queries/caching, and trim unnecessary bundle dependencies.`,
      purpose: 'Improve responsiveness and user experience.'
    },
    {
      title: `Harden security headers, rate limiting, and error handling for ${project.name}`,
      due: 'Next sprint',
      description: `Audit and add secure headers, input sanitization, rate limits, and graceful error boundaries.`,
      purpose: 'Protect against edge cases and production security vulnerabilities.'
    }
  ].filter(s => !existingTitles.some(et => et.toLowerCase().includes(s.title.toLowerCase().slice(0, 20))));

  try {
    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
      const prompt = `You are a Principal Software Architect in Orbit OS.
Project: "${project.name}" (${project.kind || 'Product'})
Summary: ${project.summary || 'Web software application'}
Current milestone: ${project.next || 'Active development'}
Existing tasks:
${existingTitles.map(t => `- ${t}`).join('\n') || '- None'}

Suggest exactly 3 concrete, actionable technical tasks to build, verify, or optimize next.
Return ONLY valid JSON array with 3 objects:
[
  {
    "title": "Short active imperative title starting with Build, Implement, Configure, Verify, Run, or Optimize",
    "due": "This week",
    "description": "Clear explanation of what needs to be written or verified",
    "purpose": "Why this matters for the project goal"
  }
]`;
      const geminiRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } })
      });
      if (geminiRes.ok) {
        const data = await geminiRes.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed) && parsed.length) {
            const suggestions = parsed.slice(0, 3).map(item => ({
              title: String(item?.title || '').trim().slice(0, 300),
              due: String(item?.due || 'Next sprint').trim().slice(0, 100),
              description: String(item?.description || '').trim().slice(0, 4000),
              purpose: String(item?.purpose || '').trim().slice(0, 2000)
            })).filter(item => item.title && item.description);
            if (suggestions.length) return res.json({ ok: true, suggestions });
          }
        }
      }
    }
  } catch (err) {
    // fallback
  }

  return res.json({ ok: true, suggestions: fallbackSuggestions.slice(0, 3) });
});
app.post('/api/projects/:id/simulate-users', async (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });

  try {
    const geminiKey = process.env.GEMINI_API_KEY;
    const prompt = `Simulate a user testing session with 3 distinct personas for the product: "${project.name}".
Product summary: ${project.summary || 'Web software'}.
Persona 1: "Alex - Power User (values shortcuts, keyboard navigation, speed, and technical precision)".
Persona 2: "Sarah - First-time User (needs clarity, friction-free onboarding, intuitive UI)".
Persona 3: "David - Decision Maker / Buyer (evaluates ROI, value proposition, and enterprise reliability)".

Return ONLY a valid JSON array in this exact format:
[
  {"persona": "Alex (Power User)", "sentiment": "Positive", "feedback": "Interface is responsive, but keyboard shortcuts could be expanded.", "score": 8},
  {"persona": "Sarah (First-time User)", "sentiment": "Neutral", "feedback": "First step is clear, but a quick guided walkthrough would help.", "score": 6},
  {"persona": "David (Decision Maker)", "sentiment": "Positive", "feedback": "Value proposition is solid and pricing feels competitive.", "score": 7}
]`;

    let feedbackList = [];
    if (geminiKey) {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
      });
      const data = await response.json();
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const match = rawText.match(/\[[\s\S]*\]/);
      if (match) feedbackList = JSON.parse(match[0]);
    }

    if (!feedbackList.length) {
      feedbackList = [
        { persona: "Alex (Power User)", sentiment: "Positive", feedback: `The architecture of ${project.name} feels responsive and clean. Keyboard shortcuts would elevate the experience.`, score: 8 },
        { persona: "Sarah (First-time User)", sentiment: "Neutral", feedback: "The layout is sleek, but visual examples in the onboarding flow would add extra clarity.", score: 6 },
        { persona: "David (Decision Maker)", sentiment: "Positive", feedback: "Solves a real workflow bottleneck. Ready to pilot with real users.", score: 8 }
      ];
    }

    res.json({ ok: true, feedback: feedbackList });
  } catch (err) {
    res.status(500).json({ error: `Error simulating users: ${err.message}` });
  }
});
app.get('/api/projects/:id/launch-advisory', async (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const language = String(req.query.lang || req.query.language || 'es').toLowerCase().startsWith('en') ? 'en' : 'es';
  // Local heuristics are the privacy-preserving default. External AI enrichment is opt-in.
  const skipAi = req.query.skipAi !== 'false';
  try {
    const advisory = await buildProjectLaunchAdvisory(project, { language, skipAi });
    res.json(advisory);
  } catch (err) {
    res.status(500).json({ error: `Error generating launch advisory: ${err.message}` });
  }
});
app.post('/api/projects/:id/launch-advisory', async (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const language = String(req.body.language || req.body.lang || 'es').toLowerCase().startsWith('en') ? 'en' : 'es';
  // Local heuristics are the privacy-preserving default. External AI enrichment is opt-in.
  const skipAi = req.body.skipAi !== false;
  try {
    const advisory = await buildProjectLaunchAdvisory(project, { language, skipAi });
    res.json(advisory);
  } catch (err) {
    res.status(500).json({ error: `Error generating launch advisory: ${err.message}` });
  }
});
app.get('/api/projects/:id/security-center', async (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const language = String(req.query.lang || req.query.language || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
  try {
    // Opening the center is local-only. The view and export use the same saved evidence snapshot.
    const snapshot = readSecuritySnapshot(project);
    res.json(await createSecuritySnapshot(project, { language, previousSnapshot: snapshot }));
  } catch (error) {
    res.status(500).json({ error: `Error building Security Center: ${error.message}` });
  }
});
app.post('/api/projects/:id/security-center', async (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const language = String(req.body?.language || req.body?.lang || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
  if (securityAuditLocks.has(project.id)) return res.status(409).json({ error: 'A dependency audit is already running for this project.' });
  try {
    const task = (async () => {
      const auditFingerprint = req.body?.dependencyAudit === false ? null : inspectRepositorySecurity(project).evidenceFingerprint || null;
      const audit = req.body?.dependencyAudit === false ? null : await runNpmDependencyAudit(project);
      if (audit && ['clean', 'findings'].includes(audit.status)) audit.evidenceFingerprint = auditFingerprint;
      const previous = readSecuritySnapshot(project);
      if (audit?.status === 'unavailable' && previous) {
        return { center: centerFromSecuritySnapshot(previous), refreshError: audit.message };
      }
      if (audit?.status === 'unavailable') throw new Error(audit.message);
      return { center: await createSecuritySnapshot(project, { language, dependencyAudit: audit, previousSnapshot: previous }), refreshError: null };
    })();
    securityAuditLocks.set(project.id, task);
    const result = await task;
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: `Error refreshing Security Center: ${error.message}` });
  } finally {
    securityAuditLocks.delete(project.id);
  }
});
app.put('/api/projects/:id/security-center/privacy-review', async (req, res) => {
  const projects = readProjects();
  const project = projects.find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const decision = String(req.body?.decision || '');
  const rationale = String(req.body?.rationale || '').trim();
  const evidenceFingerprint = String(req.body?.evidenceFingerprint || '');
  if (!['reviewed', 'not_applicable'].includes(decision)) return res.status(400).json({ error: 'Choose a valid privacy review decision.' });
  if (rationale.length < 8 || rationale.length > 1200) return res.status(400).json({ error: 'Provide a short rationale between 8 and 1200 characters.' });
  try {
    const previous = readSecuritySnapshot(project);
    const draft = await buildProjectSecurityCenter(project, { language: 'en', dependencyAudit: previous?.dependencyAudit || null, runtimePosture: localSecurityPosture(project.id), privacyReview: null });
    if (!evidenceFingerprint || draft.privacyReview?.evidenceFingerprint !== evidenceFingerprint) return res.status(409).json({ error: 'Privacy evidence changed. Refresh the Security Center and review the current evidence.' });
    project.securityReviews = { ...(project.securityReviews || {}), privacy: { decision, rationale, evidenceFingerprint, reviewedAt: new Date().toISOString() } };
    writeProjects(projects);
    const center = await createSecuritySnapshot(project, { language: 'en', previousSnapshot: previous });
    res.json({ ok: true, center });
  } catch (error) {
    res.status(500).json({ error: `Error recording privacy review: ${error.message}` });
  }
});
app.get('/api/projects/:id/security-evidence', async (req, res) => {
  const project = readProjects().find(p => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const language = String(req.query.lang || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
  try {
    const snapshot = readSecuritySnapshot(project);
    const requestedSnapshot = String(req.query.snapshot || '');
    if (requestedSnapshot && (!snapshot || snapshot.id !== requestedSnapshot)) return res.status(409).json({ error: 'Security evidence changed. Refresh the Security Center before downloading the report.' });
    const center = snapshot ? centerFromSecuritySnapshot(snapshot) : await createSecuritySnapshot(project, { language });
    const filename = `${String(project.name || 'project').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'project'}-security-evidence.md`;
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(securityEvidenceMarkdown(center));
  } catch (error) {
    res.status(500).json({ error: `Error exporting security evidence: ${error.message}` });
  }
});
}
