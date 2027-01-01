import { Activity, AlertCircle, Brain, CheckCheck, CheckCircle2, ChevronDown, ChevronRight, Clock, Copy, Cpu, Download, ExternalLink, Eye, FileCode, FileText, FlaskConical, FolderGit2, FolderOpen, Monitor, Play, Plus, RefreshCw, Rocket, Send, ShieldAlert, ShieldCheck, Smartphone, Sparkles, Square, Trash2, X } from 'lucide-react';
import { DeploymentModal, FolderPicker, GithubLight, ProjectGitHistory, TaskAddRow, TaskRow, formatLastUpdated, getTaskRunState, localeText, projectDisplayState, projectTaskDone, projectTaskTitle, providerName, useDialogFocus, useLocaleText } from './ui-shared.jsx';
import { grokSeat } from '../helper-seat.mjs';
import { useEffect, useRef, useState } from 'react';

function ProjectTaskGroups({ project, runs, copy, onToggle, onRunTask, onInspectRun, onRefresh }) {
  const groups = [
    { id: 'attention', title: localeText('Needs attention', 'Necesita atención'), detail: localeText('A response, review, or retry is needed.', 'Hace falta una respuesta, revisión o reintento.') },
    { id: 'inProgress', title: localeText('In progress', 'En progreso'), detail: localeText('Agents are working in isolated workspaces.', 'Los agentes están trabajando en espacios aislados.') },
    { id: 'todo', title: localeText('To do', 'Por hacer'), detail: localeText('Planned work that has not started yet.', 'Trabajo planificado que aún no ha empezado.') },
    { id: 'completed', title: localeText('Completed', 'Completadas'), detail: localeText('Finished project tasks.', 'Tareas finalizadas del proyecto.') }
  ];
  const grouped = groups.map(group => ({
    ...group,
    tasks: (project.tasks || []).map((task, index) => ({ task, index, state: getTaskRunState(runs, project, projectTaskTitle(task), index, projectTaskDone(task)) }))
      .filter(item => item.state.group === group.id)
  })).filter(group => group.tasks.length);

  return <section className="project-task-groups">
    {grouped.length ? grouped.map(group => <details key={group.id} className={`project-task-group ${group.id}`} open={group.id !== 'completed'}>
      <summary><span><strong>{group.title}</strong><small>{group.detail}</small></span><b>{group.tasks.length}</b><ChevronDown size={15}/></summary>
      <div className="project-task-group-items">{group.tasks.map(({ task, index }) => <TaskRow key={index} task={task} project={project} index={index} runs={runs} onRunTask={onRunTask} onInspectRun={onInspectRun} onToggle={() => onToggle(project.id, index)}/>)}</div>
    </details>) : <div className="inbox-empty project-task-empty"><div>✓</div><h3>{localeText('No tasks yet', 'Aún no hay tareas')}</h3><p>{localeText('Add the first concrete outcome for this project below.', 'Añade abajo el primer resultado concreto para este proyecto.')}</p></div>}
    <TaskAddRow project={project} copy={copy} onRefresh={onRefresh} onRunTask={onRunTask}/>
  </section>;
}
function ProjectCompatibilityPanel({ project }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const load = async () => {
    setError('');
    try {
      const response = await fetch(`/api/projects/${project.id}/compatibility`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not inspect compatibility.');
      setReport(body.report);
    } catch (reason) { setError(reason.message); }
  };
  useEffect(() => { load(); }, [project.id]);
  if (error) return <p className="empty-copy" role="alert">{error}</p>;
  if (!report) return <p className="empty-copy">{localeText('Inspecting local runtime compatibility…', 'Inspeccionando compatibilidad local de runtimes…')}</p>;
  return <section className="project-intelligence-panel">
    <div className="project-section-heading"><div><p className="eyebrow">{localeText('COMPATIBILITY SCANNER', 'ESCÁNER DE COMPATIBILIDAD')}</p><h3>{localeText('Existing agent configuration, read-only.', 'Configuración existente de agentes, solo lectura.')}</h3></div><button className="text-button" type="button" onClick={load}><RefreshCw size={13}/>{localeText('Scan again', 'Escanear de nuevo')}</button></div>
    {!report.connected ? <p className="empty-copy">{report.recommendations?.[0]}</p> : <>
      <div className="compatibility-grid">{report.files.map(file => <div className={`compatibility-item ${file.found ? 'found' : ''}`} key={file.id}><FileText size={14}/><span><strong>{file.path}</strong><small>{file.label}</small></span><em>{file.found ? localeText('Detected', 'Detectado') : localeText('Not found', 'No encontrado')}</em></div>)}</div>
      <div className="compatibility-section"><strong>{localeText('Project skills', 'Skills del proyecto')}</strong>{report.skillLocations.map(location => <p key={location.path}><code>{location.path}</code> · {location.found ? `${location.skills} ${localeText('SKILL.md package(s)', 'paquete(s) SKILL.md')}` : localeText('not present', 'no presente')}</p>)}</div>
      <div className="compatibility-section"><strong>{localeText('Safe runtime contract', 'Contrato de runtime seguro')}</strong><p>{report.runtime.standard}</p><p><code>Codex</code> → <code>{report.runtime.codex}</code><br/><code>Claude</code> → <code>{report.runtime.claude}</code></p><small>{report.runtime.safety}</small></div>
      <div className="compatibility-section"><strong>{localeText('Additional signals', 'Señales adicionales')}</strong><p>{report.mcpFiles.length ? `${localeText('MCP config detected:', 'Configuración MCP detectada:')} ${report.mcpFiles.join(', ')}` : localeText('No MCP configuration detected.', 'No se detectó configuración MCP.')}<br/>{report.githubWorkflows} {localeText('GitHub Actions workflow(s) detected.', 'workflow(s) de GitHub Actions detectado(s).')}</p></div>
      <ul className="compatibility-recommendations">{report.recommendations.map((item, index) => <li key={index}>{item}</li>)}</ul>
    </>}
  </section>;
}
function ProjectWorkflowLibrary({ project, onStart }) {
  const [workflows, setWorkflows] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { fetch('/api/workflows').then(async response => { const body = await response.json(); if (!response.ok) throw new Error(body.error || 'Could not load workflows.'); return body.workflows || []; }).then(setWorkflows).catch(reason => setError(reason.message)); }, []);
  if (error) return <p className="empty-copy" role="alert">{error}</p>;
  return <section className="project-intelligence-panel"><div className="project-section-heading"><div><p className="eyebrow">{localeText('REUSABLE WORKFLOWS', 'WORKFLOWS REUTILIZABLES')}</p><h3>{localeText('Start with a proven scope, then choose the model in Agent Console.', 'Empieza con un alcance probado y luego elige el modelo en la consola de agentes.')}</h3></div></div><div className="workflow-library-grid">{workflows.map(workflow => <article key={workflow.id}><span>{workflow.category}</span><h4>{workflow.name}</h4><p>{workflow.description}</p><button className="text-button" type="button" onClick={() => onStart(workflow.name, workflow.prompt)}><Sparkles size={13}/>{localeText('Use workflow', 'Usar workflow')}</button></article>)}</div></section>;
}
function ProjectEvaluationLab({ project, providers = [], onRefresh, onOpenRun }) {
  const readyProviders = providers.filter(provider => provider.available);
  const [selected, setSelected] = useState([]);
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState('plan');
  const [evaluations, setEvaluations] = useState([]);
  const [board, setBoard] = useState([]);
  const [boardStory, setBoardStory] = useState(null);
  const [notice, setNotice] = useState('');
  const [running, setRunning] = useState(false);
  const load = async () => {
    try {
      const response = await fetch(`/api/projects/${project.id}/evaluations`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not load evaluations.');
      setEvaluations(body.evaluations || []);
      setBoard(body.board || []);
      setBoardStory(body.boardVerdict || null);
    } catch (reason) { setNotice(reason.message); }
  };
  useEffect(() => { setSelected(readyProviders.slice(0, 2).map(provider => provider.id)); load(); }, [project.id, providers.map(provider => `${provider.id}:${provider.available}`).join('|')]);
  const toggleProvider = id => setSelected(current => current.includes(id) ? current.filter(item => item !== id) : current.length < 3 ? [...current, id] : current);
  const runEvaluation = async event => {
    event.preventDefault();
    if (selected.length < 2 || !prompt.trim()) return;
    setRunning(true); setNotice('');
    try {
      const response = await fetch('/api/runs/parallel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: project.id, prompt: prompt.trim(), selections: selected.map(provider => ({ provider })), executionMode: mode, evaluation: true, evaluationLabel: 'Model Lab comparison', allowConcurrent: false }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not start the evaluation.');
      setNotice(localeText(`${body.runs.length} helpers started. Orbit will say who passed when they finish.`, `${body.runs.length} ayudantes empezaron. Orbit dirá quién pasó cuando terminen.`));
      setPrompt(''); await load(); await onRefresh?.();
    } catch (reason) { setNotice(reason.message); } finally { setRunning(false); }
  };
  return <section className="project-intelligence-panel"><div className="project-section-heading"><div><p className="eyebrow">{localeText('EVALUATION LAB', 'LABORATORIO DE EVALUACIÓN')}</p><h3>{localeText('Pick two helpers. They try the same thing. Orbit tells you who passed the checks.', 'Elige dos ayudantes. Intentan lo mismo. Orbit te dice quién pasó las pruebas.')}</h3></div><button className="text-button" type="button" onClick={load}><RefreshCw size={13}/>{localeText('Refresh', 'Actualizar')}</button></div><form className="evaluation-form" onSubmit={runEvaluation}><label>{localeText('What should they try?', '¿Qué deben intentar?')}<textarea value={prompt} onChange={event => setPrompt(event.target.value)} rows={3} placeholder={localeText('Example: fix the login test that fails.', 'Ejemplo: arregla la prueba de entrada que falla.')}/></label><div className="evaluation-options"><div>{readyProviders.map(provider => <label key={provider.id}><input type="checkbox" checked={selected.includes(provider.id)} onChange={() => toggleProvider(provider.id)}/>{provider.label}</label>)}</div><select value={mode} onChange={event => setMode(event.target.value)}><option value="plan">{localeText('Only make a plan', 'Solo hacer un plan')}</option><option value="code">{localeText('Make a copy and try', 'Hacer una copia e intentar')}</option></select></div><button className="new-button" disabled={running || selected.length < 2 || !prompt.trim()} type="submit"><Cpu size={14}/>{running ? localeText('Starting…', 'Empezando…') : localeText('Let them try the same thing', 'Que intenten lo mismo')}</button></form>{notice && <p className="run-notice" role="status">{notice}</p>}{(() => { const seat = grokSeat(providers); return <p className="evaluation-verdict">{localeText(seat.en, seat.es)}</p>; })()}<div className="evaluation-history">{boardStory && <p className="evaluation-verdict">{localeText(boardStory.en, boardStory.es)}</p>}{board.length > 0 && <article><div><strong>{localeText('Scoreboard', 'Marcador')}</strong><small>{localeText('Who passed the checks, counted across saved races. Plans that were not tested stay off the score.', 'Quién pasó las pruebas, contado en las carreras guardadas. Los planes que no se probaron no entran en la nota.')}</small></div><div>{board.map(row => <span key={`${row.provider}:${row.model}`} className="evaluation-run">{providerName(row.provider)}{row.model ? ` · ${row.model}` : ''} · {row.passRate === null ? localeText('no checks yet', 'sin pruebas aún') : `${row.passed}/${row.judged}`}</span>)}</div></article>}{evaluations.map(evaluation => <article key={evaluation.groupId}><div><strong>{evaluation.label}</strong><small>{new Date(evaluation.createdAt).toLocaleString()} · {evaluation.summary.verified} {localeText('verified', 'verificados')} · {evaluation.summary.attention} {localeText('need attention', 'requieren atención')}</small>{evaluation.verdict && <p className="evaluation-verdict">{localeText(evaluation.verdict.en, evaluation.verdict.es)}</p>}{evaluation.verdict?.winnerId && <button className="text-button" type="button" onClick={() => onOpenRun?.(evaluation.verdict.winnerId)}>{localeText('Look at this one', 'Mira este')}</button>}</div><div>{evaluation.runs.map(run => <button key={run.id} type="button" className={`evaluation-run ${run.gateStatus || run.status}`} onClick={() => onOpenRun?.(run.id)}>{providerName(run.provider)} · {run.gateStatus || run.status}</button>)}</div></article>)}{!evaluations.length && <p className="empty-copy">{localeText('No races yet. Pick two helpers and a job.', 'Todavía no hay carreras. Elige dos ayudantes y un trabajo.')}</p>}</div></section>;
}
export function ProjectModal({ project, runs, providers, copy, onPreview, onLogo, onBrain, onAdvisor, onSecurity, onClose, onToggle, onRunTask, onInspectRun, onRefresh }) {
  const dialogRef = useDialogFocus(onClose);
  const [activeTab, setActiveTab] = useState('overview');
  const [brief, setBrief] = useState(null);
  const [customTaskOpen, setCustomTaskOpen] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [simulating, setSimulating] = useState(false);
  const [simulatedFeedback, setSimulatedFeedback] = useState([]);
  const [deploymentProject, setDeploymentProject] = useState(null);
  const [notice, setNotice] = useState('');
  const [removeConfirmOpen, setRemoveConfirmOpen] = useState(false);
  const [removingProject, setRemovingProject] = useState(false);
  const projectRuns = runs.filter(run => run.projectId === project.id).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const liveProjectRuns = projectRuns.filter(run => ['queued', 'running', 'streaming', 'awaiting_input', 'repairing'].includes(run.status));
  const pendingTask = (project.tasks || []).find(task => !projectTaskDone(task));
  const nextTitle = projectTaskTitle(pendingTask) || brief?.nextStep?.title || localeText('Choose the next milestone', 'Define el siguiente hito');
  const state = projectDisplayState(project, projectRuns);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/projects/${project.id}/summary-brief`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(result => result && setBrief(result))
      .catch(() => {});
    return () => controller.abort();
  }, [project.id]);

  const startTask = (title, prompt) => {
    onClose();
    onRunTask?.(project, title, undefined, prompt);
  };
  const copyClientLink = async () => {
    setNotice('');
    try {
      const response = await fetch(`/api/projects/${project.id}/share-link`, { method: 'POST' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || copy.clientLinkError);
      await navigator.clipboard.writeText(new URL(body.path, window.location.origin).toString());
      setNotice(copy.clientLinkCopied);
    } catch (error) { setNotice(error.message || copy.clientLinkError); }
  };
  const simulateUsers = async () => {
    setSimulating(true); setNotice('');
    try {
      const response = await fetch(`/api/projects/${project.id}/simulate-users`, { method: 'POST' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || localeText('User simulation failed.', 'La simulación de usuarios falló.'));
      setSimulatedFeedback(body.feedback || []);
    } catch (error) { setNotice(error.message); }
    finally { setSimulating(false); }
  };
  const removeProject = async () => {
    if (removingProject) return;
    setRemovingProject(true); setNotice('');
    try {
      const response = await fetch(`/api/projects/${project.id}`, { method: 'DELETE' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || localeText('Project could not be removed from Orbit.', 'No se pudo eliminar el proyecto de Orbit.'));
      onClose();
      await onRefresh?.();
    } catch (error) {
      setNotice(error.message);
      setRemovingProject(false);
    }
  };

  const tabs = [
    ['overview', localeText('Overview', 'Resumen')],
    ['tasks', localeText('Tasks', 'Tareas')],
    ['workflows', localeText('Workflows', 'Workflows')],
    ['models', localeText('Model Lab', 'Laboratorio de modelos')],
    ['preview', localeText('Preview & delivery', 'Vista previa y entrega')],
    ['launch', localeText('Launch review', 'Revisión de lanzamiento')],
    ['settings', localeText('Settings', 'Ajustes')]
  ];

  return <div className="modal-backdrop">
    <section ref={dialogRef} className={`modal detail-modal project-workspace-modal ${project.color}`} role="dialog" aria-modal="true" aria-label={project.name}>
      <button className="close" onClick={onClose} aria-label={localeText('Close project details', 'Cerrar detalles del proyecto')}><X size={18}/></button>
      <header className="project-workspace-header">
        <div><div className="project-workspace-kicker"><span className={`project-state-pill ${state.tone}`}>{state.label}</span><span>{project.kind}</span><span>{formatLastUpdated(project.lastUpdatedAt)}</span></div><h2>{project.name}</h2><p>{project.summary || brief?.description || copy.projectWorkspace}</p></div>
        <div className="project-workspace-progress"><strong>{project.progress || 0}%</strong><span>{copy.overallProgress}</span><div className="progress"><i style={{ width: `${project.progress || 0}%` }}/></div></div>
      </header>
      <nav className="project-workspace-tabs" aria-label={localeText('Project sections', 'Secciones del proyecto')}>
        {tabs.map(([id, label]) => <button key={id} type="button" className={activeTab === id ? 'active' : ''} aria-current={activeTab === id ? 'page' : undefined} onClick={() => setActiveTab(id)}>{label}</button>)}
      </nav>

      <div className="project-workspace-content">
        {activeTab === 'overview' && <>
          <section className="project-overview-grid">
            <article className="project-focus-card"><p className="eyebrow">{copy.nextStepRec}</p><h3>{nextTitle}</h3><p>{brief?.nextStep?.title === nextTitle ? brief.nextStep.explanation : localeText('This is the first unfinished task in the project plan.', 'Esta es la primera tarea pendiente del plan del proyecto.')}</p><button className="new-button" type="button" onClick={() => startTask(nextTitle, brief?.nextStep?.title === nextTitle ? brief.nextStep.prompt : `Work on this project task: ${nextTitle}. Inspect the existing implementation, make the required changes, and verify the result.`)}><Sparkles size={14}/>{copy.startStepBtn}</button></article>
            <article className="project-context-card"><p className="eyebrow">{copy.whereAreWe}</p><div><CheckCircle2 size={15}/><span><strong>{(project.tasks || []).filter(projectTaskDone).length}</strong>{localeText(' tasks complete', ' tareas completadas')}</span></div><div><Clock size={15}/><span><strong>{(project.tasks || []).filter(task => !projectTaskDone(task)).length}</strong>{localeText(' tasks pending', ' tareas pendientes')}</span></div><button className="brain-launch" type="button" onClick={() => onBrain(project)}><Brain size={15}/>{copy.brain}</button></article>
          </section>
          <GithubLight projectId={project.id} onStarted={run => { onRefresh?.(); onInspectRun?.(run); }}/>
          <div className="project-primary-actions"><button className="new-button" type="button" onClick={() => setCustomTaskOpen(open => !open)}><Sparkles size={14}/>{localeText('Start a different agent task', 'Iniciar otra tarea con agente')}</button>{liveProjectRuns.length > 0 && <span className="project-live-count"><span className="pulse-dot"/>{liveProjectRuns.length} {localeText('agent(s) working', 'agente(s) trabajando')}</span>}</div>
          {customTaskOpen && <form className="project-custom-task" onSubmit={event => { event.preventDefault(); const prompt = customPrompt.trim(); if (prompt) startTask(prompt.slice(0, 52), prompt); }}><label>{localeText('What would you like the agent to do?', '¿Qué quieres que haga el agente?')}<textarea autoFocus value={customPrompt} onChange={event => setCustomPrompt(event.target.value)} placeholder={localeText('Describe a new outcome for this project…', 'Describe un nuevo resultado para este proyecto…')} rows={3}/></label><button className="new-button" disabled={!customPrompt.trim()} type="submit"><Send size={14}/>{localeText('Configure in Agent Console', 'Configurar en Consola de Agentes')}</button></form>}
          {liveProjectRuns.length > 0 && <section className="project-live-agents"><p className="eyebrow">{localeText('LIVE AGENTS', 'AGENTES EN VIVO')}</p>{liveProjectRuns.map(run => <button type="button" className="project-live-agent" key={run.id} onClick={() => onInspectRun(run)}><span className={`run-status ${run.status}`}/><span><strong>{providerName(run.provider)}</strong><small>{run.prompt}</small></span><Activity size={15}/></button>)}</section>}
          <details className="project-history-disclosure"><summary>{localeText('Recent activity and repository history', 'Actividad reciente e historial del repositorio')}<ChevronDown size={15}/></summary><div className="project-activity"><p className="eyebrow">{copy.orbitHistory}</p>{projectRuns.slice(0, 8).map(run => <button className="history-item history-item-button" type="button" key={run.id} onClick={() => onInspectRun(run)}><span className={`run-status ${run.status}`}/><div><strong>{run.prompt}</strong><small>{providerName(run.provider)} · {String(run.status).replaceAll('_', ' ')} · {formatLastUpdated(run.createdAt || run.finishedAt)}</small></div></button>)}{!projectRuns.length && <p className="empty-copy">{copy.noAgentWork}</p>}</div><div className="project-activity"><p className="eyebrow">{copy.importedHistory}</p><ProjectGitHistory project={project} copy={copy}/></div></details>
        </>}

        {activeTab === 'tasks' && <section className="project-task-workspace"><div className="project-section-heading"><div><p className="eyebrow">{copy.projectTasks}</p><h3>{localeText('The project plan, one clear step at a time.', 'El plan del proyecto, un paso claro a la vez.')}</h3></div><span>{(project.tasks || []).filter(task => !projectTaskDone(task)).length} {copy.pendingCount}</span></div><ProjectTaskGroups project={project} runs={projectRuns} copy={copy} onToggle={onToggle} onRunTask={onRunTask} onInspectRun={onInspectRun} onRefresh={onRefresh}/></section>}

        {activeTab === 'workflows' && <ProjectWorkflowLibrary project={project} onStart={startTask}/>}
        {activeTab === 'models' && <ProjectEvaluationLab project={project} providers={providers} onRefresh={onRefresh} onOpenRun={onInspectRun}/>}

        {activeTab === 'preview' && <section className="project-tool-grid">
          <button type="button" onClick={() => onPreview(project)} disabled={project.mode !== 'connected'}><Eye size={20}/><span><strong>{copy.livePreview}</strong><small>{localeText('Open the application in mobile or desktop view.', 'Abre la aplicación en vista móvil o de escritorio.')}</small></span><ChevronRight size={16}/></button>
          <button type="button" onClick={() => setDeploymentProject(project)} disabled={project.mode !== 'connected'}><Rocket size={20}/><span><strong>{localeText('Deploy', 'Publicar')}</strong><small>{localeText('Choose Vercel, Cloudflare, Netlify, or a custom target.', 'Elige Vercel, Cloudflare, Netlify o un destino personalizado.')}</small></span><ChevronRight size={16}/></button>
          <button type="button" onClick={copyClientLink}><Copy size={20}/><span><strong>{copy.clientPortal}</strong><small>{localeText('Create a safe progress link without exposing code or secrets.', 'Crea un enlace seguro de avance sin exponer código ni secretos.')}</small></span><ChevronRight size={16}/></button>
          <button type="button" onClick={() => onLogo(project)}><Sparkles size={20}/><span><strong>{copy.createLogo}</strong><small>{localeText('Generate a reviewed SVG brand asset.', 'Genera un recurso SVG de marca revisado.')}</small></span><ChevronRight size={16}/></button>
          <button type="button" onClick={simulateUsers} disabled={simulating}><FlaskConical size={20}/><span><strong>{simulating ? copy.simulatingUsers : copy.simulateUsers}</strong><small>{localeText('Get three user-perspective reactions before delivery.', 'Obtén reacciones desde tres perspectivas de usuario antes de entregar.')}</small></span><ChevronRight size={16}/></button>
          {project.deployedUrl && <a href={project.deployedUrl} target="_blank" rel="noreferrer"><ExternalLink size={20}/><span><strong>{localeText('Open live site', 'Abrir sitio publicado')}</strong><small>{project.deployedUrl}</small></span><ChevronRight size={16}/></a>}
          {simulatedFeedback.length > 0 && <div className="simulation-results">{simulatedFeedback.map((item, index) => <article key={index}><strong>{item.persona}<span>{item.score}/10</span></strong><p>{item.feedback}</p></article>)}</div>}
        </section>}

        {activeTab === 'launch' && <section className="launch-review-entry"><div className="launch-review-icon"><ShieldCheck size={26}/></div><p className="eyebrow">{copy.launchArmorShort}</p><h3>{localeText('Review evidence before calling this project ready.', 'Revisa la evidencia antes de declarar listo este proyecto.')}</h3><p>{localeText('Security Center turns local repository evidence into a clear launch gate: secrets, dependencies, privacy, local Mac exposure, and a downloadable NIST / OWASP / ISO reference map. It does not replace legal advice, a penetration test, or certification.', 'Security Center convierte evidencia local del repositorio en una puerta de lanzamiento clara: secretos, dependencias, privacidad, exposición local del Mac y un mapa descargable de referencia NIST / OWASP / ISO. No reemplaza asesoría legal, pentest o certificación.')}</p><div className="launch-review-actions"><button className="new-button" type="button" onClick={() => onSecurity?.(project)}><ShieldCheck size={15}/>{localeText('Open Security Center', 'Abrir Security Center')}</button><button className="advisor-link-button" type="button" onClick={() => onAdvisor?.(project)}><FileText size={14}/>{localeText('Launch review details', 'Detalles de revisión de lanzamiento')}</button></div></section>}

        {activeTab === 'settings' && <section className="project-settings-section">
          <div className="project-section-heading"><div><p className="eyebrow">{localeText('PROJECT SETTINGS', 'AJUSTES DEL PROYECTO')}</p><h3>{localeText('Workspace connection and local project record.', 'Conexión del espacio y registro local del proyecto.')}</h3></div></div>
          <article className="project-settings-card"><div><FolderGit2 size={19}/><span><strong>{localeText('Repository', 'Repositorio')}</strong><small>{project.repoPath || project.githubRepo || localeText('No repository connected', 'Sin repositorio conectado')}</small></span></div><p>{localeText('Orbit only references this repository. Removing the project below never deletes local files or the GitHub repository.', 'Orbit solo hace referencia a este repositorio. Eliminar el proyecto abajo nunca borra archivos locales ni el repositorio de GitHub.')}</p></article>
          <ProjectConnection key={project.id} project={project} copy={copy} refresh={onRefresh}/>
          <ProjectCompatibilityPanel project={project}/>
          <article className="project-danger-zone">
            <div><Trash2 size={19}/><span><strong>{localeText('Remove from Orbit', 'Eliminar de Orbit')}</strong><small>{localeText('Remove this project from your Orbit workspace.', 'Elimina este proyecto de tu espacio de Orbit.')}</small></span></div>
            {!removeConfirmOpen ? <button className="project-remove-button" type="button" onClick={() => setRemoveConfirmOpen(true)}><Trash2 size={14}/>{localeText('Remove project…', 'Eliminar proyecto…')}</button> : <div className="project-remove-confirm" role="alert">
              <strong>{localeText(`Remove “${project.name}” from Orbit?`, `¿Eliminar “${project.name}” de Orbit?`)}</strong>
              <p>{localeText('This removes its card and configuration from Orbit. Your local folder, source files, Git history, and GitHub repository will remain untouched.', 'Esto elimina su tarjeta y configuración de Orbit. La carpeta local, archivos, historial Git y repositorio de GitHub permanecerán intactos.')}</p>
              <div><button className="text-button" type="button" disabled={removingProject} onClick={() => setRemoveConfirmOpen(false)}>{localeText('Cancel', 'Cancelar')}</button><button className="project-remove-confirm-button" type="button" disabled={removingProject} onClick={removeProject}>{removingProject ? <RefreshCw size={14} className="spin"/> : <Trash2 size={14}/>} {removingProject ? localeText('Removing…', 'Eliminando…') : localeText('Yes, remove from Orbit', 'Sí, eliminar de Orbit')}</button></div>
            </div>}
          </article>
        </section>}
      </div>
      {notice && <p className="run-notice project-workspace-notice" role="status">{notice}</p>}
    </section>
    {deploymentProject && <DeploymentModal project={deploymentProject} copy={copy} onClose={() => setDeploymentProject(null)} onDeployed={onRefresh}/>}
  </div>;
}
export function SecurityCenterModal({ project, copy, onClose, onAdvisor, onRunTask, onRefresh }) {
  const dialogRef = useDialogFocus(onClose);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState('');
  const [privacyReviewOpen, setPrivacyReviewOpen] = useState(false);
  const [privacyDecision, setPrivacyDecision] = useState('reviewed');
  const [privacyRationale, setPrivacyRationale] = useState('');
  const [savingPrivacyReview, setSavingPrivacyReview] = useState(false);
  const isEs = typeof document !== 'undefined' && document.documentElement.lang === 'es';

  const load = async ({ refresh = false } = {}) => {
    if (refresh) setScanning(true); else setLoading(true);
    setNotice('');
    try {
      const res = await fetch(`/api/projects/${project.id}/security-center?lang=${isEs ? 'es' : 'en'}`, refresh ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: isEs ? 'es' : 'en', dependencyAudit: true })
      } : undefined);
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || localeText('Security scan could not run.', 'No se pudo ejecutar el escaneo de seguridad.'));
      setData(refresh ? result.center : result);
      if (refresh) setNotice(result.refreshError || localeText('✓ Security scan refreshed. The dependency audit was requested as part of this review.', '✓ Escaneo actualizado. La auditoría de dependencias fue solicitada como parte de esta revisión.'));
    } catch (error) { setNotice(error.message); }
    finally { if (refresh) setScanning(false); else setLoading(false); }
  };
  useEffect(() => { load(); }, [project.id]);

  const gate = data?.gate;
  const gateIcon = gate?.status === 'red' ? '●' : gate?.status === 'yellow' ? '●' : '●';
  const handleAction = item => {
    if (item.id === 'dependencies') { load({ refresh: true }); return; }
    if (item.id === 'privacy') { setPrivacyReviewOpen(true); return; }
    onClose();
    onRunTask?.(project, item.taskTitle || item.title, undefined, item.suggestedPrompt || `Review and address: ${item.title}.`);
  };
  const savePrivacyReview = async () => {
    if (!data?.privacyReview?.evidenceFingerprint) return;
    setSavingPrivacyReview(true); setNotice('');
    try {
      const res = await fetch(`/api/projects/${project.id}/security-center/privacy-review`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: privacyDecision, rationale: privacyRationale, evidenceFingerprint: data.privacyReview.evidenceFingerprint })
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || localeText('Privacy review could not be saved.', 'No se pudo guardar la revisión de privacidad.'));
      setData(result.center); setPrivacyReviewOpen(false); setPrivacyRationale('');
      setNotice(localeText('✓ Privacy review recorded against the current local evidence.', '✓ La revisión de privacidad quedó registrada contra la evidencia local actual.'));
      onRefresh?.();
    } catch (error) { setNotice(error.message); }
    finally { setSavingPrivacyReview(false); }
  };
  return <div className="modal-backdrop">
    <section ref={dialogRef} className="modal security-center-modal" role="dialog" aria-modal="true" aria-label={localeText('Security Center', 'Security Center')}>
      <button className="close" type="button" onClick={onClose} aria-label={localeText('Close Security Center', 'Cerrar Security Center')}><X size={18}/></button>
      <header className="security-center-header">
        <div><p className="eyebrow"><ShieldCheck size={14}/> {localeText('SECURITY CENTER', 'CENTRO DE SEGURIDAD')}</p><h2>{project.name}</h2><p>{localeText('Evidence-based local delivery gate. No source code or credential values leave this Mac.', 'Puerta de entrega local basada en evidencia. Ningún código fuente o valor de credencial sale de este Mac.')}</p></div>
        <div className="security-center-actions"><button className="advisor-refresh-button" type="button" disabled={loading || scanning} onClick={() => load({ refresh: true })}><RefreshCw size={14} className={scanning ? 'spin' : ''}/>{scanning ? localeText('Scanning…', 'Escaneando…') : localeText('Refresh security scan', 'Actualizar escaneo')}</button><a className="security-export-button" href={`/api/projects/${project.id}/security-evidence?lang=${isEs ? 'es' : 'en'}${data?.snapshot?.id ? `&snapshot=${encodeURIComponent(data.snapshot.id)}` : ''}`}><Download size={14}/>{localeText('Evidence report', 'Reporte de evidencia')}</a></div>
      </header>
      {notice && <p className="advisor-notice-banner" role="status">{notice}</p>}
      {loading ? <div className="advisor-loading-state"><RefreshCw size={26} className="spin-icon"/><strong>{localeText('Building local evidence…', 'Generando evidencia local…')}</strong></div> : !data ? <div className="advisor-loading-state"><AlertCircle size={26}/><strong>{localeText('Security Center could not load.', 'Security Center no pudo cargar.')}</strong><button className="new-button" type="button" onClick={() => load()}>{localeText('Try again', 'Reintentar')}</button></div> : <>
        <section className={`security-gate security-gate-${gate?.status || 'yellow'}`}>
          <div className="security-gate-signal" aria-hidden="true">{gateIcon}</div><div><p className="eyebrow">{localeText('BEFORE IT STARTS', 'ANTES DE EMPEZAR')}</p><h3>{gate?.label}</h3><p>{gate?.summary}</p></div><span>{gate?.blocked?.length || 0} {localeText('stops', 'frenos')} · {gate?.warnings?.length || 0} {localeText('things to look at', 'cosas para mirar')}</span>
        </section>
        <p className="security-disclaimer"><AlertCircle size={14}/>{localeText('This is a map of what Orbit checked. It is not a lawyer, a hacker test, or a certificate.', 'Esto es un mapa de lo que Orbit revisó. No es un abogado, ni una prueba de hacker, ni un certificado.')}</p>
        <p className="security-scan-meta">{localeText('Snapshot', 'Captura')}: {data?.snapshot?.generatedAt ? new Date(data.snapshot.generatedAt).toLocaleString() : localeText('current local view', 'vista local actual')}{data?.snapshot?.stale ? ` · ${localeText('dependency audit out of date', 'auditoría de dependencias desactualizada')}` : ''}{data?.repository?.coverage?.incomplete ? ` · ${localeText('partial scan coverage', 'cobertura de escaneo parcial')}` : ''}</p>
        {data?.repository?.coverage?.incomplete && <details className="security-evidence">
          <summary>{localeText('View scan limitations', 'Ver límites del escaneo')}</summary>
          {[
            ['unreadablePaths', localeText('Could not read', 'No se pudo leer')],
            ['skippedSymlinks', localeText('Skipped symbolic links', 'Enlaces simbólicos omitidos')],
            ['partialFiles', localeText('Only partially read', 'Lectura parcial')]
          ].map(([key, label]) => data.repository.coverage[key]?.length > 0 && <p key={key}>{label}: {data.repository.coverage[key].join(', ')}</p>)}
          {data.repository.coverage.scanLimitReached && <p>{localeText('The file count or directory traversal limit was reached.', 'Se alcanzó el límite de archivos o de recorrido de directorios.')}</p>}
        </details>}
        {privacyReviewOpen && <section className="privacy-review-panel"><p className="eyebrow">{localeText('PRIVACY REVIEW RECORD', 'REGISTRO DE REVISIÓN DE PRIVACIDAD')}</p><h3>{localeText('Record a responsible review', 'Registra una revisión responsable')}</h3><p>{localeText('This records an internal decision against the current local evidence. It does not create legal approval or certify compliance.', 'Esto registra una decisión interna sobre la evidencia local actual. No crea aprobación legal ni certifica cumplimiento.')}</p><select value={privacyDecision} onChange={event => setPrivacyDecision(event.target.value)}><option value="reviewed">{localeText('Reviewed', 'Revisado')}</option><option value="not_applicable">{localeText('Not applicable', 'No aplica')}</option></select><textarea value={privacyRationale} onChange={event => setPrivacyRationale(event.target.value)} maxLength={1200} placeholder={localeText('Brief rationale and responsible owner (required)', 'Justificación breve y persona responsable (requerido)')}/><div><button type="button" className="new-button" disabled={savingPrivacyReview || privacyRationale.trim().length < 8} onClick={savePrivacyReview}>{savingPrivacyReview ? localeText('Saving…', 'Guardando…') : localeText('Save review record', 'Guardar registro')}</button><button type="button" className="text-button" onClick={() => setPrivacyReviewOpen(false)}>{localeText('Cancel', 'Cancelar')}</button></div></section>}
        <section className="security-check-grid">
          {(data?.checks || []).map(item => <article className={`security-check-card ${item.status}`} key={item.id}>
            <div className="security-check-top"><span className={`security-status-dot ${item.status}`}/><strong>{item.title}</strong><small>{String(item.status).replaceAll('_', ' ')}</small></div>
            <p>{item.detail}</p>
            {item.evidence?.length > 0 && <div className="security-evidence"><FileCode size={13}/>{item.evidence.slice(0, 5).map((entry, index) => <code key={index}>{entry}</code>)}</div>}
            <div className="security-check-actions"><button type="button" className="add-task-btn" onClick={() => handleAction(item)}><Sparkles size={13}/>{item.id === 'dependencies' ? localeText('Run dependency audit', 'Ejecutar auditoría de dependencias') : item.id === 'privacy' ? localeText('Open privacy evidence', 'Abrir evidencia de privacidad') : localeText('Review with agent', 'Revisar con agente')}</button></div>
          </article>)}
        </section>
        <section className="security-framework-map"><div><p className="eyebrow">{localeText('EVIDENCE MAP', 'MAPA DE EVIDENCIA')}</p><h3>{localeText('Reference controls for your delivery record', 'Controles de referencia para tu registro de entrega')}</h3></div><p>{localeText('Use this to organize evidence. It is not a claim of conformance.', 'Úsalo para organizar evidencia. No es una afirmación de conformidad.')}</p><div className="security-framework-list">{(data?.frameworkMappings || []).map(item => <article key={item.id}><span className={`security-status-dot ${item.status}`}/><div><strong>{item.area}</strong><small>{item.nist}</small><small>{item.asvs}</small><small>{item.iso}</small></div></article>)}</div></section>
        <section className="security-runtime-summary"><p className="eyebrow">{localeText('LOCAL RUNTIME', 'ENTORNO LOCAL')}</p><div><span>{localeText('Orbit binding', 'Enlace de Orbit')}<strong>{data?.runtime?.orbitBoundToLoopback ? '127.0.0.1 only' : localeText('Review required', 'Revisión requerida')}</strong></span><span>{data?.runtime?.platform === 'darwin' ? localeText('macOS firewall', 'Firewall macOS') : localeText('Computer lock', 'Candado de la computadora')}<strong>{data?.runtime?.firewall?.status === 'not_applicable' ? localeText('Checked on a Mac', 'Se revisa en una Mac') : (data?.runtime?.firewall?.status || 'unknown')}</strong></span><span>{data?.runtime?.platform === 'darwin' ? localeText('FileVault', 'FileVault') : localeText('Disk lock', 'Candado del disco')}<strong>{data?.runtime?.fileVault?.status === 'not_applicable' ? localeText('Checked on a Mac', 'Se revisa en una Mac') : (data?.runtime?.fileVault?.status || 'unknown')}</strong></span><span>{localeText('Public preview tunnels', 'Túneles públicos de preview')}<strong>{data?.runtime?.activeTunnels?.length || 0}</strong></span></div></section>
      </>}
    </section>
  </div>;
}
export function LaunchAdvisorModal({ project, copy, onClose, onRunTask, onRefresh }) {
  const dialogRef = useDialogFocus(onClose);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('hardening');
  const [copied, setCopied] = useState(false);
  const [addingTask, setAddingTask] = useState({});
  const [notice, setNotice] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const isEs = typeof document !== 'undefined' && document.documentElement.lang === 'es';

  const loadAdvisory = async ({ refresh = false } = {}) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setNotice('');
    try {
      const url = `/api/projects/${project.id}/launch-advisory?lang=${isEs ? 'es' : 'en'}`;
      const res = await fetch(url, refresh ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: isEs ? 'es' : 'en', skipAi: true })
      } : undefined);
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Failed to generate advisory');
      setData(result);
      if (refresh) setNotice(isEs ? '✓ Revisión actualizada con la evidencia actual del repositorio.' : '✓ Review refreshed with the repository’s current evidence.');
    } catch (err) {
      setNotice(err.message);
    } finally {
      if (refresh) setRefreshing(false);
      else setLoading(false);
    }
  };

  useEffect(() => {
    loadAdvisory();
  }, [project.id]);

  const handleCopyReport = async () => {
    if (!data?.clientAdvisory?.markdownReport) return;
    try {
      await navigator.clipboard.writeText(data.clientAdvisory.markdownReport);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setNotice('Could not copy to clipboard');
    }
  };

  const handleAddTask = async (taskTitle, purpose) => {
    setAddingTask(prev => ({ ...prev, [taskTitle]: true }));
    try {
      const res = await fetch(`/api/projects/${project.id}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: taskTitle,
          due: 'Pre-Launch',
          description: `Pre-launch hardening requirement for ${project.name}`,
          purpose: purpose || 'Ensure production security and bulletproof stability before launch.'
        })
      });
      if (res.ok) {
        setNotice(`✓ "${taskTitle}" ${isEs ? 'añadida a las tareas del proyecto' : 'added to project tasks'}`);
        if (onRefresh) onRefresh();
      }
    } catch (e) {
      setNotice(e.message);
    } finally {
      setAddingTask(prev => ({ ...prev, [taskTitle]: false }));
    }
  };

  const handleHardenWithAgent = (check) => {
    onClose();
    if (onRunTask) {
      onRunTask(check.taskTitle || check.title, check.suggestedPrompt, project);
    }
  };

  const score = data?.readinessScore ?? 0;
  const blocked = data?.launchGate?.status === 'blocked';
  const scoreColor = blocked || score < 70 ? '#dc2626' : score >= 85 ? '#16a34a' : '#d97706';
  const scoreBg = blocked || score < 70 ? '#fee2e2' : score >= 85 ? '#dcfce7' : '#fef3c7';
  const visibleChecks = (data?.hardeningChecks || []).filter(check => activeTab === 'trust' ? check.category === 'trust' : check.category !== 'trust');

  return (
    <div className="modal-backdrop">
      <section
        ref={dialogRef}
        className="modal launch-advisor-modal"
        role="dialog"
        aria-modal="true"
        aria-label={copy.launchArmor}
      >
        <button className="close" onClick={onClose} aria-label={localeText('Close', 'Cerrar')}>
          <X size={18} />
        </button>

        <div className="advisor-header">
          <div className="advisor-header-title">
            <span className="eyebrow" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#6c54e8' }}>
              <ShieldCheck size={14} /> {copy.launchArmor.toUpperCase()}
            </span>
            <h2>{project.name}</h2>
            <p className="advisor-subtitle">
              {data?.architecture?.isMultiTenant
                ? (isEs ? 'Auditoría Pre-Launch para arquitectura Multi-Tenant / SaaS con aislamiento estricto.' : 'Pre-launch audit for Multi-Tenant / SaaS architecture with strict isolation.')
                : (isEs ? 'Auditoría de seguridad, blindaje técnico y recomendaciones de entrega a cliente.' : 'Security hardening audit, technical checks, and client delivery advisory.')}
            </p>
          </div>

          <div className="advisor-header-actions">
            <button className="advisor-refresh-button" type="button" onClick={() => loadAdvisory({ refresh: true })} disabled={loading || refreshing} title={isEs ? 'Vuelve a inspeccionar el repositorio después de aplicar cambios.' : 'Inspect the repository again after applying changes.'}>
              <RefreshCw size={14} className={refreshing ? 'spin' : ''}/>{refreshing ? (isEs ? 'Revisando…' : 'Reviewing…') : (isEs ? 'Volver a revisar' : 'Re-scan review')}
            </button>
            <div className="advisor-score-badge" style={{ background: scoreBg, borderColor: scoreColor }}>
              <span className="score-num" style={{ color: scoreColor }}>{loading ? '…' : `${score}%`}</span>
              <small style={{ color: scoreColor }}>{copy.launchReadinessScore}</small>
            </div>
          </div>
        </div>

        {data?.architecture?.detectedStack && (
          <div className="advisor-stack-chips">
            {data.architecture.detectedStack.map((st, i) => (
              <span key={i} className="stack-chip">
                {st.includes('RLS') || st.includes('Multi-Tenant') ? '🛡️ ' : st.includes('Stripe') ? '💳 ' : '⚡ '}
                {st}
              </span>
            ))}
          </div>
        )}

        {!loading && data?.launchGate && <div className={`launch-gate-banner ${blocked ? 'blocked' : 'review'}`}>
          <ShieldAlert size={16}/>
          <div>
            <strong>{blocked ? (isEs ? 'Lanzamiento bloqueado hasta resolver requisitos esenciales' : 'Launch blocked until essential requirements are resolved') : (isEs ? 'Revisión humana requerida antes del lanzamiento' : 'Human review required before launch')}</strong>
            <p>{blocked
              ? (isEs ? `${data.launchGate.blockers.length} requisito(s) de privacidad o confianza no tienen evidencia local.` : `${data.launchGate.blockers.length} privacy or trust requirement(s) have no local evidence.`)
              : (isEs ? 'Orbit no certifica cumplimiento legal. Confirma las decisiones con la persona responsable y asesoría legal.' : 'Orbit does not certify legal compliance. Confirm decisions with the responsible owner and qualified legal counsel.')}</p>
          </div>
        </div>}

        {!loading && data?.technicalEvidence?.repoConnected === false && <div className="legal-limit-note">
          <FolderGit2 size={15}/><span>{isEs ? 'Revisión limitada: este proyecto solo tiene una referencia remota. Conecta una carpeta local del repositorio para que Orbit inspeccione el código y dé recomendaciones basadas en evidencia.' : 'Limited review: this project only has a remote reference. Connect a local repository folder so Orbit can inspect code and make evidence-based recommendations.'}</span>
        </div>}

        <div className="advisor-nav-tabs">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'hardening' ? 'active' : ''}`}
            onClick={() => setActiveTab('hardening')}
          >
            <ShieldAlert size={14} />
            {copy.hardeningTab}
            {data?.hardeningChecks?.filter(check => check.category !== 'trust').length ? ` (${data.hardeningChecks.filter(check => check.category !== 'trust').length})` : ''}
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'trust' ? 'active' : ''}`}
            onClick={() => setActiveTab('trust')}
          >
            <ShieldCheck size={14} />
            {isEs ? '🧾 Privacidad y confianza' : '🧾 Privacy & Trust'}
            {data?.hardeningChecks?.filter(check => check.category === 'trust').length ? ` (${data.hardeningChecks.filter(check => check.category === 'trust').length})` : ''}
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'advisory' ? 'active' : ''}`}
            onClick={() => setActiveTab('advisory')}
          >
            <FileText size={14} />
            {copy.clientAdvisoryTab}
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'growth' ? 'active' : ''}`}
            onClick={() => setActiveTab('growth')}
          >
            <Sparkles size={14} />
            {copy.growthIdeasTab}
            {data?.growthIdeas?.length ? ` (${data.growthIdeas.length})` : ''}
          </button>
        </div>

        {notice && (
          <div className="advisor-notice-banner">
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="advisor-loading-state">
            <RefreshCw size={26} className="spin-icon" />
            <strong>{copy.advisorAnalyzing}</strong>
            <p>{isEs ? 'Revisando modelos de datos, aislamiento de tenants, endpoints y webhooks...' : 'Inspecting schemas, tenant isolation, routes, and webhook handlers...'}</p>
          </div>
        ) : (
          <div className="advisor-body-content">
            {(activeTab === 'hardening' || activeTab === 'trust') && (
              <div className="hardening-checks-list">
                {activeTab === 'trust' && <div className="legal-limit-note"><ShieldAlert size={15}/><span>{isEs ? 'Orbit verifica evidencia local y riesgos técnicos. No sustituye a un abogado ni certifica GDPR, CCPA, COPPA u otra regulación.' : 'Orbit verifies local evidence and technical risks. It does not replace legal counsel or certify GDPR, CCPA, COPPA, or any regulation.'}</span></div>}
                {visibleChecks.map(check => {
                  const verified = check.status === 'pass';
                  const notApplicable = check.status === 'not_applicable';
                  const actionable = ['blocked', 'needs_review', 'needs_decision', 'not_reviewed'].includes(check.status);
                  return (
                  <article key={check.id} className={`hardening-card ${verified ? 'verified' : notApplicable ? 'not-applicable' : check.severity.toLowerCase()}`}>
                    <div className="check-card-header">
                      <span className={`severity-tag ${verified ? 'verified' : notApplicable ? 'not-applicable' : check.severity.toLowerCase()}`}>
                        {verified ? (isEs ? 'VERIFICADO' : 'VERIFIED') : notApplicable ? (isEs ? 'NO REQUERIDO' : 'NOT REQUIRED') : check.severity === 'CRITICAL' ? copy.criticalSeverity : check.severity === 'HIGH' ? copy.highSeverity : copy.mediumSeverity}
                      </span>
                      <span className="category-tag">{check.category.toUpperCase()}</span>
                      <span className="status-tag">{check.status === 'pass' ? (isEs ? '✓ Evidencia encontrada' : '✓ Evidence found') : check.status === 'blocked' ? (isEs ? '⛔ Bloquea lanzamiento' : '⛔ Blocks launch') : check.status === 'human_review_required' ? (isEs ? '👤 Revisión humana' : '👤 Human review') : check.status === 'not_reviewed' ? (isEs ? '🔍 Conecta repo para revisar' : '🔍 Connect repo to review') : check.status === 'needs_review' ? (isEs ? '🔍 Revisión recomendada' : '🔍 Review recommended') : check.status === 'not_applicable' ? (isEs ? '— No aplica según evidencia' : '— Not applicable from evidence') : (isEs ? '⚡ Decisión requerida' : '⚡ Decision required')}</span>
                    </div>
                    <h3>{check.title}</h3>
                    <p className="check-explanation">{check.explanation}</p>

                    {check.evidence?.length > 0 && <p className="check-evidence"><FileCode size={12}/>{isEs ? 'Evidencia local:' : 'Local evidence:'} {check.evidence.join(', ')}</p>}

                    {!verified && check.status !== 'not_applicable' && <div className="client-impact-box">
                      <strong>{isEs ? '⚠️ Impacto para el Cliente:' : '⚠️ Business & Client Impact:'}</strong>
                      <p>{check.clientImpact}</p>
                    </div>}

                    {!verified && check.status !== 'not_applicable' && check.implementationGuide && (
                      <div className="impl-guide-box">
                        <small>{isEs ? 'Guía de Implementación / Código:' : 'Implementation Guide / Code:'}</small>
                        <pre>{check.implementationGuide}</pre>
                      </div>
                    )}

                    {actionable && <div className="check-actions">
                      <button
                        type="button"
                        className="new-button harden-agent-btn"
                        onClick={() => handleHardenWithAgent(check)}
                      >
                        <Play size={13} /> {copy.armorWithAgent}
                      </button>
                      <button
                        type="button"
                        className="text-button add-task-btn"
                        disabled={addingTask[check.taskTitle]}
                        onClick={() => handleAddTask(check.taskTitle, check.explanation)}
                      >
                        <Plus size={14} /> {addingTask[check.taskTitle] ? '...' : copy.addToProjectTasks}
                      </button>
                    </div>}
                  </article>
                );})}
              </div>
            )}

            {activeTab === 'advisory' && (
              <div className="client-advisory-tab-view">
                <div className="report-cta-bar">
                  <div>
                    <strong>{isEs ? 'Informe Ejecutivo para el Cliente' : 'Client Delivery Executive Report'}</strong>
                    <p>{isEs ? 'Requisitos que el cliente debe proveer y checklist de liberación técnica.' : 'Prerequisites the client must fulfill and production sign-off checklist.'}</p>
                  </div>
                  <button
                    type="button"
                    className="new-button copy-markdown-btn"
                    onClick={handleCopyReport}
                  >
                    {copied ? <CheckCheck size={14} /> : <Copy size={14} />}
                    {copied ? copy.reportCopied : copy.copyClientReport}
                  </button>
                </div>

                <div className="client-steps-container">
                  <h4>{isEs ? '1. Prerrequisitos que debe completar el cliente antes del lanzamiento' : '1. Client Pre-Launch Requirements'}</h4>
                  <div className="client-steps-grid">
                    {data?.clientAdvisory?.clientActionItems?.map(item => (
                      <div key={item.step} className="client-step-item">
                        <div className="step-num">{item.step}</div>
                        <div className="step-content">
                          <div className="step-header">
                            <strong>{item.title}</strong>
                            <span className="step-responsible">{item.responsible}</span>
                          </div>
                          <p>{item.action}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="production-checklist-container">
                  <h4>{isEs ? '2. Checklist Técnico de Liberación a Producción' : '2. Production Release Verification'}</h4>
                  <ul className="prod-checklist-ul">
                    {data?.clientAdvisory?.productionChecklist?.map((c, i) => (
                      <li key={i}>
                        <CheckCircle2 size={15} color="#16a34a" />
                        <span>{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="markdown-preview-card">
                  <div className="preview-top">
                    <span>{isEs ? 'Vista previa del informe (Markdown):' : 'Report Preview (Markdown):'}</span>
                    <button type="button" className="text-button" onClick={handleCopyReport}>
                      <Copy size={12} /> {copied ? copy.reportCopied : copy.copyClientReport}
                    </button>
                  </div>
                  <pre>{data?.clientAdvisory?.markdownReport}</pre>
                </div>
              </div>
            )}

            {activeTab === 'growth' && (
              <div className="growth-ideas-tab-view">
                <p className="growth-intro">
                  {isEs
                    ? 'Ideas estratégicas para proponer al cliente como Fase 2 tras el lanzamiento inicial. Diseñadas para aumentar retención, valor percibido y facturación recurrente.'
                    : 'Strategic Phase 2 feature opportunities to present to the client post-launch. Designed to boost retention, perceived value, and recurring expansion revenue.'}
                </p>

                <div className="growth-cards-grid">
                  {data?.growthIdeas?.map(idea => (
                    <article key={idea.id} className="growth-card">
                      <div className="growth-card-top">
                        <span className="growth-category">{idea.category}</span>
                        <div className="growth-badges">
                          <span className="impact-badge">{isEs ? `Impacto: ${idea.impact}` : `Impact: ${idea.impact}`}</span>
                          <span className="effort-badge">{isEs ? `Esfuerzo: ${idea.effort}` : `Effort: ${idea.effort}`}</span>
                        </div>
                      </div>
                      <h3>{idea.title}</h3>
                      <p className="growth-desc">{idea.description}</p>
                      <div className="growth-client-val">
                        <strong>{isEs ? '💡 Valor para el Cliente / Monetización:' : '💡 Client Value / Upsell Potential:'}</strong>
                        <span>{idea.clientValue}</span>
                      </div>
                      <div className="growth-actions">
                        <button
                          type="button"
                          className="new-button"
                          onClick={() => handleHardenWithAgent({ taskTitle: idea.taskTitle, suggestedPrompt: idea.suggestedPrompt })}
                        >
                          <Sparkles size={13} /> {isEs ? 'Prototipar con Agente' : 'Build with Agent'}
                        </button>
                        <button
                          type="button"
                          className="text-button add-task-btn"
                          disabled={addingTask[idea.taskTitle]}
                          onClick={() => handleAddTask(idea.taskTitle, idea.description)}
                        >
                          <Plus size={14} /> {addingTask[idea.taskTitle] ? '...' : copy.addToProjectTasks}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
export function LogoGeneratorModal({ project, copy, onClose }) {
  const dialogRef = useDialogFocus(onClose);
  const [svg, setSvg] = useState('');
  const [style, setStyle] = useState('minimalist tech');
  const [brief, setBrief] = useState('');
  const [briefMode, setBriefMode] = useState('guided');
  const [audience, setAudience] = useState('');
  const [coreValue, setCoreValue] = useState('');
  const [loading, setLoading] = useState(false);
  const [briefLoading, setBriefLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const generateBrief = async () => {
    setBriefLoading(true); setNotice('');
    try {
      const response = await fetch(`/api/projects/${project.id}/brand-brief`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ brandName: project.name, audience, coreValue }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not generate the brand brief.');
      setBrief(body.brief); setNotice('✓ Brand direction ready below. Review it, then generate the logo.');
    } catch (error) { setNotice(error.message); } finally { setBriefLoading(false); }
  };
  const generate = async () => {
    setLoading(true); setNotice('');
    try {
      const response = await fetch(`/api/projects/${project.id}/generate-logo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ style, brief, saveToProject: true }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not generate logo.');
      setSvg(body.svg); setNotice(body.savedToProject ? '✓ Logo saved to project public/logo.svg.' : '✓ Logo generated.');
    } catch (error) { setNotice(error.message); } finally { setLoading(false); }
  };
  const svgUrl = svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : '';
  return <div className="modal-backdrop"><section ref={dialogRef} className="modal logo-generator" role="dialog" aria-modal="true" aria-label={copy.aiLogoFor.replace('{project}', project.name)}><button className="close" onClick={onClose} aria-label={localeText('Close logo generator', 'Cerrar generador de logo')}><X size={18}/></button><p className="eyebrow">{copy.brandIdentity}</p><h2>{copy.aiLogoFor.replace('{project}', project.name)}</h2><div className="logo-preview">{svgUrl ? <img src={svgUrl} alt={copy.aiLogoFor.replace('{project}', project.name)}/> : <span>{copy.logoChooseStyle}</span>}</div><div className="logo-controls"><select value={style} onChange={event => setStyle(event.target.value)}><option value="minimalist tech">{copy.logoMinimalist}</option><option value="luxury corporate">{copy.logoCorporate}</option><option value="geometric colorful">{copy.logoGeometric}</option></select><div className="brief-tabs"><button type="button" className={briefMode === 'guided' ? 'tab active' : 'tab'} onClick={() => setBriefMode('guided')}>{copy.logoGuide}</button><button type="button" className={briefMode === 'write' ? 'tab active' : 'tab'} onClick={() => setBriefMode('write')}>{copy.logoWrite}</button></div>{briefMode === 'guided' ? <div className="guided-brief"><label>{copy.logoAudience}<input value={audience} onChange={event => setAudience(event.target.value)} placeholder={copy.logoAudiencePlaceholder}/></label><label>{copy.logoMission}<input value={coreValue} onChange={event => setCoreValue(event.target.value)} placeholder={copy.logoMissionPlaceholder}/></label><button type="button" className="new-button" onClick={generateBrief} disabled={briefLoading || !audience.trim() || !coreValue.trim()}>{briefLoading ? copy.logoThinking : `✦ ${copy.logoSuggest}`}</button>{brief && <p className="brief-preview">{brief}</p>}</div> : <textarea className="logo-brief" placeholder={copy.logoBriefPlaceholder} value={brief} onChange={event => setBrief(event.target.value)} rows={4}/>}<button className="new-button" onClick={generate} disabled={loading}>{loading ? copy.logoDesigning : `✦ ${copy.logoGenerate}`}</button></div><p className="secret-copy">{copy.logoSafeSave}</p>{notice && <p className="run-notice">{notice}</p>}</section></div>;
}
export function ProjectPreviewModal({ project, copy, onClose }) {
  const dialogRef = useDialogFocus(onClose);
  const localeText = useLocaleText();
  const [preview, setPreview] = useState(null);
  const [mode, setMode] = useState('desktop');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [inspectorActive, setInspectorActive] = useState(false);
  const [inspectorPrompt, setInspectorPrompt] = useState('');
  const [notice, setNotice] = useState('');
  const [sharedUrl, setSharedUrl] = useState('');
  const [sharing, setSharing] = useState(false);
  const [needsCloudflared, setNeedsCloudflared] = useState(false);
  const [installingCloudflared, setInstallingCloudflared] = useState(false);
  const [dependencySetup, setDependencySetup] = useState(null);
  const [dependencyApprovalBusy, setDependencyApprovalBusy] = useState('');
  const previewStarting = useRef(false);
  const start = async (restart = false) => {
    if (previewStarting.current) return;
    previewStarting.current = true;
    setLoading(true); setError('');
    try {
      if (restart) {
        const stopped = await fetch(`/api/projects/${project.id}/preview`, { method: 'DELETE' });
        const stoppedBody = await stopped.json().catch(() => ({}));
        if (!stopped.ok) throw new Error(stoppedBody.error || localeText('Could not stop the preview for restart.', 'No se pudo detener la vista previa para reiniciarla.'));
        setPreview(null);
        setSharedUrl('');
        setNotice(localeText('Restarting the preview. Create a new share link if needed.', 'Reiniciando la vista previa. Crea un nuevo enlace para compartir si lo necesitas.'));
      }
      const response = await fetch(`/api/projects/${project.id}/preview`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (response.status === 409 && body.reason === 'project_dependency_approval') {
        setDependencySetup({
          plans: Array.isArray(body.setupPlans) ? body.setupPlans : [],
          hash: body.setupHash || '',
          approvalEndpoint: body.approvalEndpoint || '',
          message: body.error || localeText('Review the dependency setup before starting this project.', 'Revisa la instalación de dependencias antes de iniciar este proyecto.')
        });
        return;
      }
      if (!response.ok) throw new Error(body.error || localeText('Could not start preview server.', 'No se pudo iniciar el servidor de vista previa.'));
      setDependencySetup(null);
      setPreview(body);
    } catch (requestError) { setError(requestError.message); } finally { previewStarting.current = false; setLoading(false); }
  };
  const approvePreviewDependencies = async ({ allowScripts = false, allowPackageCode = false } = {}) => {
    if (!dependencySetup?.hash || !dependencySetup?.approvalEndpoint) return;
    const expectedEndpoint = `/api/projects/${project.id}/dependencies/prepare`;
    if (dependencySetup.approvalEndpoint !== expectedEndpoint) {
      setError(localeText('Orbit rejected an unexpected dependency approval address.', 'Orbit rechazó una dirección inesperada para aprobar dependencias.'));
      return;
    }
    if ((allowScripts || allowPackageCode) && !window.confirm(localeText(
      'These packages can run code on this computer while they install. Continue only if you trust them.',
      'Estos paquetes pueden correr código en tu computadora mientras se instalan. Sigue solo si confías en ellos.'
    ))) return;
    setDependencyApprovalBusy(allowPackageCode ? 'code' : allowScripts ? 'scripts' : 'safe');
    setError('');
    try {
      const response = await fetch(expectedEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consent: true, hash: dependencySetup.hash, ...(allowScripts ? { allowScripts: true } : {}), ...(allowPackageCode ? { allowPackageCode: true } : {}) })
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 409 && body.setupHash) {
        setDependencySetup(current => ({
          ...current,
          hash: body.setupHash,
          plans: Array.isArray(body.setupPlans) ? body.setupPlans : current.plans,
          message: body.error || current.message
        }));
      }
      if (!response.ok) throw new Error(body.error || localeText('Could not install the approved dependencies.', 'No se pudieron instalar las dependencias aprobadas.'));
      setDependencySetup(null);
      setNotice(allowScripts
        ? localeText('Dependencies installed with package scripts explicitly enabled. Starting preview…', 'Dependencias instaladas con scripts habilitados explícitamente. Iniciando vista previa…')
        : localeText('Dependencies installed safely with package scripts disabled. Starting preview…', 'Dependencias instaladas de forma segura con scripts deshabilitados. Iniciando vista previa…'));
      await start();
    } catch (approvalError) {
      setError(approvalError.message);
    } finally {
      setDependencyApprovalBusy('');
    }
  };
  const submitInspector = async event => {
    event.preventDefault();
    if (!inspectorPrompt.trim()) return;
    setNotice(localeText('Sending visual instruction to agent…', 'Enviando instrucción visual al agente…'));
    try {
      const response = await fetch('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: project.id, provider: 'auto', prompt: `Visual change requested from Live Preview: ${inspectorPrompt.trim()}` }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || localeText('Could not start agent.', 'No se pudo iniciar el agente.'));
      setInspectorPrompt(''); setInspectorActive(false); setNotice(localeText('✓ Helper started. The changes stay on a copy until you look.', '✓ Ayudante iniciado. Los cambios se quedan en una copia hasta que tú mires.'));
    } catch (requestError) { setNotice(requestError.message); }
  };
  const sharePreview = async () => {
    setSharing(true); setNotice('');
    try {
      const response = await fetch(`/api/projects/${project.id}/preview-share`, { method: 'POST' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || localeText('Could not share the preview.', 'No se pudo compartir la vista previa.'));
      setSharedUrl(body.url);
      setNeedsCloudflared(false);
      setNotice(localeText('Temporary public preview is active. Anyone with this link can view it until you stop sharing.', 'La vista previa pública temporal está activa. Cualquiera con este enlace puede verla hasta que dejes de compartir.'));
    } catch (requestError) { if (/cloudflare tunnel is not installed/i.test(requestError.message)) setNeedsCloudflared(true); else setNotice(requestError.message); } finally { setSharing(false); }
  };
  const installCloudflared = async () => {
    setInstallingCloudflared(true); setNotice('');
    try {
      const response = await fetch('/api/tools/cloudflared/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: true }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || localeText('Could not install Cloudflare Tunnel.', 'No se pudo instalar Cloudflare Tunnel.'));
      setNeedsCloudflared(false);
      setNotice(localeText('Cloudflare Tunnel is installed locally. You can now create the temporary link.', 'Cloudflare Tunnel se instaló localmente. Ahora puedes crear el enlace temporal.'));
    } catch (requestError) { setNotice(requestError.message); } finally { setInstallingCloudflared(false); }
  };
  const stopSharing = async () => {
    await fetch(`/api/projects/${project.id}/preview-share`, { method: 'DELETE' }).catch(() => {});
    setSharedUrl('');
    setNotice(localeText('Public preview link stopped.', 'El enlace público de vista previa se detuvo.'));
  };
  const copySharedUrl = async () => {
    try { await navigator.clipboard.writeText(sharedUrl); setNotice(localeText('Public preview link copied.', 'Enlace público de vista previa copiado.')); }
    catch { setNotice(localeText('Copy the public link from the field below.', 'Copia el enlace público desde el campo de abajo.')); }
  };
  useEffect(() => { start(); return () => { fetch(`/api/projects/${project.id}/preview`, { method: 'DELETE' }).catch(() => {}); }; }, [project.id]);
  return <div className="modal-backdrop"><section ref={dialogRef} className="modal live-preview" role="dialog" aria-modal="true" aria-label={`${copy.livePreview}: ${project.name}`}><button className="close" onClick={onClose} aria-label={localeText('Close live preview', 'Cerrar vista previa en vivo')}><X size={18}/></button><div className="preview-header"><div><p className="eyebrow">{copy.livePreview}</p><h2>{project.name}</h2><small>{preview?.source ? `${localeText('Serving', 'Sirviendo')}: ${preview.source}` : copy.previewStarting}</small></div><div className="preview-mode"><button className={mode === 'mobile' ? 'active' : ''} onClick={() => setMode('mobile')}><Smartphone size={14}/>{copy.previewMobile}</button><button className={mode === 'desktop' ? 'active' : ''} onClick={() => setMode('desktop')}><Monitor size={14}/>{copy.previewDesktop}</button><button className={inspectorActive ? 'inspector-toggle active' : 'inspector-toggle'} onClick={() => setInspectorActive(current => !current)}><Eye size={14}/>{inspectorActive ? copy.previewCancel : copy.visualInspector}</button></div></div>{inspectorActive && <form className="visual-inspector" onSubmit={submitInspector}><input autoFocus value={inspectorPrompt} onChange={event => setInspectorPrompt(event.target.value)} placeholder={copy.previewInspectorPlaceholder}/><button className="new-button" type="submit">{copy.applyChange}</button></form>}{notice && <p className="run-notice">{notice}</p>}{dependencySetup && <section className="preview-dependency-approval" aria-labelledby="preview-dependency-title" aria-live="polite"><div><p className="eyebrow">{localeText('DEPENDENCY APPROVAL', 'APROBACIÓN DE DEPENDENCIAS')}</p><h3 id="preview-dependency-title">{localeText('Review before Orbit starts this project', 'Revisa antes de que Orbit inicie este proyecto')}</h3><p>{dependencySetup.message}</p></div><ul>{dependencySetup.plans.map((plan, index) => <li key={`${plan.ecosystem}-${plan.directory}-${index}`}><span>{plan.ecosystem}</span><code>{plan.command}</code><small>{localeText('Working directory', 'Directorio de trabajo')}: {plan.directory}</small></li>)}</ul><p className="preview-dependency-safety"><ShieldCheck size={14}/>{localeText('Recommended: install with package scripts disabled. Nothing runs until you approve.', 'Recomendado: instalar con scripts de paquetes deshabilitados. Nada se ejecuta hasta que lo apruebes.')}</p><div className="preview-dependency-actions">{(dependencySetup.plans || []).some(plan => plan.requiresScriptsConsent) ? <button className="text-button danger-button" type="button" disabled={Boolean(dependencyApprovalBusy)} onClick={() => approvePreviewDependencies({ allowPackageCode: true })}>{dependencyApprovalBusy === 'code' ? localeText('Installing…', 'Instalando…') : localeText('Yes, this can run code, then start', 'Sí, puede correr código, y empieza')}</button> : <><button className="new-button" type="button" disabled={Boolean(dependencyApprovalBusy)} onClick={() => approvePreviewDependencies()}>{dependencyApprovalBusy === 'safe' ? localeText('Installing safely…', 'Instalando de forma segura…') : localeText('Approve safely & start preview', 'Aprobar de forma segura e iniciar vista previa')}</button><button className="text-button danger-button" type="button" disabled={Boolean(dependencyApprovalBusy)} onClick={() => approvePreviewDependencies({ allowScripts: true })}>{dependencyApprovalBusy === 'scripts' ? localeText('Installing with scripts…', 'Instalando con scripts…') : localeText('Allow install scripts & start', 'Permitir scripts e iniciar')}</button></>}</div></section>}{loading && <p className="empty-copy" role="status">{copy.previewSandbox}</p>}{error && <div className="run-notice" role="alert">{error}</div>}{preview?.url && <div className={`preview-frame ${mode}`}><iframe title={`${copy.livePreview}: ${project.name}`} src={preview.url}/></div>}{preview?.url && <section className="preview-share"><div><strong>{localeText('Share this preview', 'Compartir esta vista previa')}</strong><p>{needsCloudflared ? localeText('Cloudflare Tunnel is needed to create a temporary public link. It will be installed only after you explicitly approve it.', 'Cloudflare Tunnel es necesario para crear un enlace público temporal. Solo se instalará después de tu aprobación explícita.') : localeText('Creates a temporary public link. Anyone with the link can view this development preview until you stop it.', 'Crea un enlace público temporal. Cualquiera con el enlace podrá ver esta vista previa hasta que la detengas.')}</p></div>{sharedUrl ? <div className="preview-share-controls"><input readOnly value={sharedUrl} aria-label={localeText('Temporary public preview link', 'Enlace público temporal de vista previa')}/><button className="text-button" onClick={copySharedUrl}><Copy size={14}/>{localeText('Copy link', 'Copiar enlace')}</button><a className="text-button" href={sharedUrl} target="_blank" rel="noreferrer"><ExternalLink size={14}/>{localeText('Open', 'Abrir')}</a><button className="text-button danger-button" onClick={stopSharing}><Square size={13}/>{localeText('Stop sharing', 'Dejar de compartir')}</button></div> : needsCloudflared ? <button className="new-button" disabled={installingCloudflared} onClick={installCloudflared}>{installingCloudflared ? localeText('Installing Cloudflare Tunnel…', 'Instalando Cloudflare Tunnel…') : localeText('Install Cloudflare Tunnel', 'Instalar Cloudflare Tunnel')}</button> : <button className="new-button" disabled={sharing} onClick={sharePreview}>{sharing ? localeText('Creating secure link…', 'Creando enlace seguro…') : localeText('Share temporary preview', 'Compartir vista previa temporal')}</button>}</section>}<div className="preview-actions"><button className="text-button" disabled={loading || Boolean(dependencyApprovalBusy)} onClick={() => start(true)}><RefreshCw size={14}/>{copy.restartPreview}</button>{preview?.url && <a className="new-button" href={preview.url} target="_blank" rel="noreferrer">{copy.openNewTab}</a>}<button className="text-button danger-button" onClick={async () => { await fetch(`/api/projects/${project.id}/preview`, { method: 'DELETE' }); onClose(); }}><Square size={13}/>{copy.stop}</button></div></section></div>;
}
function ProjectConnection({ project, copy, refresh }) {
  const projects = [project];
  const [paths, setPaths] = useState({});
  const [githubReviews, setGithubReviews] = useState({});
  const [pickerProject, setPickerProject] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const savePath = async project => {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repoPath: paths[project.id] ?? project.repoPath ?? '', githubRepo: paths[`${project.id}-github`] ?? project.githubRepo ?? '' }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || localeText('Could not save connection.', 'No se pudo guardar la conexión.'));
      setNotice(localeText('Repository connection saved.', 'Conexión del repositorio guardada.'));
      await refresh?.();
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };
  const reviewGithub = async project => {
    if (busy) return;
    setBusy(true); setNotice(localeText('Checking GitHub…', 'Revisando GitHub…'));
    try {
      const response = await fetch(`/api/github/${encodeURIComponent(project.id)}`); const body = await response.json();
      if (!response.ok) throw new Error(body.error || localeText('Could not check GitHub.', 'No se pudo revisar GitHub.'));
      setGithubReviews(current => ({ ...current, [project.id]: body })); setNotice(localeText('GitHub status updated.', 'Estado de GitHub actualizado.'));
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };
  return <div className="project-connection-editor">
    <div className="connect-heading"><FolderGit2 size={17}/><div><p className="eyebrow">{copy.connectionsTitle}</p><h2>{copy.connectionsSubtitle}</h2></div></div><div className="connection-grid">{projects.map(project => <div className="connection-card" key={project.id}><div><strong>{project.name}</strong><span className={project.mode === 'connected' ? 'connection-state connected' : 'connection-state'}>{project.mode === 'connected' ? copy.connected : copy.connectionPending}</span></div><div className="path-field"><input aria-label={copy.localRepoPath} disabled={busy} value={paths[project.id] ?? project.repoPath ?? ""} onChange={e => setPaths({...paths, [project.id]: e.target.value})} placeholder={copy.localRepoPath}/><button className="browse-button" disabled={busy} onClick={() => setPickerProject(project)} aria-label={copy.browseFolders.replace('{project}', project.name)}><FolderOpen size={15}/></button></div><input aria-label={copy.githubRepository} disabled={busy} value={paths[`${project.id}-github`] ?? project.githubRepo ?? ''} onChange={e => setPaths({...paths, [`${project.id}-github`]: e.target.value})} placeholder={copy.githubRepository}/><div className="connection-actions"><button className="text-button" disabled={busy} onClick={() => savePath(project)}>{copy.save} <ChevronRight size={15}/></button><button disabled={busy || !project.githubRepo} className="text-button" onClick={() => reviewGithub(project)}>{copy.checkGithub} <RefreshCw size={13}/></button></div>{githubReviews[project.id] && <div className="github-review"><a href={githubReviews[project.id].url} target="_blank" rel="noreferrer">{githubReviews[project.id].repo}</a><span>{copy.openPrs.replace('{count}', githubReviews[project.id].openPullRequests.length)}</span>{githubReviews[project.id].openPullRequests.slice(0,2).map(pr => <a key={pr.number} href={pr.url} target="_blank" rel="noreferrer">#{pr.number} {pr.title}</a>)}</div>}</div>)}</div>
    {pickerProject && <FolderPicker copy={copy} onClose={() => setPickerProject(null)} onSelect={path => { setPaths({ ...paths, [pickerProject.id]: path }); setPickerProject(null); }}/>}
    {notice && <p className="run-notice" role="status">{notice}</p>}
  </div>;
}
