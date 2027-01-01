import { Activity, AlertCircle, ArrowUpRight, Bell, Bot, Brain, Camera, Check, CheckCircle2, ChevronRight, CirclePlus, Clock, Command, Cpu, Eye, FileCode, FlaskConical, Inbox, Layers, LayoutDashboard, Lightbulb, ListTodo, Mic, MicOff, Monitor, MoreHorizontal, Play, Plus, RefreshCw, Rocket, Search, Send, Settings, ShieldCheck, ShoppingCart, Smartphone, Sparkles, Target, TimerReset, X } from 'lucide-react';
import { ClientPortal } from './client-portal.jsx';
import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { CreditsUsageModal, GenesisOnboardingModal } from './model-hub.jsx';
import { DeploymentModal, LocaleContext, ProjectGitHistory, TaskAddRow, TaskRow, beginnerNote, formatLastUpdated, localeText, projectDisplayState, projectTaskDone, projectTaskTitle, providerName, statusCopy, useDialogFocus, useLocaleText, useVoiceInput } from './ui-shared.jsx';
import { IdeaFoundry } from './idea-foundry.jsx';
import { LaunchAdvisorModal, LogoGeneratorModal, ProjectModal, ProjectPreviewModal, SecurityCenterModal } from './project-modals.jsx';
import { LocalProfile, SettingsPanel } from './settings-panel.jsx';
import { RunMonitor } from './run-monitor.jsx';
import { createRoot } from 'react-dom/client';
import { dictionaries, uiCopy } from './copy.jsx';
import { filterWork, isWorking, needsDecision, nextMove, packageDoorSentence, recentProjects, runTime, sortWork, workState, workTitle } from './work-state.mjs';
import { modelAdvice } from '../model-policy.mjs';
import './styles.css';

function taskRunPrompt(taskTitle) {
  return `Work on this specific project task: ${taskTitle}. First inspect the relevant code and project context. Implement only what is needed, verify the result with relevant tests, and report the changed files and any remaining risks.`;
}
// Starts an agent run for one project task. Shared by task lists and the
// "continue with the next task" offer shown after a merge.
async function startTaskRun(projectId, taskTitle, taskIndex) {
  const response = await fetch('/api/runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId, provider: 'auto', prompt: taskRunPrompt(taskTitle), taskIndex, taskTitle })
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}

function isEditableTarget(target) {
  const element = target instanceof HTMLElement ? target : target?.parentElement;
  return Boolean(element?.isContentEditable || element?.closest('input, textarea, select, [contenteditable="true"]'));
}


class ScreenBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <section className="panel screen-error" role="alert"><h2>{localeText('This screen could not load', 'No se pudo cargar esta pantalla')}</h2><p>{localeText('Retry this screen or use the navigation to continue.', 'Reintenta o usa la navegación para continuar.')}</p><button className="new-button" onClick={() => this.setState({ failed: false })}>{localeText('Try again', 'Reintentar')}</button></section>;
    return this.props.children;
  }
}

function App() {
  const [projects, setProjects] = useState([]);
  const [active, setActive] = useState('overview');
  const [selected, setSelected] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [providers, setProviders] = useState([]);
  const [connectedProjects, setConnectedProjects] = useState([]);
  const [runs, setRuns] = useState([]);
  const [profile, setProfile] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('orbit-theme') || 'light');
  const [language, setLanguage] = useState(() => localStorage.getItem('orbit-language') || 'en');
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewProject, setPreviewProject] = useState(null);
  const [logoProject, setLogoProject] = useState(null);
  const [inbox, setInbox] = useState({ count: 0, readyCount: 0, needsAttentionCount: 0, items: [] });
  const [showInbox, setShowInbox] = useState(false);
  const [brainProject, setBrainProject] = useState(null);
  const [advisorProject, setAdvisorProject] = useState(null);
  const [securityProject, setSecurityProject] = useState(null);
  const [inspectRunId, setInspectRunId] = useState(null);
  const [runMonitorId, setRunMonitorId] = useState(null);
  const [runMonitor, setRunMonitor] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [showGenesis, setShowGenesis] = useState(false);
  const [showCredits, setShowCredits] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAllAgents, setShowAllAgents] = useState(false);
  const [controlError, setControlError] = useState('');
  const [monitorError, setMonitorError] = useState('');
  const currentMonitorId = useRef(null);
  const refreshRequest = useRef(0);
  const taskSaves = useRef(new Set());
  const newProjectRef = useDialogFocus(() => setShowNew(false), showNew);
  const closeGenesis = () => { setShowGenesis(false); localStorage.setItem('orbit-concierge-dismissed', 'true'); };
  const copy = dictionaries[language] || uiCopy;
  const today = new Date().toLocaleDateString(language === 'es' ? 'es-ES' : 'en-US', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();

  const loadControlPlane = async () => {
    const request = ++refreshRequest.current;
    try {
      const [health, projectResponse, runsResponse, profileResponse, inboxResponse] = await Promise.all([fetch('/api/health'), fetch('/api/projects'), fetch('/api/runs?view=activity'), fetch('/api/profile'), fetch('/api/inbox')]);
      if (![health, projectResponse, runsResponse, profileResponse, inboxResponse].every(response => response.ok)) throw new Error('Control plane unavailable');
      const [healthData, allProjects, runData, profileData, inboxData] = await Promise.all([health.json(), projectResponse.json(), runsResponse.json(), profileResponse.json(), inboxResponse.json()]);
      if (request !== refreshRequest.current) return;
      setProviders(healthData.providers || []);
      setProjects(allProjects);
      setConnectedProjects(allProjects);
      setRuns(runData);
      setProfile(profileData);
      setInbox(inboxData);
      setControlError('');
      setLoaded(true);
    } catch { if (request === refreshRequest.current) setControlError(localeText('Connection lost. Displaying the last available update.', 'Sin conexión. Se muestra la última actualización disponible.')); }
  };
  useEffect(() => {
    loadControlPlane();
    // Skip polling while the tab is hidden; refresh immediately when it returns.
    const interval = setInterval(() => { if (!document.hidden) loadControlPlane(); }, 5000);
    const onVisible = () => { if (!document.hidden) loadControlPlane(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(interval); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  useEffect(() => { localStorage.setItem('orbit-language', language); document.documentElement.lang = language; }, [language]);
  useEffect(() => { localStorage.setItem('orbit-theme', theme); document.documentElement.dataset.theme = theme; }, [theme]);
  const openRunMonitor = runOrId => {
    const id = typeof runOrId === 'string' ? runOrId : runOrId?.id;
    if (!id) return;
    currentMonitorId.current = id;
    setMonitorError('');
    setRunMonitor(previous => previous?.id === id ? previous : null);
    setRunMonitorId(id);
  };
  const closeRunMonitor = () => { currentMonitorId.current = null; setRunMonitorId(null); setRunMonitor(null); setMonitorError(''); };
  useEffect(() => {
    if (!runMonitorId) return undefined;
    const controller = new AbortController();
    let busy = false;
    const poll = async () => {
      if (busy) return;
      busy = true;
      try {
        const response = await fetch(`/api/runs/${runMonitorId}`, { signal: controller.signal });
        if (!response.ok) throw new Error(localeText('Could not load this run.', 'No se pudo cargar esta ejecución.'));
        const next = await response.json();
        if (!controller.signal.aborted && currentMonitorId.current === runMonitorId) { setRunMonitor(next); setMonitorError(''); }
      } catch (error) { if (!controller.signal.aborted && currentMonitorId.current === runMonitorId) setMonitorError(error.message); }
      finally { busy = false; }
    };
    poll();
    const timer = setInterval(poll, 2000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [runMonitorId]);
  useEffect(() => {
    const onKey = event => {
      if (event.defaultPrevented || event.isComposing || event.altKey) return;
      const command = event.metaKey || event.ctrlKey;
      if (command && event.key.toLowerCase() === 'k') { event.preventDefault(); setShowSearch(true); return; }
      // Other navigation shortcuts do not change the page underneath an open dialog.
      if (document.querySelector('.modal-backdrop')) return;
      if (command && event.key === ',') { event.preventDefault(); setActive('settings'); return; }
      if (command && event.key.toLowerCase() === 'n') { event.preventDefault(); setShowNew(true); return; }
      if (isEditableTarget(event.target)) return;
      if (event.key === '?') { event.preventDefault(); setShowShortcuts(true); }
      if (command && /^[1-6]$/.test(event.key)) { event.preventDefault(); setActive(['overview','projects','agents','foundry','skills','settings'][Number(event.key)-1]); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);

  const metrics = useMemo(() => {
    const total = projects.length || 0;
    const active = projects.filter(p => p.status !== 'Closing' && p.status !== 'Cierre').length;
    const closing = projects.filter(p => p.status === 'Closing' || p.status === 'Cierre').length;
    const taskCount = projects.reduce((n, p) => n + (p.tasks || []).length, 0);
    const completion = taskCount ? Math.round(projects.reduce((n, p) => n + (p.tasks || []).filter(t => t[2]).length, 0) / taskCount * 100) : 0;
    const pendingTasks = projects.reduce((n, p) => n + (p.tasks || []).filter(t => !t[2]).length, 0);
    const completedTasks = projects.reduce((n, p) => n + (p.tasks || []).filter(t => t[2]).length, 0);
    return {
      active,
      closingCount: closing,
      completion,
      taskCount,
      tasks: pendingTasks,
      completedTasks,
      total
    };
  }, [projects]);

  const interpolate = (template, values) => Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), template);

  const orderedWork = sortWork(runs);
  const decisions = orderedWork.filter(needsDecision);
  const recentPortfolio = recentProjects(projects, runs);
  const compassPriority = useMemo(() => {
    const target = recentProjects(projects, runs).find(p => (p.tasks || []).some(t => !t[2])) || projects[0] || null;
    if (!target) {
      return {
        project: null,
        title: copy.readyForProjects,
        body: copy.readyForProjectsDetail,
        action: copy.newProject
      };
    }
    if (!(target.tasks || []).length) {
      return {
        project: target,
        title: interpolate(copy.firstTaskTitle, { project: target.name }),
        body: target.repoPath ? copy.firstTaskDetail : copy.connectRepoDetail,
        action: copy.openProject
      };
    }
    const pending = (target.tasks || []).filter(t => !t[2]).length;
    if (pending > 0) {
      return {
        project: target,
        title: `${target.name}: ${target.next || copy.activeMilestone}`,
        body: interpolate(copy.pendingTasksForProject, { count: pending, tasks: pending === 1 ? copy.task : copy.taskPlural, project: target.name, next: target.next || copy.nextKeyMilestone }),
        action: copy.viewNextStep
      };
    }
    return {
      project: target,
      title: `${target.name}: ${copy.milestoneOnTrack}`,
      body: interpolate(copy.projectCompleteDetail, { project: target.name, progress: target.progress ?? 0, next: target.next || copy.finalVerification }),
      action: copy.openProject
    };
  }, [projects, runs, copy]);



  const toggleTask = async (projectId, taskIndex) => {
    const project = projects.find(item => item.id === projectId);
    if (!project) return;
    if (taskSaves.current.has(projectId)) throw new Error(localeText('Another task is being saved. Try again when it finishes.', 'Se está guardando otra tarea. Reintenta cuando termine.'));
    const tasks = (project.tasks || []).map((task, index) => {
      if (index !== taskIndex) return task;
      if (Array.isArray(task)) return [task[0], task[1], !task[2], ...task.slice(3)];
      return { ...task, completed: !task.completed };
    });
    const completed = tasks.filter(projectTaskDone).length;
    const progress = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;

    taskSaves.current.add(projectId);
    try {
      const response = await fetch(`/api/projects/${projectId}/tasks`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tasks, progress })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || localeText('Could not save this task. Please retry.', 'No se pudo guardar esta tarea. Reintenta.'));
      refreshRequest.current++;
      setProjects(current => current.map(item => item.id === projectId ? { ...item, tasks, progress } : item));
    } catch (error) {
      throw new Error(localeText('Task was not saved. ', 'No se guardó la tarea. ') + (error.message || localeText('Please retry.', 'Reintenta.')));
    } finally {
      taskSaves.current.delete(projectId);
    }
  };

  const [agentPrefill, setAgentPrefill] = useState(null);

  const handleRunTask = (projectOrTitle, taskOrPrompt, taskIndexOrProject, maybePrompt) => {
    let project, taskTitle, prompt, taskIndex;
    if (typeof projectOrTitle === 'object' && projectOrTitle?.id) {
      project = projectOrTitle;
      taskTitle = Array.isArray(taskOrPrompt) ? taskOrPrompt[0] : (typeof taskOrPrompt === 'string' ? taskOrPrompt : taskOrPrompt?.title);
      taskIndex = typeof taskIndexOrProject === 'number' ? taskIndexOrProject : undefined;
      prompt = maybePrompt || `Work on this specific project task: ${taskTitle}. First inspect the relevant code and project context. Implement only what is needed, verify the result with relevant tests, and report the changed files and any remaining risks.`;
    } else {
      taskTitle = projectOrTitle;
      prompt = taskOrPrompt;
      project = taskIndexOrProject;
    }
    if (!project) return;
    setSelected(null);
    setAdvisorProject(null);
    setAgentPrefill({
      projectId: project.id,
      prompt: prompt || `Work on this specific project task: ${taskTitle}`,
      taskTitle,
      taskIndex,
      provider: 'auto',
      model: 'auto'
    });
    setActive('agents');
  };

  const createProject = async (event) => {
    event.preventDefault();
    const name = projectName.trim();
    if (!name) return;
    try {
      const response = await fetch('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      if (!response.ok) { const body = await response.json(); alert(body.error || copy.projectCreatedError); return; }
      setProjectName(''); setShowNew(false); loadControlPlane();
    } catch { alert(copy.projectCreatedError); }
  };

  const upcoming = recentPortfolio.flatMap(project => (project.tasks || []).map((task, index) => ({ project, task, index })))
    .filter(({task}) => !task[2]).slice(0, 5);
  const pageLinks = [ ['overview', copy.overview], ['projects', copy.projects], ['agents', copy.agents], ['foundry', copy.foundry], ['skills', copy.skillHub], ['settings', copy.settings] ];
  const attentionRuns = runs.filter(run => ['awaiting_input', 'awaiting_review', 'failed', 'needs_model', 'repairing'].includes(run.status));

  return <LocaleContext.Provider value={language}><div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark" style={{ overflow: 'hidden', padding: 0 }}><img src="/orbit-logo.png" alt="Orbit logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /></div><span>orbit</span></div>
      <button className="workspace-switcher" onClick={() => setActive('settings')}><div className="workspace-orb">{profile?.initials || 'O'}</div><div><small>{copy.workspace}</small><strong>{profile?.workspace || copy.localWorkspace}</strong></div><ChevronRight size={15}/></button>
      <nav>
        <button className={active === 'overview' ? 'nav-item active' : 'nav-item'} onClick={() => setActive('overview')}><LayoutDashboard size={18}/>{copy.overview}</button>
        <button className={active === 'projects' ? 'nav-item active' : 'nav-item'} onClick={() => setActive('projects')}><Target size={18}/>{copy.projects} <span>{projects.length}</span></button>
        <button className={active === 'agents' ? 'nav-item active' : 'nav-item'} onClick={() => setActive('agents')}><Bot size={18}/>{copy.agents}</button>
        <button className={active === 'foundry' ? 'nav-item active' : 'nav-item'} onClick={() => setActive('foundry')}><Lightbulb size={18}/>{copy.foundry}</button>
        <button className={active === 'skills' ? 'nav-item active' : 'nav-item'} onClick={() => setActive('skills')}><Sparkles size={18}/>{copy.skillHub}</button>
      </nav>
      <div className="sidebar-bottom"><button className={active === 'settings' ? 'nav-item active' : 'nav-item'} onClick={() => setActive('settings')}><Settings size={18}/>{copy.settings}</button><button className="profile" onClick={() => setActive('settings')}><div className="avatar">{profile?.initials || 'O'}</div><div><strong>{profile?.name || copy.createProfile}</strong><small>{profile?.role || copy.localWorkspace}</small></div><MoreHorizontal size={18}/></button></div>
    </aside>

    <main>
      <header><div><p className="eyebrow">{today}</p><h1>{active === 'overview' ? `${copy.greeting}, ${profile?.name?.trim().split(/\s+/)[0]?.replace(/[’']s$/i, '') || copy.profileFallback}.` : pageLinks.find(([id]) => id === active)?.[1]}</h1></div>
        <div className="header-actions">
          <button className="language-switcher" type="button" aria-label={copy.changeLanguage} onClick={() => setLanguage(current => { const next = current === 'en' ? 'es' : 'en'; document.documentElement.lang = next; return next; })}>{language === 'en' ? 'ES' : 'EN'}</button>
          <button className="theme-switcher" aria-label={copy.toggleDarkMode} onClick={() => setTheme(current => current === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? copy.themeLight : copy.themeDark}</button>
          <button className={`inbox-trigger ${(inbox.readyCount || 0) + (inbox.needsAttentionCount || 0) > 0 ? 'has-items' : ''}`} type="button" onClick={() => setShowInbox(true)}><Inbox size={16}/><span>{copy.inbox}</span>{inbox.count > 0 && <b>{inbox.count}</b>}</button>
          <button className="icon-button" onClick={() => setShowSearch(true)} aria-label={copy.searchProjectsAria} title="Search · ⌘/Ctrl K"><Search size={19}/></button>
          <button className="icon-button" onClick={() => setShowShortcuts(true)} aria-label={localeText('Keyboard shortcuts', 'Atajos de teclado')} title={localeText('Keyboard shortcuts · ?', 'Atajos de teclado · ?')}><Command size={18}/></button>
          <button className="icon-button notification" onClick={() => setShowNotifications(true)} aria-label={localeText('Notifications', 'Notificaciones')} title={localeText('Notifications', 'Notificaciones')}><Bell size={19}/>{attentionRuns.length > 0 && <i/>}</button>
          <button className="new-button" onClick={() => setShowNew(true)} aria-label={copy.newProject}><CirclePlus size={18}/>{copy.newProject}</button>
        </div>
      </header>
      <nav className="compact-navigation" aria-label={localeText('Page navigation', 'Navegación')}>
        {pageLinks.map(([id, label]) => <button key={id} className={active === id ? 'active' : ''} aria-current={active === id ? 'page' : undefined} onClick={() => setActive(id)}>{label}</button>)}
      </nav>
      {controlError && <div className="run-notice" role="status">{controlError} <button className="text-button" onClick={loadControlPlane}>{localeText('Retry', 'Reintentar')}</button></div>}
      <ScreenBoundary key={active}>

      {active === 'overview' && <>
        {decisions.length ? <section className="priority-bar attention-priority"><div className="priority-bar-label"><AlertCircle size={16}/>{localeText('NEEDS YOU', 'NECESITA TU ATENCIÓN')}</div><div className="priority-bar-body"><strong>{decisions[0].projectName}: {workTitle(decisions[0])}</strong><span>{workLabel(decisions[0])}</span></div><button className="text-button" onClick={() => openRunMonitor(decisions[0])}>{workAction(decisions[0])} <ArrowUpRight size={16}/></button></section> : <section className="priority-bar"><div className="priority-bar-label"><Target size={14}/>{localeText('NEXT TASK', 'SIGUIENTE TAREA')}</div><div className="priority-bar-body"><strong>{compassPriority.title}</strong><span>{localeText('Suggested from recently active projects—not a deadline ranking.', 'Sugerido según actividad reciente; no según fechas límite.')}</span></div><button className="text-button" aria-label={compassPriority.project ? compassPriority.action : localeText("Create your first project", "Crea tu primer proyecto")} onClick={() => compassPriority.project ? setSelected(compassPriority.project) : setShowNew(true)}>{compassPriority.action} <ArrowUpRight size={16}/></button></section>}
        <WorkSummary runs={runs} onOpen={openRunMonitor}/>
        {decisions.length > 0 && <section className="panel overview-decisions"><div className="panel-title"><h2>{localeText('Waiting for your decision', 'Esperando tu decisión')}</h2><button className="text-button" onClick={() => setActive('agents')}>{localeText('View all activity', 'Ver toda la actividad')} ({decisions.length})</button></div>{decisions.slice(0, 3).map(run => <WorkRow key={run.id} run={run} onOpen={openRunMonitor}/>)}</section>}
        <section className="metric-grid"><Metric icon={<Target/>} label={copy.activeProjects} value={metrics.active} detail={localeText('Projects in your workspace', 'Proyectos en tu espacio')}/><Metric icon={<TimerReset/>} label={localeText('Task completion', 'Tareas completadas')} value={metrics.taskCount ? metrics.completion + '%' : '—'} detail={localeText(metrics.completedTasks + ' of ' + metrics.taskCount + ' tasks · not launch readiness', metrics.completedTasks + ' de ' + metrics.taskCount + ' tareas · no indica preparación para lanzamiento')}/><Metric icon={<ListTodo/>} label={localeText('Unfinished tasks', 'Tareas pendientes')} value={metrics.tasks} detail={localeText('Across all projects · all dates', 'En todos los proyectos · todas las fechas')}/></section>
        <section className="section-heading"><div><p className="eyebrow">{copy.portfolio}</p><h2>{localeText('Recently active projects', 'Proyectos con actividad reciente')}</h2></div><button className="text-button" onClick={() => setActive('projects')}>{copy.viewAll} <ChevronRight size={16}/></button></section>
        <section className="project-grid">{recentPortfolio.slice(0,3).map(project => <ProjectCard key={project.id} project={project} copy={copy} onSelect={setSelected}/>)}</section>
        <section className="overview-next"><div className="panel"><div className="panel-title"><div><p className="eyebrow">{copy.nextSteps}</p><h2>{copy.momentum}</h2></div><button className="icon-button" onClick={() => setActive('projects')} aria-label={localeText('Open project task workspaces', 'Abrir espacios de tareas de proyectos')}><MoreHorizontal size={18}/></button></div>{upcoming.length ? upcoming.map(({project, task, index}) => <TaskRow key={`${project.id}-${index}`} task={task} project={project} index={index} runs={runs} onRunTask={handleRunTask} onInspectRun={openRunMonitor} onToggle={() => toggleTask(project.id,index)}/>) : <div className="inbox-empty" style={{ minHeight: 180, margin: '6px 0', padding: 20 }}><div style={{ width: 38, height: 38, fontSize: 18 }}>✓</div><h3 style={{ margin: '8px 0 2px', fontSize: 13 }}>{copy.allTasksCompleted}</h3><p style={{ fontSize: 11 }}>{copy.allTasksCompletedDetail}</p></div>}</div></section>
      </>}
      {active === 'projects' && <ProjectsPage projects={projects} runs={runs} copy={copy} onOpenProject={setSelected}/>}
      {active === 'agents' && <AgentConsole projects={connectedProjects} providers={providers} runs={runs} copy={copy} refresh={loadControlPlane} initialRunId={inspectRunId} onInitialRunHandled={() => setInspectRunId(null)} initialConfig={agentPrefill} onPrefillHandled={() => setAgentPrefill(null)} onOpenPackages={() => setShowInbox(true)}/>}
      {active === 'foundry' && <IdeaFoundry copy={copy} providers={providers} onCreated={loadControlPlane} onNavigate={setActive}/>}
      {active === 'skills' && <SkillHub copy={copy}/>}
      {active === 'settings' && <><LocalProfile profile={profile} onChange={setProfile} copy={copy}/><div className="panel backup-panel" style={{ marginTop: 16 }}><p className="eyebrow">{copy.backupTitle}</p><h2>{copy.backupTitle}</h2><p className="settings-copy">{copy.backupSubtitle}</p><a href="/api/backup" className="new-button" style={{ display: 'inline-flex', textDecoration: 'none', width: 'fit-content', marginTop: 10 }}>{copy.backupBtn}</a></div><div className="panel backup-panel" style={{ marginTop: 16 }}><p className="eyebrow">{copy.tokensAndBalances}</p><h2>{copy.tokensAndBalances}</h2><p className="settings-copy">{language === 'es' ? 'Uso y saldos estimados por proveedor.' : 'Usage and estimated balances per provider.'}</p><button type="button" className="new-button" style={{ width: 'fit-content', marginTop: 10 }} onClick={() => setShowCredits(true)}>{copy.tokensAndBalances}</button></div><SettingsPanel projects={connectedProjects} providers={providers} refresh={loadControlPlane} onOpenGenesis={() => { localStorage.removeItem('orbit-concierge-dismissed'); setShowGenesis(true); }} language={language}/></>}
      </ScreenBoundary>
    </main>
    {selected && <ProjectModal project={projects.find(p => p.id === selected.id) || selected} runs={runs} providers={providers} copy={copy} onPreview={setPreviewProject} onLogo={setLogoProject} onBrain={setBrainProject} onAdvisor={setAdvisorProject} onSecurity={setSecurityProject} onClose={() => setSelected(null)} onToggle={toggleTask} onRunTask={handleRunTask} onInspectRun={openRunMonitor} onRefresh={loadControlPlane}/>}
    {previewProject && <ProjectPreviewModal project={previewProject} copy={copy} onClose={() => setPreviewProject(null)}/>}
    {logoProject && <LogoGeneratorModal project={logoProject} copy={copy} onClose={() => setLogoProject(null)}/>}
    {advisorProject && <LaunchAdvisorModal project={advisorProject} copy={copy} onClose={() => setAdvisorProject(null)} onRunTask={handleRunTask} onRefresh={loadControlPlane}/>}
    {securityProject && <SecurityCenterModal project={securityProject} copy={copy} onClose={() => setSecurityProject(null)} onAdvisor={project => { setSecurityProject(null); setAdvisorProject(project); }} onRunTask={handleRunTask} onRefresh={loadControlPlane}/>}
    {showNew && <div className="modal-backdrop"><form ref={newProjectRef} className="modal new-modal" aria-label={copy.newProjectTitle} onSubmit={createProject}><button type="button" className="close" onClick={() => setShowNew(false)}><X size={18}/></button><p className="eyebrow">{copy.newProjectTitle}</p><h2>{copy.newProjectSubtitle}</h2><label>{copy.projectNameLabel}<input autoFocus data-autofocus value={projectName} onChange={e => setProjectName(e.target.value)} placeholder={copy.projectNamePlaceholder}/></label><div className="blueprint-chips"><small>{copy.quickStarter}</small><div><button type="button" onClick={() => setProjectName('PulsePay E-Commerce')}><ShoppingCart size={14}/> {copy.ecommerce}</button><button type="button" onClick={() => setProjectName('OmniVoice Audio')}><Mic size={14}/> {copy.podcastAudio}</button><button type="button" onClick={() => setProjectName('Aegis AI Assistant')}><Bot size={14}/> {copy.aiAgent}</button><button type="button" onClick={() => setProjectName('MetricFlow SaaS')}><LayoutDashboard size={14}/> {copy.saasDashboard}</button></div></div><button className="new-button" type="submit" style={{ marginTop: 14 }}>{copy.createProjectBtn} <ArrowUpRight size={17}/></button></form></div>}
    {showInbox && <ExecutiveInbox
      inbox={inbox}
      projects={projects}
      copy={copy}
      onClose={() => setShowInbox(false)}
      onRefresh={loadControlPlane}
      onRunTask={handleRunTask}
      onInspect={item => { setShowInbox(false); setSelected(null); setActive('agents'); setInspectRunId(item.id); }}
    />}
    {brainProject && <ProjectBrainModal key={brainProject.id} project={brainProject} copy={copy} onClose={() => setBrainProject(null)}/>}
    {showGenesis && <GenesisOnboardingModal language={language} onClose={() => { closeGenesis(); loadControlPlane(); }} refresh={loadControlPlane}/>}
    {showCredits && <CreditsUsageModal language={language} onClose={() => setShowCredits(false)} onOpenSettings={() => { setShowCredits(false); setActive('settings'); }} />}
    <GlobalAgentDock runs={runs} onOpen={openRunMonitor} onShowAll={() => setShowAllAgents(true)}/>
    {runMonitor && (
      <RunMonitor key={runMonitor.id} run={runMonitor} providers={providers} copy={copy} onOpenRun={openRunMonitor} onOpenPackages={() => setShowInbox(true)} onClose={closeRunMonitor}/>
    )}
    {runMonitorId && !runMonitor && <RunLoadingModal error={monitorError} onClose={closeRunMonitor}/>}
    {showNotifications && <RunListModal title={localeText('Notifications', 'Notificaciones')} runs={attentionRuns} onClose={() => setShowNotifications(false)} onOpen={run => { setShowNotifications(false); openRunMonitor(run); }}/>}
    {showAllAgents && <RunListModal title={localeText('Active agents', 'Agentes activos')} runs={runs.filter(run => ['queued', 'running', 'awaiting_input', 'repairing'].includes(run.status))} onClose={() => setShowAllAgents(false)} onOpen={run => { setShowAllAgents(false); openRunMonitor(run); }}/>}
    {showShortcuts && <ShortcutHelp onClose={() => setShowShortcuts(false)} pages={pageLinks}/>}
    {showSearch && <GlobalSearch projects={projects} runs={runs} copy={copy} query={searchQuery} setQuery={setSearchQuery} onClose={() => setShowSearch(false)} onProject={project => { setSelected(project); setShowSearch(false); }} onRun={run => { setShowSearch(false); openRunMonitor(run); }} actions={[...pageLinks.map(([id, label]) => ({ id, label, execute: () => setActive(id) })), { id: 'new', label: copy.newProject, execute: () => setShowNew(true) }, { id: 'inbox', label: copy.inbox, execute: () => setShowInbox(true) }]}/>}
    {loaded && !profile && <Onboarding providers={providers} copy={copy} onComplete={profile => { setProfile(profile); setActive('agents'); }}/>}
  </div></LocaleContext.Provider>;
}

function workLabel(run) {
  const labels = {
    reply: ['Waiting for you', 'Espera tu respuesta'], failed: ['Failed', 'Falló'],
    attention: ['Needs attention', 'Necesita atención'], review: ['Review required', 'Revisión pendiente'],
    ready: ['Ready for review', 'Listo para revisar'], running: ['Running', 'Trabajando'],
    repairing: ['Repairing', 'Reparando'], queued: ['Queued', 'En cola'], completed: ['Completed', 'Terminado']
  };
  if (run.status === 'merged') return localeText('Merged', 'Integrado');
  if (run.status === 'cancelled') return localeText('Cancelled', 'Cancelado');
  if (run.status === 'discarded') return localeText('Discarded', 'Descartado');
  return localeText(...labels[workState(run)]);
}





function workAction(run) {
  const state = workState(run);
  if (state === 'reply') return localeText('Reply', 'Responder');
  if (state === 'failed') return localeText('Review error', 'Revisar error');
  if (['ready', 'review', 'attention'].includes(state)) return localeText('Review', 'Revisar');
  return localeText('Open', 'Abrir');
}

function WorkRow({ run, onOpen }) {
  return <button type="button" className={`work-row state-${workState(run)}`} onClick={() => onOpen(run)}>
    <span className="work-row-body"><span className="work-row-meta">{run.projectName} · {providerName(run.provider)} · {run.model || localeText('Model not recorded', 'Modelo no registrado')}</span>
      <strong>{workTitle(run)}</strong><span className="work-row-meta beginner-now">{beginnerNote(run)}</span><span className="work-row-meta"><span className="work-state">{workLabel(run)}</span> · {runTime(run) ? formatLastUpdated(new Date(runTime(run)).toISOString()) : localeText('Update time unknown', 'Sin fecha de actualización')}</span></span>
    <span className="work-row-action">{workAction(run)} <ChevronRight size={14}/></span>
  </button>;
}

function WorkSummary({ runs, onOpen }) {
  const groups = [
    [localeText('Needs your reply', 'Espera tu respuesta'), runs.filter(run => workState(run) === 'reply')],
    [localeText('Needs review', 'Necesita revisión'), runs.filter(run => needsDecision(run) && workState(run) !== 'reply')],
    [localeText('Running', 'Trabajando'), runs.filter(isWorking)],
    [localeText('Queued', 'En cola'), runs.filter(run => workState(run) === 'queued')]
  ];
  return <div className="work-summary" aria-label={localeText('Work status', 'Estado del trabajo')}>{groups.map(([label, items]) => <button key={label} type="button" disabled={!items.length} onClick={() => onOpen(sortWork(items)[0])}><strong>{items.length}</strong><span>{label}</span></button>)}</div>;
}

function WorkActivity({ runs, projects, onOpen, onClear, clearing }) {
  const [filter, setFilter] = useState('all');
  const [projectId, setProjectId] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(12);
  const filtered = filterWork(runs, { filter, projectId, query });
  useEffect(() => { setLimit(12); }, [filter, projectId, query]);
  const filters = [['all', localeText('All', 'Todo')], ['needs', localeText('Needs you', 'Necesita tu atención')], ['running', localeText('Running', 'Trabajando')], ['queued', localeText('Queued', 'En cola')], ['ready', localeText('Ready for review', 'Listo para revisar')], ['completed', localeText('Completed', 'Terminado')]];
  const projectOptions = [...new Map([...projects, ...runs.map(run => ({ id: run.projectId, name: run.projectName }))].map(project => [project.id, project])).values()];
  return <section className="panel work-activity" aria-label={localeText('Agent activity', 'Actividad de agentes')}>
    <div className="panel-title"><div><p className="eyebrow">{localeText('WORK & DECISIONS', 'TRABAJO Y DECISIONES')}</p><h2>{localeText('Agent activity', 'Actividad de agentes')}</h2></div>{onClear && runs.some(run => ['completed', 'failed', 'cancelled', 'discarded', 'merged'].includes(run.status)) && <button className="text-button agent-history-clear" onClick={onClear} disabled={clearing}>{clearing ? localeText('Clearing…', 'Limpiando…') : localeText('Clear history', 'Limpiar historial')}</button>}</div>
    <div className="activity-filters" aria-label={localeText('Filter activity', 'Filtrar actividad')}>{filters.map(([id, label]) => <button type="button" key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label} <small>{filterWork(runs, { filter: id }).length}</small></button>)}</div>
    <div className="activity-search"><label>{localeText('Search activity', 'Buscar actividad')}<input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={localeText('Task, model, or project…', 'Tarea, modelo o proyecto…')}/></label><label>{localeText('Filter by project', 'Filtrar por proyecto')}<select value={projectId} onChange={event => setProjectId(event.target.value)}><option value="">{localeText('All projects', 'Todos los proyectos')}</option>{projectOptions.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label></div>
    <p className="activity-count" role="status">{filtered.length} {localeText('matching runs · decisions first, then latest updates', 'ejecuciones · decisiones primero, luego actualizaciones recientes')}</p>
    {(() => { const next = sortWork(runs).find(run => nextMove(run)); const move = next && nextMove(next); return move ? <button className="new-button beginner-next" type="button" onClick={() => onOpen(next)}>{localeText(move.en, move.es)}</button> : null; })()}
    {filtered.slice(0, limit).map(run => <WorkRow key={run.id} run={run} onOpen={onOpen}/>)}
    {!filtered.length && <p className="empty-copy">{runs.length ? localeText('No runs match these filters.', 'Ninguna ejecución coincide con estos filtros.') : localeText('No work yet. Start your first task here.', 'Aún no hay trabajo. Inicia tu primera tarea aquí.')}</p>}
    {filtered.length > limit && <button type="button" className="text-button activity-more" onClick={() => setLimit(current => current + 12)}>{localeText('Show more', 'Mostrar más')} ({filtered.length - limit})</button>}
  </section>;
}

function GlobalAgentDock({ runs, onOpen, onShowAll }) {
  const liveRuns = sortWork((runs || []).filter(run => ['queued', 'running', 'awaiting_input', 'repairing'].includes(run.status)));
  const replyCount = liveRuns.filter(run => workState(run) === 'reply').length;
  const runningCount = liveRuns.filter(isWorking).length;
  const queuedCount = liveRuns.filter(run => workState(run) === 'queued').length;
  if (!liveRuns.length) return null;
  const isEs = typeof document !== 'undefined' && document.documentElement.lang === 'es';
  return <aside className="global-agent-dock" aria-label={isEs ? 'Agentes activos' : 'Active agents'}>
    <div className="global-agent-dock-title">{runningCount > 0 && <span className="pulse-dot"/>}<strong>{[replyCount && localeText(replyCount + " waiting for you", replyCount + " esperando tu respuesta"), runningCount && localeText(runningCount + " running", runningCount + " trabajando"), queuedCount && localeText(queuedCount + " queued", queuedCount + " en cola")].filter(Boolean).join(" · ")}</strong></div>
    <div className="global-agent-dock-runs">
      {liveRuns.slice(0, 3).map(run => <button type="button" className="global-agent-run" key={run.id} onClick={() => onOpen(run)}>
        <span className={`run-status ${run.status}`}/>
        <span><strong>{run.projectName}</strong><small>{providerName(run.provider)} · {workLabel(run)} · {workAction(run)}</small></span>
        <Activity size={14}/>
      </button>)}
      {liveRuns.length > 3 && <button type="button" className="global-agent-more" onClick={onShowAll}>{localeText('View all', 'Ver todos')} (+{liveRuns.length - 3})</button>}
    </div>
  </aside>;
}

function Onboarding({ providers, copy, onComplete }) {
  const dialogRef = useDialogFocus(undefined);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const available = providers.filter(provider => provider.available).length;
  const save = async event => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, role: 'Administrator', workspace: 'My workspace' }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || copy.onboardingError);
      onComplete(body);
    } catch (requestError) {
      setError(requestError.message || copy.onboardingError);
    } finally {
      setSaving(false);
    }
  };
  return <div className="modal-backdrop onboarding mandatory-onboarding">
    <section ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby="orbit-onboarding-title" aria-describedby="orbit-onboarding-description">
      <p className="eyebrow">{copy.onboardingEyebrow}</p>
      <h2 id="orbit-onboarding-title">{copy.onboardingTitle}</h2>
      <p id="orbit-onboarding-description" className="empty-copy">{copy.onboardingDetail.replace('{count}', available)}</p>
      <form className="api-key-form" onSubmit={save} aria-busy={saving}>
        <label>{copy.onboardingName}<input data-autofocus autoFocus value={name} onChange={event => setName(event.target.value)} placeholder={copy.onboardingNamePlaceholder} aria-describedby={error ? 'orbit-onboarding-error' : undefined} required/></label>
        <button className="new-button" disabled={saving}>{saving ? copy.onboardingSaving : copy.onboardingStart}</button>
      </form>
      {error && <p id="orbit-onboarding-error" className="run-notice" role="alert">{error}</p>}
    </section>
  </div>;
}

function GlobalSearch({ projects, runs, copy, query, setQuery, onClose, onProject, onRun, actions = [] }) {
  const dialogRef = useDialogFocus(onClose);
  const [highlighted, setHighlighted] = useState(0);
  const needle = query.trim().toLowerCase();
  const matches = [
    ...projects.filter(item => `${item.name} ${item.next}`.toLowerCase().includes(needle)).slice(0, 6).map(item => ({ id: `project-${item.id}`, type: copy.projectType, label: item.name, detail: item.next, open: () => onProject(item) })),
    ...runs.filter(item => `${item.projectName} ${item.prompt} ${item.status}`.toLowerCase().includes(needle)).slice(0, 8).map(item => ({ id: `run-${item.id}`, type: copy.runType, label: item.projectName, detail: item.prompt, open: () => onRun(item) })),
    ...actions.filter(action => action.label.toLowerCase().includes(needle)).map(action => ({ id: `action-${action.id}`, type: localeText('Action', 'Acción'), label: action.label, detail: '', open: () => { onClose(); action.execute(); } }))
  ];
  const activeIndex = Math.min(highlighted, Math.max(0, matches.length - 1));
  useEffect(() => { setHighlighted(0); }, [query]);
  useEffect(() => { dialogRef.current?.querySelector(`[data-result-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' }); }, [activeIndex]);
  return <div className="modal-backdrop"><section ref={dialogRef} className="modal command-modal" aria-label={copy.globalSearch}>
    <button className="close" onClick={onClose} aria-label={localeText('Close search', 'Cerrar búsqueda')}><X size={18}/></button>
    <p className="eyebrow">{copy.globalSearch}</p>
    <input data-autofocus autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder={copy.searchProjects} aria-label={copy.searchProjectsAria} role="combobox" aria-expanded="true" aria-controls="orbit-search-results" aria-activedescendant={matches.length ? `orbit-search-result-${activeIndex}` : undefined} onKeyDown={event => {
      if (event.isComposing || event.nativeEvent?.isComposing) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setHighlighted(matches.length ? (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length : 0); }
      if (event.key === 'Enter' && matches[activeIndex]) { event.preventDefault(); matches[activeIndex].open(); }
    }}/>
    {matches.length ? <div className="command-results" id="orbit-search-results" role="listbox">{matches.map((match, index) => <button key={match.id} id={`orbit-search-result-${index}`} data-result-index={index} role="option" aria-selected={index === activeIndex} className={index === activeIndex ? 'is-highlighted' : ''} onMouseEnter={() => setHighlighted(index)} onClick={match.open}><small>{match.type}</small><strong>{match.label}</strong><span>{match.detail}</span></button>)}</div> : <p className="empty-copy">{copy.searchNoMatches}</p>}
    <p className="command-foot">{localeText('↑↓ choose · Enter open · Esc close · ? shortcut help', '↑↓ elegir · Enter abrir · Esc cerrar · ? atajos')}</p>
  </section></div>;
}

function ShortcutHelp({ onClose, pages }) {
  const ref = useDialogFocus(onClose);
  const rows = [ ['⌘ / Ctrl K', localeText('Search projects, runs, and actions', 'Buscar proyectos, ejecuciones y acciones')], ['↑ / ↓ · Enter', localeText('Choose and open a search result', 'Elegir y abrir un resultado')], ['Escape', localeText('Close the top dialog', 'Cerrar el diálogo superior')], ['⌘ / Ctrl Enter', localeText('Send the current instruction', 'Enviar la instrucción actual')], ['⌘ / Ctrl S', localeText('Save in Profile and Project Brain', 'Guardar en Perfil y Cerebro del proyecto')], ['⌘ / Ctrl ,', localeText('Open Settings', 'Abrir Ajustes')], ['⌘ / Ctrl N', localeText('New project', 'Nuevo proyecto')], ['?', localeText('Show shortcuts outside text fields', 'Mostrar atajos fuera de campos de texto')], ...pages.map(([, label], index) => [`⌘ / Ctrl ${index + 1}`, label]) ];
  return <div className="modal-backdrop"><section ref={ref} className="modal shortcut-modal" aria-label={localeText('Keyboard shortcuts', 'Atajos de teclado')}><button className="close" onClick={onClose} aria-label={localeText('Close shortcuts', 'Cerrar atajos')}><X size={18}/></button><h2>{localeText('Keyboard shortcuts', 'Atajos de teclado')}</h2><dl className="shortcut-list">{rows.map(([keys, label]) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{label}</dd></div>)}</dl></section></div>;
}

function RunListModal({ title, runs, onClose, onOpen }) {
  const ref = useDialogFocus(onClose);
  const ordered = [...runs].sort((a, b) => Number(b.status === 'awaiting_input') - Number(a.status === 'awaiting_input'));
  return <div className="modal-backdrop"><section ref={ref} className="modal run-navigation-modal" aria-label={title}><button className="close" onClick={onClose} aria-label={localeText('Close list', 'Cerrar lista')}><X size={18}/></button><h2>{title}</h2>{ordered.length ? <div className="run-navigation-list">{ordered.map(run => <button className="run-row" key={run.id} onClick={() => onOpen(run)}><span className={`run-status ${run.status}`}/><div><strong>{run.projectName}</strong><small>{run.prompt}</small><em>{providerName(run.provider)} · {statusCopy(run.status)[0]}</em></div><ChevronRight size={16}/></button>)}</div> : <p>{localeText('Nothing needs your attention right now.', 'Nada requiere tu atención en este momento.')}</p>}</section></div>;
}

function RunLoadingModal({ error, onClose }) {
  const ref = useDialogFocus(onClose);
  return <div className="modal-backdrop"><section ref={ref} className="modal" aria-label={localeText('Loading agent', 'Cargando agente')}><button className="close" onClick={onClose} aria-label={localeText('Close run monitor', 'Cerrar monitor de ejecución')}><X size={18}/></button><p role="status">{error || localeText('Opening agent…', 'Abriendo agente…')}</p>{error && <small>{localeText('Orbit will retry automatically.', 'Orbit reintentará automáticamente.')}</small>}</section></div>;
}


function EvidenceLightboxModal({ url, title, onClose }) {
  const dialogRef = useDialogFocus(onClose);
  const t = useLocaleText();
  return <div className="modal-backdrop lightbox-backdrop" onClick={onClose}>
    <div ref={dialogRef} className="lightbox-content" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
      <div className="lightbox-header">
        <span>{title}</span>
        <button className="close" onClick={onClose} aria-label={t('Close image', 'Cerrar imagen')}><X size={18}/></button>
      </div>
      <div className="lightbox-body">
        <img src={url} alt={title} className="lightbox-image" />
      </div>
    </div>
  </div>;
}

function ExecutiveInbox({ inbox, projects, copy, onClose, onRefresh, onInspect, onRunTask }) {
  const dialogRef = useDialogFocus(onClose);
  const t = useLocaleText();
  const [busy, setBusy] = useState({});
  const [nextOffer, setNextOffer] = useState(null);
  const [qaBusy, setQaBusy] = useState({});
  const [toast, setToast] = useState('');
  const [expandedEvidence, setExpandedEvidence] = useState({});
  const [lightboxImage, setLightboxImage] = useState(null);
  const items = inbox?.items || [];
  const gateDetails = item => {
    if (item.gateStatus === 'verified_ready') return { label: t('Verified Ready', 'Verificado y listo'), icon: '🟢', className: 'verified-ready' };
    if (item.gateStatus === 'repairing') return { label: t(`Auto-Repairing (${item.autoRepairAttempts || 0}/2)`, `Auto-reparando (${item.autoRepairAttempts || 0}/2)`), icon: '🔵', className: 'repairing' };
    if (item.gateStatus === 'verifying') return { label: t('Verifying…', 'Verificando…'), icon: '⏳', className: 'repairing' };
    if (item.gateStatus === 'dependency_approval') return { label: t('Dependency approval', 'Aprobar dependencias'), icon: '📦', className: 'dependency-approval' };
    return { label: t('Needs Attention', 'Necesita atención'), icon: '🟡', className: 'needs-attention' };
  };
  const triggerVisualQA = async (item) => {
    setQaBusy(current => ({ ...current, [item.id]: true }));
    setToast('');
    try {
      const response = await fetch(`/api/runs/${item.id}/visual-qa`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Visual QA failed to execute.');
      setToast(data.report?.status === 'passed' ? 'Visual QA passed: Clean UI & runtime.' : `Visual QA finished: ${data.report?.summary}`);
      setExpandedEvidence(curr => ({ ...curr, [item.id]: true }));
      await onRefresh();
    } catch (error) {
      setToast(`Visual QA Error: ${error.message}`);
    } finally {
      setQaBusy(current => ({ ...current, [item.id]: false }));
    }
  };
  const reverify = async item => {
    setBusy(current => ({ ...current, [item.id]: 'verify' }));
    setToast('');
    try {
      const response = await fetch(`/api/runs/${item.id}/verify`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || localeText('Could not re-run the checks.', 'No se pudieron repetir las verificaciones.'));
      setToast(localeText('The checks started again.', 'Las pruebas empezaron de nuevo.'));
      await onRefresh();
    } catch (error) {
      setToast(error.message);
    } finally {
      setBusy(current => ({ ...current, [item.id]: null }));
    }
  };
  const runAction = async (item, action) => {
    if (action === 'discard' && !window.confirm(`Discard the isolated changes for ${item.projectName || 'this run'}?`)) return;
    setBusy(current => ({ ...current, [item.id]: action }));
    setToast('');
    try {
      const response = await fetch(`/api/runs/${item.id}/${action}`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `Could not ${action} this run.`);
      setToast(action === 'merge' ? `Changes for ${item.projectName || 'the project'} were approved and merged.` : `Changes for ${item.projectName || 'the project'} were discarded.`);
      setNextOffer(action === 'merge' && body.nextTask ? { projectId: body.projectId, projectName: body.projectName, ...body.nextTask } : null);
      await onRefresh();
    } catch (error) {
      setToast(error.message);
    } finally {
      setBusy(current => ({ ...current, [item.id]: null }));
    }
  };

  return <div className="modal-backdrop executive-inbox-backdrop">
    {lightboxImage && <EvidenceLightboxModal url={lightboxImage.url} title={lightboxImage.title} onClose={() => setLightboxImage(null)} />}
    <section ref={dialogRef} className="modal executive-inbox" role="dialog" aria-modal="true" aria-label={copy.inboxTitle}>
      <button className="close" onClick={onClose} aria-label={t('Close inbox', 'Cerrar bandeja')}><X size={18}/></button>
      <div className="inbox-heading">
        <div className="inbox-heading-icon"><Inbox size={20}/></div>
        <div><p className="eyebrow">{copy.inboxTitle}</p><h2>{copy.inboxTitle}</h2><p>{copy.inboxDescription}</p></div>
      </div>
      <div className="inbox-summary">
        <span><b>{inbox?.count || 0}</b> {copy.inboxWaiting}</span>
        <span className="ready"><b>{inbox?.readyCount || 0}</b> {copy.inboxReady}</span>
        <span className="attention"><b>{inbox?.needsAttentionCount || 0}</b> {copy.inboxAttention}</span>
        {inbox?.dependencyCount > 0 && <span className="attention"><b>{inbox.dependencyCount}</b> {localeText('need dependency approval', 'necesitan aprobar dependencias')}</span>}
      </div>
      {toast && <div className="inbox-toast" role="status">{toast}</div>}
      {nextOffer && <div className="inbox-next-offer" role="status">
        <div><p className="eyebrow">{copy.nextTaskEyebrow}</p><strong>{nextOffer.projectName}: {nextOffer.title}</strong></div>
        <div className="inbox-next-actions">
          <button className="new-button" type="button" onClick={async () => { const project = projects.find(item => item.id === nextOffer.projectId); setNextOffer(null); if (project && await onRunTask(project, [nextOffer.title], nextOffer.index)) setToast(copy.nextTaskStarted); }}><Play size={14}/>{copy.startNextTask}</button>
          <button className="text-button" type="button" onClick={() => setNextOffer(null)}>{copy.notNow}</button>
        </div>
      </div>}
      {!items.length ? <div className="inbox-empty"><div>✓</div><h3>{copy.inboxClear}</h3><p>{copy.inboxClearDetail}</p></div> : <div className="inbox-list">
        {items.map(item => {
          const project = projects.find(candidate => candidate.id === item.projectId);
          const gate = gateDetails(item);
          const changedFiles = Array.isArray(item.changedFiles) ? item.changedFiles : [];
          const hasScreenshots = Boolean(item.desktopScreenshot || item.mobileScreenshot);
          const qaStatus = item.gateChecks?.visualQA || item.visualQA?.status;

          return <article className="inbox-card" key={item.id}>
            <div className="inbox-card-top">
              <div className="inbox-card-identities">
                <span className={`inbox-project-badge ${project?.color || 'violet'}`}>{item.projectName || project?.name || 'Project'}</span>
                <span className={`provider-pill ${String(item.provider || '').toLowerCase()}`}>{providerName(item.provider)}</span>
                {qaStatus && qaStatus !== 'none' && (
                  <span className={`inbox-qa-badge qa-${qaStatus}`}>
                    <Camera size={12}/> {qaStatus === 'passed' ? 'UI Clean' : qaStatus === 'failed' ? 'UI Error' : 'UI Skipped'}
                  </span>
                )}
                <span style={{ fontSize: 11, color: '#667085', alignSelf: 'center', marginLeft: 4 }}>{formatLastUpdated(item.createdAt || item.finishedAt)}</span>
              </div>
              <span className={`gate-badge ${gate.className}`}>{gate.icon} {gate.label}</span>
            </div>
            <p className="inbox-prompt">{item.prompt || 'No request text was recorded for this run.'}</p>
            {item.gateStatus !== 'verified_ready' && !item.dependencyRequest && item.gateMessage && <div className={`inbox-gate-message ${gate.className}`}>
              <p>{item.gateMessage}</p>
              {item.gateChecks?.error && <pre>{item.gateChecks.error}</pre>}
            </div>}
            {item.gateStatus === 'verified_ready' && item.gateMessage && <p className="inbox-gate-summary">{item.gateMessage}</p>}
            {item.review?.mode && item.review.mode !== 'off' && <div className={`inbox-gate-message ${item.review.status === 'approved' ? 'verified-ready' : 'needs-attention'}`}>
              <p><strong>{localeText('Independent review:', 'Revisión independiente:')}</strong> {item.review.status === 'approved' ? localeText('approved current evidence.', 'aprobó la evidencia actual.') : item.review.status === 'changes_requested' ? localeText('requested changes before approval.', 'solicitó cambios antes de aprobar.') : localeText('is inconclusive or still pending.', 'no es concluyente o aún está pendiente.')}</p>
              {item.review.summary && <p>{item.review.summary}</p>}
            </div>}
            {!item.dependencyRequest && <GateCheckList checks={item.gateChecks?.checks}/>}
            <div className="inbox-files">
              <strong>{changedFiles.length} {changedFiles.length === 1 ? t('changed file', 'archivo modificado') : t('changed files', 'archivos modificados')}</strong>
              <div>{changedFiles.slice(0, 6).map(file => <span key={file}>{file}</span>)}{changedFiles.length > 6 && <span>+{changedFiles.length - 6} {t('more', 'más')}</span>}</div>
            </div>

            {(item.visualQA || hasScreenshots) && (
              <div className="inbox-evidence-section">
                <div className="evidence-header-row">
                  <span className="evidence-summary-text">
                    {item.visualQA?.summary || (hasScreenshots ? 'Visual QA captured viewport screenshots.' : 'Visual QA recorded.')}
                  </span>
                  {hasScreenshots && (
                    <button
                      type="button"
                      className="evidence-toggle-btn"
                      aria-expanded={Boolean(expandedEvidence[item.id])}
                      aria-controls={`visual-evidence-${item.id}`}
                      onClick={() => setExpandedEvidence(curr => ({ ...curr, [item.id]: !curr[item.id] }))}
                    >
                      <Camera size={13} /> {expandedEvidence[item.id] ? 'Hide Screenshots' : 'View Screenshots'}
                    </button>
                  )}
                </div>

                {expandedEvidence[item.id] && hasScreenshots && (
                  <div className="evidence-preview-grid" id={`visual-evidence-${item.id}`}>
                    {item.desktopScreenshot && (
                      <button type="button" className="evidence-slot" aria-label={t(`Open desktop screenshot for ${item.projectName || 'this run'}`, `Abrir captura de escritorio de ${item.projectName || 'esta ejecución'}`)} onClick={() => setLightboxImage({ url: item.desktopScreenshot, title: `${item.projectName || 'Run'} · Desktop (1280×800)` })}>
                        <span className="evidence-slot-label"><Monitor size={12}/> Desktop (1280×800)</span>
                        <img src={item.desktopScreenshot} alt="Desktop Evidence" className="evidence-img" />
                      </button>
                    )}
                    {item.mobileScreenshot && (
                      <button type="button" className="evidence-slot mobile-slot" aria-label={t(`Open mobile screenshot for ${item.projectName || 'this run'}`, `Abrir captura móvil de ${item.projectName || 'esta ejecución'}`)} onClick={() => setLightboxImage({ url: item.mobileScreenshot, title: `${item.projectName || 'Run'} · Mobile (375×667)` })}>
                        <span className="evidence-slot-label"><Smartphone size={12}/> Mobile (375×667)</span>
                        <img src={item.mobileScreenshot} alt="Mobile Evidence" className="evidence-img mobile-img" />
                      </button>
                    )}
                  </div>
                )}

                {item.visualQA?.pageErrors?.length > 0 && (
                  <div className="evidence-error-callout">
                    <strong>Runtime Errors Caught by Playwright:</strong>
                    <ul>
                      {item.visualQA.pageErrors.map((err, idx) => <li key={idx}>{err}</li>)}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {item.dependencyRequest && <DependencyReview item={item} onDecided={async message => { setToast(message); await onRefresh(); }}/>}

            <div className="inbox-actions">
              <button className="text-button" type="button" onClick={() => onInspect(item)}>{copy.inspectRun}</button>
              {item.status === 'awaiting_review' && item.gateStatus === 'needs_attention' && <button className="text-button" type="button" disabled={Boolean(busy[item.id])} onClick={() => reverify(item)}><RefreshCw size={13}/> {busy[item.id] === 'verify' ? localeText('Starting…', 'Iniciando…') : localeText('Re-run checks', 'Repetir verificación')}</button>}
              {!item.dependencyRequest && <button
                className="text-button"
                type="button"
                disabled={Boolean(qaBusy[item.id])}
                title="Run autonomous visual QA check with Chrome on this worktree"
                onClick={() => triggerVisualQA(item)}
              >
                <Camera size={13}/> {qaBusy[item.id] ? 'Testing UI…' : 'Run Visual QA'}
              </button>}
              <button className="text-button danger-button" type="button" disabled={Boolean(busy[item.id])} onClick={() => runAction(item, 'discard')}>{busy[item.id] === 'discard' ? copy.discardingRun : copy.discardRun}</button>
              {!item.dependencyRequest && <button className="new-button inbox-approve" type="button" disabled={Boolean(busy[item.id]) || item.mergeable !== true} title={item.mergeable === true ? localeText('Add this copy to your real project.', 'Unir esta copia a tu proyecto de verdad.') : localeText('The checks have to pass first.', 'Primero tienen que pasar las pruebas.')} onClick={() => runAction(item, 'merge')}><Check size={15}/>{busy[item.id] === 'merge' ? copy.merging : copy.approveMerge}</button>}
            </div>
          </article>;
        })}
      </div>}
    </section>
  </div>;
}

const DEPENDENCY_SECTION_LABELS = {
  dependencies: ['dependency', 'dependencia'],
  devDependencies: ['dev dependency', 'dependencia de desarrollo'],
  optionalDependencies: ['optional dependency', 'dependencia opcional'],
  peerDependencies: ['peer dependency', 'dependencia peer'],
  'require-dev': ['dev dependency', 'dependencia de desarrollo'],
  'dev-dependencies': ['dev dependency', 'dependencia de desarrollo'],
  dev_dependencies: ['dev dependency', 'dependencia de desarrollo'],
  'build-dependencies': ['build dependency', 'dependencia de compilación'],
  build: ['build requirement', 'requisito de compilación'],
  index: ['package index', 'índice de paquetes'],
  repository: ['package repository', 'repositorio de paquetes'],
  replace: ['module replacement', 'reemplazo de módulo'],
  'source override': ['source override', 'origen sustituido'],
  'plugin permission': ['plugin allowed to run', 'plugin con permiso para ejecutarse'],
  'build plugin': ['build plugin', 'plugin de compilación'],
  plugin: ['plugin', 'plugin'],
  dependency_overrides: ['override', 'sustitución']
};
const DEPENDENCY_SOURCE_WARNINGS = {
  local: ['Installed from a local path', 'Se instala desde una ruta local'],
  git: ['Installed from a Git repository, not the package registry', 'Se instala desde un repositorio Git, no desde el registro'],
  url: ['Downloaded from a URL, not the package registry', 'Se descarga desde una URL, no desde el registro'],
  private: ['From a private or custom registry', 'Desde un registro privado o personalizado'],
  workspace: ['Workspace package from this repository', 'Paquete del workspace de este repositorio']
};
const DEPENDENCY_KIND_NOTES = {
  lockfile: ['The agent edited this lockfile directly. Lockfiles pin exact versions and download URLs, so edits are reviewed like new dependencies.', 'El agente editó este lockfile directamente. Los lockfiles fijan versiones exactas y URLs de descarga, así que se revisan como dependencias nuevas.'],
  config: ['Package manager or registry configuration changed. It can change where packages and tools are downloaded from.', 'Cambió la configuración del gestor de paquetes o del registro. Puede cambiar de dónde se descargan paquetes y herramientas.'],
  raw: ['Orbit cannot read this file’s dependencies automatically. Review the text change.', 'Orbit no puede leer automáticamente las dependencias de este archivo. Revisa el cambio de texto.']
};
function packagePageUrl(ecosystem, name) {
  const encoded = name.split('/').map(encodeURIComponent).join('/');
  return {
    npm: `https://www.npmjs.com/package/${encoded}`,
    python: `https://pypi.org/project/${encodeURIComponent(name)}/`,
    cargo: `https://crates.io/crates/${encodeURIComponent(name)}`,
    go: `https://pkg.go.dev/${name}`,
    ruby: `https://rubygems.org/gems/${encodeURIComponent(name)}`,
    composer: `https://packagist.org/packages/${encoded}`,
    nuget: `https://www.nuget.org/packages/${encodeURIComponent(name)}`,
    maven: `https://central.sonatype.com/artifact/${name.split(':').map(encodeURIComponent).join('/')}`,
    gradle: /:/.test(name) ? `https://central.sonatype.com/artifact/${name.split(':').map(encodeURIComponent).join('/')}` : null,
    pub: `https://pub.dev/packages/${encodeURIComponent(name)}`,
    hex: `https://hex.pm/packages/${encodeURIComponent(name)}`
  }[ecosystem] || null;
}
// Shows exactly what an agent asked to change before anything is installed.
function DependencyReview({ item, onDecided }) {
  const t = useLocaleText();
  const request = item.dependencyRequest;
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const pick = pair => t(pair[0], pair[1]);
  const manifests = request.manifests || [];
  const plans = request.setupPlans || [];
  const plansNeedCode = plans.some(plan => plan.requiresScriptsConsent);
  const manifestsNeedCode = manifests.some(manifest => manifest.requiresScriptsConsent);
  const optionalScripts = manifests.some(manifest => manifest.installCommandWithoutScripts) || plans.some(plan => plan.scriptsCanBeDisabled && plan.commandWithScripts && plan.commandWithScripts !== plan.command);
  const showSafeInstall = !plansNeedCode && !manifestsNeedCode;
  const decide = async (action, options = {}) => {
    setBusy(options.allowScripts || options.allowPackageCode ? 'approve-scripts' : action); setError('');
    try {
      const response = await fetch(`/api/runs/${item.id}/dependencies/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action === 'approve' ? { hash: request.hash, allowScripts: Boolean(options.allowScripts), allowPackageCode: Boolean(options.allowPackageCode) } : { note }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || localeText('Could not save your decision.', 'No se pudo guardar tu decisión.'));
      await onDecided(body.message);
    } catch (decisionError) { setError(decisionError.message); } finally { setBusy(''); }
  };
  const registryNotes = (manifest, entry) => {
    const info = entry.lookupId ? request.registry?.[entry.lookupId] : null;
    const customIndex = (request.customIndexes || []).includes(manifest.ecosystem);
    const notes = [];
    if (DEPENDENCY_SOURCE_WARNINGS[entry.source]) notes.push({ tone: entry.source === 'workspace' ? 'muted' : 'warn', text: pick(DEPENDENCY_SOURCE_WARNINGS[entry.source]) });
    if (['index', 'repository', 'source override'].includes(entry.section)) notes.push({ tone: 'danger', text: localeText('Changes where packages are downloaded from. Packages with the same name could be fetched from this source instead.', 'Cambia de dónde se descargan los paquetes. Paquetes con el mismo nombre podrían descargarse desde este origen.') });
    if (entry.section === 'plugin permission') notes.push({ tone: 'danger', text: localeText('Lets this plugin run code whenever dependencies are installed.', 'Permite que este plugin ejecute código cada vez que se instalan dependencias.') });
    if (info?.found === false) notes.push(customIndex || entry.privateRegistry
      ? { tone: 'warn', text: localeText(`Not found on ${manifest.registryLabel}. A custom package source is configured, so it may come from there.`, `No existe en ${manifest.registryLabel}. Hay un origen de paquetes personalizado configurado; puede venir de ahí.`) }
      : { tone: 'danger', text: localeText(`Not found on ${manifest.registryLabel}. It may be misspelled or invented.`, `No existe en ${manifest.registryLabel}. Puede estar mal escrito o ser inventado.`) });
    if (info?.found === null) notes.push({ tone: 'muted', text: info.error || localeText('The registry could not be checked.', 'No se pudo consultar el registro.') });
    return { info, notes };
  };
  const renderEntry = (manifest, entry, kind) => {
    const { info, notes } = registryNotes(manifest, entry);
    const url = entry.source === 'registry' ? packagePageUrl(manifest.ecosystem, entry.name) : null;
    return <li key={`${kind}-${entry.section}-${entry.name}`} className="dependency-entry">
      <div className="dependency-entry-head">
        {url ? <a href={url} target="_blank" rel="noreferrer"><strong>{entry.name}</strong></a> : <strong>{entry.name}</strong>}
        <code>{kind === 'changed' ? `${entry.from} → ${entry.to}` : entry.spec}</code>
        <span className="dependency-section">{kind === 'changed' ? localeText('changed', 'cambio') : localeText('new', 'nueva')} · {DEPENDENCY_SECTION_LABELS[entry.section] ? pick(DEPENDENCY_SECTION_LABELS[entry.section]) : entry.section}</span>
      </div>
      {info?.found && <p className="dependency-meta">{info.description || localeText('No description.', 'Sin descripción.')}{info.latestVersion ? ` · ${localeText('latest', 'última')} ${info.latestVersion}` : ''}{info.license ? ` · ${info.license}` : ''}</p>}
      {notes.map(note => <p key={note.text} className={`dependency-note ${note.tone}`}>{note.text}</p>)}
    </li>;
  };
  return <div className="dependency-review">
    <div className="dependency-review-head">
      <p className="eyebrow">{localeText('PACKAGES', 'PAQUETES')}</p>
      <p>{plans.length && !manifests.length
        ? localeText('This project needs packages that are not installed yet. Nothing is installed until you say yes.', 'Este proyecto necesita paquetes que todavía no están. No se instala nada hasta que tú digas que sí.')
        : localeText('The helper changed what this project installs, but nothing has been installed. Say yes to install it on the copy and run the checks, or say no so the helper continues without it.', 'El ayudante cambió lo que instala este proyecto, pero no se ha instalado nada. Di que sí para instalarlo en la copia y correr las pruebas, o di que no para que el ayudante siga sin ello.')}</p>
      {plans.length > 0 && <p className="dependency-note">{localeText(packageDoorSentence(plans).en, packageDoorSentence(plans).es)}</p>}
      {request.installError && <div className="dependency-install-error" role="alert"><strong>{localeText('Install failed', 'La instalación falló')}</strong> <code>{request.installError.command}</code><p>{request.installError.summary}</p><p>{localeText('Reject to have the agent continue without these packages, or approve again to retry.', 'Recházalos para que el agente continúe sin estos paquetes, o apruébalos de nuevo para reintentar.')}</p></div>}
      {request.previouslyRejected && <p className="dependency-note danger">{localeText('You rejected this same list before. The agent asked for it again.', 'Ya rechazaste esta misma lista. El agente la volvió a pedir.')}</p>}
    </div>
    {plans.length > 0 && <ul className="dependency-review">
      {plans.map(plan => <li key={`${plan.ecosystem}-${plan.directory}`} className="dependency-entry">
        <div className="dependency-entry-head"><strong>{{ npm: 'JavaScript', python: 'Python', composer: 'PHP', hex: 'Elixir', pub: 'Dart', cargo: 'Rust', go: 'Go', ruby: 'Ruby', nuget: '.NET', maven: 'Java', gradle: 'Gradle', swift: 'Swift' }[plan.ecosystem] || plan.ecosystem}</strong><code>{plan.command}</code><span className="dependency-section">{plan.directory}</span><span className={`dependency-note ${plan.requiresScriptsConsent ? 'danger' : 'muted'}`}>{plan.requiresScriptsConsent ? localeText('can run code', 'puede correr código') : localeText('download only', 'solo descarga')}</span></div>
        {plan.manualRegistry && <p className="dependency-note danger">{localeText('This list points to a private store. Orbit will not install it. Do it by hand.', 'Esta lista apunta a una tienda privada. Orbit no la instala. Hazlo a mano.')}</p>}
        {plan.requiresScriptsConsent && <p className="dependency-note danger">{localeText('Installing this can run code from the packages. There is no silent safe button.', 'Al instalar, estos paquetes pueden correr código. No hay un botón seguro que lo haga en silencio.')}</p>}
      </li>)}
    </ul>}
    {manifests.map(manifest => <div key={manifest.path} className="dependency-manifest">
      <p className="dependency-manifest-path"><FileCode size={12}/> {manifest.path} <span className="dependency-ecosystem">{manifest.ecosystemLabel || manifest.ecosystem}</span></p>
      {DEPENDENCY_KIND_NOTES[manifest.kind] && <p className={`dependency-note ${manifest.kind === 'raw' ? 'warn' : 'danger'}`}>{pick(DEPENDENCY_KIND_NOTES[manifest.kind])}</p>}
      <ul>
        {manifest.added.map(entry => renderEntry(manifest, entry, 'added'))}
        {manifest.changed.map(entry => renderEntry(manifest, entry, 'changed'))}
        {manifest.scripts.map(script => <li key={`script-${script.name}`} className="dependency-entry">
          <div className="dependency-entry-head"><strong>{localeText('Install script', 'Script de instalación')} “{script.name}”</strong><code>{script.to}</code></div>
          <p className="dependency-note danger">{localeText('Runs automatically on this computer whenever dependencies are installed.', 'Se ejecuta automáticamente en este equipo cada vez que se instalan dependencias.')}</p>
        </li>)}
      </ul>
      {manifest.raw && <div className="dependency-raw">
        <p className="dependency-meta">{manifest.raw.isNew ? localeText('New file', 'Archivo nuevo') : localeText(`${manifest.raw.added} lines added, ${manifest.raw.removed} removed`, `${manifest.raw.added} líneas añadidas, ${manifest.raw.removed} eliminadas`)}</p>
        {manifest.raw.preview?.length > 0 && <pre>{manifest.raw.preview.join('\n')}</pre>}
      </div>}
      {manifest.kind === 'manifest' && (manifest.installCommand
        ? <p className="dependency-meta">{localeText('Approving runs', 'Aprobar ejecuta')} <code>{manifest.installCommand}</code> {localeText('in', 'en')} <code>{manifest.directory}</code>.{manifest.scriptWarning ? ` ${manifest.scriptWarning}` : ''}</p>
        : manifest.installNote && <p className="dependency-meta">{manifest.installNote}{manifest.scriptWarning ? ` ${manifest.scriptWarning}` : ''}</p>)}
    </div>)}
    <label className="dependency-reject-note">{localeText('Note for the agent if you reject (optional)', 'Nota para el agente si rechazas (opcional)')}<input value={note} maxLength={1000} onChange={event => setNote(event.target.value)} placeholder={localeText('e.g. use the built-in fetch instead of axios', 'p. ej. usa fetch nativo en lugar de axios')}/></label>
    {error && <p className="dependency-note danger" role="alert">{error}</p>}
    <div className="dependency-actions">
      <button className="text-button danger-button" type="button" disabled={Boolean(busy)} onClick={() => decide('reject')}>{busy === 'reject' ? localeText('Rejecting…', 'Rechazando…') : localeText('Reject', 'Rechazar')}</button>
      {(plansNeedCode || manifestsNeedCode || optionalScripts) && <button className="text-button danger-button" type="button" disabled={Boolean(busy)} title={t('Higher risk: this install can run package code on this computer.', 'Más riesgo: esta instalación puede correr código de los paquetes en esta computadora.')} onClick={() => window.confirm(plansNeedCode ? t('These packages can run code on this computer while they install. Install them anyway?', 'Estos paquetes pueden correr código en tu computadora mientras se instalan. ¿Los instalo igual?') : t('Package install scripts can execute code. Allow them for this isolated install?', 'Los scripts de instalación pueden ejecutar código. ¿Permitirlos para esta instalación aislada?')) && decide('approve', { allowScripts: manifestsNeedCode || optionalScripts, allowPackageCode: plansNeedCode })}>{busy === 'approve-scripts' ? t('Approving…', 'Aprobando…') : plansNeedCode ? t('Yes, it can run code, then install', 'Sí, puede correr código, e instala') : t('Allow scripts & install', 'Permitir scripts e instalar')}</button>}
      {showSafeInstall && <button className="new-button" type="button" disabled={Boolean(busy)} onClick={() => decide('approve')}><ShieldCheck size={14}/>{busy === 'approve' ? t('Approving…', 'Aprobando…') : t('Approve safely & install', 'Aprobar de forma segura e instalar')}</button>}
    </div>
  </div>;
}

// What the Completion Gate ran, per project folder.
function GateCheckList({ checks }) {
  if (!Array.isArray(checks) || !checks.length) return null;
  const icon = { passed: '✓', failed: '✕', skipped: '–' };
  return <ul className="gate-check-list">
    {checks.map((check, index) => <li key={`${check.directory}-${check.command}-${index}`} className={`gate-check ${check.status}`}>
      <span className="gate-check-icon" aria-hidden="true">{icon[check.status] || '•'}</span>
      <code>{check.command}</code>
      {check.directory !== '.' && <span className="gate-check-dir">{check.directory}</span>}
      {check.note && <span className="gate-check-note">{check.note}</span>}
    </li>)}
  </ul>;
}

function ProjectBrainModal({ project, copy, onClose }) {
  const dialogRef = useDialogFocus(onClose);
  const t = useLocaleText();
  const draftKey = `orbit-brain-draft:${project.id}`;
  const readDraft = () => { try { return sessionStorage.getItem(draftKey); } catch { return null; } };
  const [content, setContent] = useState(() => readDraft() ?? '');
  const savedContent = useRef('');
  const memoryBusy = useRef(false);
  const memoryLoadRequest = useRef(0);
  const clearSavedDraft = value => {
    try {
      // A reopened editor may already have a newer draft while this save finishes.
      if (sessionStorage.getItem(draftKey) === value) sessionStorage.removeItem(draftKey);
    } catch {}
  };
  const updateContent = value => {
    setContent(value);
    try { sessionStorage.setItem(draftKey, value); } catch {}
  };
  const [memoryPath, setMemoryPath] = useState('PROJECT_MEMORY.md');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [normalizing, setNormalizing] = useState(false);
  const [notice, setNotice] = useState('');
  const loadMemory = async signal => {
    const requestId = ++memoryLoadRequest.current;
    const requestedProjectId = project.id;
    setLoading(true);
    try {
      const response = await fetch(`/api/projects/${requestedProjectId}/memory`, signal ? { signal } : undefined);
      const body = await response.json();
      if (signal?.aborted || requestId !== memoryLoadRequest.current || requestedProjectId !== project.id) return false;
      if (!response.ok) throw new Error(body.error || copy.brainLoadError);
      const draft = readDraft();
      setContent(draft ?? body.content ?? '');
      savedContent.current = body.content || '';
      setMemoryPath(body.path || 'PROJECT_MEMORY.md');
      if (draft !== null) setNotice(t('Your unsaved rules have been restored.', 'Se restauraron tus reglas sin guardar.'));
      return true;
    } catch (error) {
      if (!signal?.aborted && requestId === memoryLoadRequest.current) setNotice(error.message);
      return false;
    } finally {
      if (!signal?.aborted && requestId === memoryLoadRequest.current) setLoading(false);
    }
  };
  useEffect(() => {
    const controller = new AbortController();
    setContent(readDraft() ?? '');
    setMemoryPath('PROJECT_MEMORY.md');
    setNotice('');
    loadMemory(controller.signal);
    return () => { controller.abort(); memoryLoadRequest.current++; };
  }, [project.id]);
  const saveMemory = async () => {
    if (loading || memoryBusy.current) return;
    memoryBusy.current = true;
    setSaving(true); setNotice('');
    try {
      const response = await fetch(`/api/projects/${project.id}/memory`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || copy.brainSaveError);
      savedContent.current = content;
      clearSavedDraft(content);
      setNotice(copy.brainSaveSuccess);
    } catch (error) { setNotice(error.message); } finally { memoryBusy.current = false; setSaving(false); }
  };
  const refreshStack = async () => {
    if (loading || memoryBusy.current) return;
    memoryBusy.current = true;
    setRefreshing(true); setNotice('');
    try {
      // Persist the user's edited rules before the scanner updates stack sections.
      if (content !== savedContent.current || readDraft() !== null) {
        const saved = await fetch(`/api/projects/${project.id}/memory`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }) });
        const savedBody = await saved.json().catch(() => ({}));
        if (!saved.ok) throw new Error(savedBody.error || copy.brainSaveError);
        savedContent.current = content;
        clearSavedDraft(content);
      }
      const response = await fetch(`/api/projects/${project.id}/memory/refresh`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || copy.brainScanError);
      if (await loadMemory()) setNotice(copy.brainScanSuccess);
    } catch (error) { setNotice(error.message); } finally { memoryBusy.current = false; setRefreshing(false); }
  };
  const normalizeBrain = async () => {
    if (loading || memoryBusy.current) return;
    memoryBusy.current = true;
    setNormalizing(true); setNotice('');
    try {
      if (content !== savedContent.current || readDraft() !== null) {
        const saved = await fetch(`/api/projects/${project.id}/memory`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }) });
        const savedBody = await saved.json().catch(() => ({}));
        if (!saved.ok) throw new Error(savedBody.error || copy.brainSaveError);
        savedContent.current = content;
        clearSavedDraft(content);
      }
      const response = await fetch(`/api/projects/${project.id}/memory/normalize`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || t('Could not structure Project Brain.', 'No se pudo estructurar el Cerebro del Proyecto.'));
      setContent(body.content || content); savedContent.current = body.content || content;
      setNotice(body.message || t('Project Brain structure added without removing existing notes.', 'La estructura del Cerebro del Proyecto se añadió sin borrar notas existentes.'));
    } catch (error) { setNotice(error.message); } finally { memoryBusy.current = false; setNormalizing(false); }
  };

  return <div className="modal-backdrop brain-backdrop">
    <section ref={dialogRef} className="modal project-brain-modal" role="dialog" aria-modal="true" aria-label={`${project.name} Project Brain`} onKeyDown={event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); event.stopPropagation(); saveMemory(); } }}>
      <button className="close" onClick={onClose} aria-label={t('Close Project Brain', 'Cerrar Cerebro del Proyecto')}><X size={18}/></button>
      <div className="brain-heading"><div className="brain-icon"><Brain size={21}/></div><div><p className="eyebrow">{copy.brainEyebrow}</p><h2>{project.name} {copy.brainMemory}</h2><p>{copy.brainDescription}</p></div></div>
      <div className="brain-path">{memoryPath}</div>
      {loading ? <div className="brain-loading">{copy.brainLoading}</div> : <textarea className="brain-editor" spellCheck="false" readOnly={saving || refreshing || normalizing} value={content} onChange={event => updateContent(event.target.value)} aria-label={copy.brainEyebrow}/>}
      {notice && <p className="brain-notice" role="status">{notice}</p>}
      <div className="brain-actions"><button className="text-button brain-rescan" type="button" title={t('Adds safe goals, decisions, risks, and runtime sections without deleting your notes', 'Añade metas, decisiones, riesgos y secciones de ejecución sin borrar tus notas')} disabled={loading || refreshing || saving || normalizing} onClick={normalizeBrain}><Layers size={14} className={normalizing ? 'spin' : ''}/>{normalizing ? t('Structuring…', 'Estructurando…') : t('Structure Brain', 'Estructurar cerebro')}</button><button className="text-button brain-rescan" type="button" title={t('Saves edited rules before refreshing the detected stack', 'Guarda las reglas editadas antes de actualizar el stack detectado')} disabled={loading || refreshing || saving || normalizing} onClick={refreshStack}><RefreshCw size={14} className={refreshing ? 'spin' : ''}/>{refreshing ? copy.brainScanning : copy.brainRescan}</button><button className="new-button" type="button" title={t('Save rules (⌘/Ctrl+S)', 'Guardar reglas (⌘/Ctrl+S)')} disabled={loading || saving || refreshing || normalizing} onClick={saveMemory}><Check size={15}/>{saving ? copy.brainSaving : copy.brainSave}</button></div>
    </section>
  </div>;
}

function Metric({icon, label, value, detail}) { return <article className="metric"><div className="metric-icon">{icon}</div><p>{label}</p><strong>{value}</strong><small>{detail}</small></article> }



function ProjectsPage({ projects, runs, copy, onOpenProject }) {
  return <section className="projects-page simplified-projects-page">
    <div className="projects-page-intro">
      <div><p className="eyebrow">{localeText('PROJECT WORKSPACES', 'ESPACIOS DE PROYECTO')}</p><h2>{localeText('Choose where to work.', 'Elige dónde trabajar.')}</h2></div>
      <p>{localeText('Each card shows only the current state and the next meaningful action. Open a project for tasks, preview, launch review, and activity.', 'Cada tarjeta muestra solo el estado actual y la siguiente acción importante. Abre un proyecto para ver tareas, vista previa, revisión de lanzamiento y actividad.')}</p>
    </div>
    <div className="projects-list compact-project-list">
      {projects.map(project => {
        const projectRuns = runs.filter(run => run.projectId === project.id).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
        const pendingTasks = (project.tasks || []).filter(task => !projectTaskDone(task));
        const nextTask = projectTaskTitle(pendingTasks[0]) || (project.tasks?.length ? localeText('Choose the next milestone', 'Define el siguiente hito') : project.next || localeText('Define the first project task', 'Define la primera tarea del proyecto'));
        const state = projectDisplayState(project, projectRuns);
        const completedCount = (project.tasks || []).filter(projectTaskDone).length;
        const totalTasks = (project.tasks || []).length;
        return <article className={`project-hub compact-project-hub ${project.color}`} key={project.id}>
          <div className="compact-project-main">
            <div className="compact-project-title-row">
              <div className={`project-color-mark ${project.color}`} aria-hidden="true"/>
              <div><h3>{project.name}</h3><small>{project.kind} · {project.mode === 'connected' ? copy.repoConnected : copy.noRepo}</small></div>
            </div>
            <p className="compact-project-summary">{project.summary || localeText('Project workspace ready for its next milestone.', 'Espacio de proyecto listo para su siguiente hito.')}</p>
          </div>
          <div className="compact-project-status">
            <span className={`project-state-pill ${state.tone}`}>{state.label}</span>
            <div className="compact-project-progress"><span>{copy.overallProgress}</span><strong>{project.progress || 0}%</strong><div className="progress"><i style={{ width: `${project.progress || 0}%` }}/></div><small>{totalTasks ? `${completedCount}/${totalTasks} ${localeText('tasks complete', 'tareas listas')}` : localeText('No tasks defined', 'Sin tareas definidas')}</small></div>
          </div>
          <div className="compact-project-next"><span>{copy.nextLabel}</span><strong>{nextTask}</strong>{projectRuns[0] && <small>{providerName(projectRuns[0].provider)} · {String(projectRuns[0].status || '').replaceAll('_', ' ')}</small>}</div>
          <button className="project-open-button" type="button" onClick={() => onOpenProject(project)}>{copy.openProject}<ChevronRight size={16}/></button>
        </article>;
      })}
    </div>
  </section>;
}

function LegacyProjectsPage({ projects, runs, copy, onToggleTask, onRunTask, onInspectRun, onPreview, onAdvisor, onRefresh }) {
  const [expanded, setExpanded] = useState(null);
  const [prompts, setPrompts] = useState({});
  const [edits, setEdits] = useState({});
  const [optimizing, setOptimizing] = useState({});
  const [deploymentProject, setDeploymentProject] = useState(null);
  const [notice, setNotice] = useState('');
  const [savingProjects, setSavingProjects] = useState({});
  const [sendingProjects, setSendingProjects] = useState({});
  const projectOperations = useRef(new Set());
  const save = async project => {
    const operation = `save:${project.id}`;
    if (projectOperations.current.has(operation)) return;
    projectOperations.current.add(operation);
    setSavingProjects(current => ({ ...current, [project.id]: true }));
    setNotice('');
    const edit = edits[project.id] || {};
    try {
      const response = await fetch(`/api/projects/${project.id}/tasks`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: edit.status ?? project.status, progress: edit.progress ?? project.progress, next: edit.next ?? project.next }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || localeText('Could not save project changes.', 'No se pudieron guardar los cambios del proyecto.'));
      setEdits(current => { if (current[project.id] !== edit) return current; const next = { ...current }; delete next[project.id]; return next; });
      await onRefresh();
    } catch (error) { setNotice(error.message); }
    finally { projectOperations.current.delete(operation); setSavingProjects(current => ({ ...current, [project.id]: false })); }
  };
  const optimize = async id => { const prompt = (prompts[id] || '').trim(); if (!prompt) return; setOptimizing(current => ({ ...current, [id]: true })); try { const response = await fetch('/api/prompts/optimize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: id, prompt }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error); setPrompts(current => ({ ...current, [id]: body.optimized })); setNotice(copy.promptOptimized.replace('{tokens}', body.tokenSavingsEstimate)); } catch (error) { setNotice(error.message); } finally { setOptimizing(current => ({ ...current, [id]: false })); } };
  const send = async id => {
    const prompt = (prompts[id] || '').trim(), operation = `send:${id}`;
    if (!prompt || projectOperations.current.has(operation)) return;
    projectOperations.current.add(operation);
    setSendingProjects(current => ({ ...current, [id]: true })); setNotice('');
    try {
      const response = await fetch('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: id, provider: 'auto', prompt }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || copy.executionStartError);
      setPrompts(current => current[id]?.trim() === prompt ? { ...current, [id]: '' } : current);
      onInspectRun?.(body);
      await onRefresh();
    } catch (error) { setNotice(error.message); }
    finally { projectOperations.current.delete(operation); setSendingProjects(current => ({ ...current, [id]: false })); }
  };
  const copyClientLink = async projectId => {
    try {
      const response = await fetch(`/api/projects/${projectId}/share-link`, { method: 'POST' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || copy.clientLinkError);
      const url = new URL(body.path, window.location.origin).toString();
      await navigator.clipboard.writeText(url);
      setNotice(copy.clientLinkCopied);
    } catch (error) {
      setNotice(error.message || copy.clientLinkError);
    }
  };
  const remove = async project => { if (window.confirm(copy.removeProject.replace('{project}', project.name))) { await fetch(`/api/projects/${project.id}`, { method: 'DELETE' }); onRefresh(); } };
  return <section className="projects-page"><div className="projects-list">{projects.map(project => { const open = expanded === project.id, edit = edits[project.id] || {}, projectRuns = runs.filter(run => run.projectId === project.id), pending = (project.tasks || []).filter(task => !task[2]).length; return <article className={`project-hub ${project.color}`} key={project.id}><div className="hub-header"><div><span className="status">{project.status}</span><h3>{project.name}</h3><small>{project.kind} · {project.mode === 'connected' ? `● ${copy.repoConnected}` : `○ ${copy.noRepo}`} · {formatLastUpdated(project.lastUpdatedAt)}</small></div><div><b>{project.progress}%</b><div className="progress"><i style={{ width: `${project.progress}%` }}/></div><small>{pending} {copy.pendingCount}</small></div><button className="icon-button" onClick={() => setExpanded(open ? null : project.id)}><ChevronRight size={16}/></button></div><div className="hub-summary"><span><b>{copy.nextLabel}</b> {project.next}</span>{projectRuns[0] && <small>{projectRuns[0].provider} · {projectRuns[0].status}</small>}</div><button className="text-button client-share-button" type="button" onClick={() => copyClientLink(project.id)}>{copy.clientPortal}</button>{project.infra?.status === 'configured' && <span className="status" style={{ background: '#e6f5ed', color: '#276a4b', fontSize: 11, padding: '4px 8px', borderRadius: 999, marginLeft: 8, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Check size={11}/> {copy.clientInfraReady}</span>}{project.mode === 'connected' && <><form className="hub-quick-run" onSubmit={event => { event.preventDefault(); send(project.id); }}><input value={prompts[project.id] || ''} onChange={event => setPrompts(current => ({ ...current, [project.id]: event.target.value }))} placeholder={copy.askAgent}/><button className="new-button" type="submit" disabled={sendingProjects[project.id] || !(prompts[project.id] || '').trim()} aria-label={copy.sendToAgent}>{sendingProjects[project.id] ? <RefreshCw size={14} className="spin"/> : <Send size={14}/>}</button></form><div className="deploy-actions"><button className="text-button preview-list-button" type="button" onClick={() => onPreview(project)}><Eye size={13}/>{copy.livePreview}</button><button className="text-button armor-button" type="button" onClick={() => onAdvisor && onAdvisor(project)}><ShieldCheck size={13}/> {copy.launchArmorShort}</button><button className="text-button deploy-button" type="button" onClick={() => setDeploymentProject(project)}><Rocket size={13}/> {document.documentElement.lang === 'es' ? 'Publicar' : 'Deploy'}</button>{project.deployedUrl && <a href={project.deployedUrl} target="_blank" rel="noreferrer">{copy.live} {project.deployedUrl.replace('https://', '')}</a>}</div><button className="optimize-button" type="button" disabled={optimizing[project.id] || !(prompts[project.id] || '').trim()} onClick={() => optimize(project.id)}><Sparkles size={13}/>{optimizing[project.id] ? copy.optimizing : copy.optimize}</button></>}{open && <div className="hub-expanded"><div className="hub-edit"><input value={edit.next ?? project.next} onChange={event => setEdits(current => ({ ...current, [project.id]: { ...edit, next: event.target.value } }))}/><input type="number" min="0" max="100" value={edit.progress ?? project.progress} onChange={event => setEdits(current => ({ ...current, [project.id]: { ...edit, progress: event.target.value } }))}/><button className="text-button" disabled={savingProjects[project.id]} onClick={() => save(project)}>{savingProjects[project.id] ? localeText('Saving…', 'Guardando…') : copy.save}</button></div><p className="eyebrow">{copy.tasksLabel}</p>{(project.tasks || []).map((task, index) => <TaskRow key={index} task={task} project={project} index={index} runs={projectRuns} onRunTask={onRunTask} onInspectRun={onInspectRun} onToggle={() => onToggleTask(project.id, index)}/>)}<TaskAddRow project={project} copy={copy} onRefresh={onRefresh} onRunTask={onRunTask}/><button className="text-button danger-button" onClick={() => remove(project)}>{copy.deleteProject}</button></div>}</article>; })}</div>{notice && <p className="run-notice">{notice}</p>}{deploymentProject && <DeploymentModal project={deploymentProject} copy={copy} onClose={() => setDeploymentProject(null)} onDeployed={onRefresh}/>}</section>;
}
function SkillHub({ copy = uiCopy }) {
  const text = {
    inspectError: localeText('Could not inspect this source.', 'No se pudo revisar esta fuente.'), localInspectError: localeText('Could not inspect this local skill.', 'No se pudo revisar esta habilidad local.'), reviewError: localeText('Could not re-evaluate this skill.', 'No se pudo volver a evaluar esta habilidad.'), deleteConfirm: localeText('Delete this local skill?', '¿Eliminar esta habilidad local?'), foundSkills: localeText('Orbit found {count} skill files in {repository}. Choose one to inspect before it is saved.', 'Orbit encontró {count} archivos de habilidades en {repository}. Elige uno para revisarlo antes de guardarlo.'), secureEyebrow: localeText('HELPER TRICKS', 'TRUCOS DEL AYUDANTE'), secureTitle: localeText('Extra instructions you checked first.', 'Instrucciones extra que tú revisaste primero.'), secureDetail: localeText('Paste a GitHub repository or a direct skill file. Nothing becomes active until you inspect and approve it.', 'Pega un repositorio de GitHub o un archivo de habilidad directo. Nada se activa hasta que lo revises y apruebes.'), officialSources: localeText('ORBIT RECOMMENDED · OFFICIAL SOURCES', 'RECOMENDADAS POR ORBIT · FUENTES OFICIALES'), installSource: localeText('Install from source, on your terms', 'Instala desde la fuente, bajo tus condiciones'), sourceDetail: localeText('These are references to their original authors—not bundled code. Orbit downloads nothing until you inspect a source, scans the complete selected package, and waits for your explicit approval.', 'Estas son referencias a sus autores originales, no código incluido. Orbit no descarga nada hasta que inspecciones una fuente, analiza el paquete completo seleccionado y espera tu aprobación explícita.'), inspectSource: localeText('Inspect from source', 'Revisar desde la fuente'), sourceCredit: localeText('Source & credit', 'Fuente y crédito'), localRecommendations: localeText('RECOMMENDED · AGENCY AGENTS ON THIS MAC', 'RECOMENDADAS · AGENCY AGENTS EN ESTA MAC'), inspectLocalTitle: localeText('Ready to inspect locally', 'Listas para revisión local'), inspectLocalDetail: localeText('These capabilities are already present on your computer. Importing one opens the same security review used for GitHub skills.', 'Estas capacidades ya están en tu computadora. Importar una abre la misma revisión de seguridad usada para habilidades de GitHub.'), alreadyImported: localeText('Already imported', 'Ya importada'), inspectLabel: localeText('Inspect', 'Revisar'), browseInstalled: localeText('Browse all installed Agency skills', 'Explorar todas las habilidades instaladas de Agency'), imported: localeText('Imported', 'Importada'), importGithub: localeText('IMPORT FROM GITHUB', 'IMPORTAR DESDE GITHUB'), sourceUrl: localeText('Repository or skill file URL', 'URL del repositorio o archivo de habilidad'), findSkills: localeText('Find and inspect skills', 'Buscar y revisar habilidades'), discovered: localeText('SKILLS DISCOVERED', 'HABILIDADES ENCONTRADAS'), choosePackage: localeText('Choose a skill package to review', 'Elige un paquete de habilidad para revisar'), choosePackageDetail: localeText('Choose its main SKILL.md once. Orbit will collect its references, scripts, assets, and adjacent files, scan the complete package, and show it before approval.', 'Elige su SKILL.md principal una vez. Orbit reunirá sus referencias, scripts, recursos y archivos adyacentes, analizará el paquete completo y lo mostrará antes de aprobarlo.'), localLibrary: localeText('LOCAL LIBRARY', 'BIBLIOTECA LOCAL'), skills: localeText('Skills', 'Habilidades'), review: localeText('SKILL REVIEW', 'REVISIÓN DE HABILIDAD'), purpose: localeText('What this skill does', 'Qué hace esta habilidad'), defaultPurpose: localeText('A reusable set of instructions for an agent.', 'Un conjunto reutilizable de instrucciones para un agente.'), community: localeText('Community skill', 'Habilidad de comunidad'), compatible: localeText('Any compatible model', 'Cualquier modelo compatible'), source: localeText('Source:', 'Fuente:'), package: localeText('Package:', 'Paquete:'), integrity: localeText('Integrity check:', 'Verificación de integridad:'), file: localeText('file', 'archivo'), inactiveWarning: localeText('This skill is inactive until you approve it. Orbit’s immutable safety rules always take priority over its instructions.', 'Esta habilidad permanece inactiva hasta que la apruebes. Las reglas de seguridad inmutables de Orbit siempre tienen prioridad sobre sus instrucciones.'), reviewWarning: localeText('Things to review before approval', 'Aspectos para revisar antes de aprobar'), blockedWhy: localeText('Why Orbit blocked this skill', 'Por qué Orbit bloqueó esta habilidad'), blockedDetail: localeText('These instructions conflict with protections that cannot be overridden.', 'Estas instrucciones entran en conflicto con protecciones que no se pueden anular.'), packageContents: localeText('PACKAGE CONTENTS — REVIEW BEFORE APPROVAL', 'CONTENIDO DEL PAQUETE — REVISA ANTES DE APROBAR'), mainInstructions: localeText('Main instructions', 'Instrucciones principales'), roleInstructions: localeText('ROLE INSTRUCTIONS — READ BEFORE APPROVAL', 'INSTRUCCIONES DE ROL — LEE ANTES DE APROBAR'), deleteLocal: localeText('Delete local copy', 'Eliminar copia local'), refreshPackage: localeText('Refresh package from source', 'Actualizar paquete desde la fuente'), reassess: localeText('Re-evaluate safety analysis', 'Volver a evaluar el análisis de seguridad'), approveWarnings: localeText('Approve with warnings', 'Aprobar con advertencias')
  };
  const [skills, setSkills] = useState([]);
  const [url, setUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [catalog, setCatalog] = useState({ local: [], recommended: [], recommendedSources: [] });
  const reviewRef = useDialogFocus(() => setSelected(null), Boolean(selected));
  const [reviewBusy, setReviewBusy] = useState(false);
  const reviewBusyRef = useRef(false);
  const load = async () => { const response = await fetch('/api/skills'); if (response.ok) setSkills(await response.json()); };
  const loadCatalog = async () => { const response = await fetch('/api/skills/catalog'); if (response.ok) setCatalog(await response.json()); };
  useEffect(() => { load(); loadCatalog(); }, []);
  const inspect = async (event, sourceUrl = url) => {
    event?.preventDefault();
    setNotice('');
    try {
    const response = await fetch('/api/skills/inspect-github', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: sourceUrl }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) { setNotice(body.error || text.inspectError); return; }
    if (body.requiresSelection) {
      setCandidates(body.candidates || []);
      setNotice(text.foundSkills.replace('{count}', body.candidates?.length || 0).replace('{repository}', body.repository));
      return;
    }
    setCandidates([]); setUrl(''); setSelected(body.skill); load();
    } catch (error) { setNotice(error.message || text.inspectError); }
  };
  const inspectLocal = async sourceId => {
    setNotice('');
    try {
    const response = await fetch('/api/skills/inspect-local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceId }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) { setNotice(body.error || text.localInspectError); return; }
    setSelected(body.skill); load(); loadCatalog();
    } catch (error) { setNotice(error.message || text.localInspectError); }
  };
  const detail = async id => {
    setNotice('');
    try { const response = await fetch(`/api/skills/${id}`); const body = await response.json(); if (!response.ok) throw new Error(body.error || text.inspectError); setSelected(body); }
    catch (error) { setNotice(error.message); }
  };
  const reviewAction = async (id, action) => {
    if (reviewBusyRef.current) return;
    if (action === 'delete' && !window.confirm(text.deleteConfirm)) return;
    reviewBusyRef.current = true; setReviewBusy(true); setNotice('');
    try {
      const response = await fetch(`/api/skills/${id}${action === 'delete' ? '' : `/${action}`}`, { method: action === 'delete' ? 'DELETE' : 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || text.reviewError);
      setSelected(action === 'review' ? body.skill : null); await load(); await loadCatalog();
    } catch (error) { setNotice(error.message || text.reviewError); }
    finally { reviewBusyRef.current = false; setReviewBusy(false); }
  };
  const approve = () => reviewAction(selected.id, 'approve');
  const reassess = () => reviewAction(selected.id, 'review');
  const remove = id => reviewAction(id, 'delete');
  const status = skill => skill.status === 'approved' ? copy.approved : skill.status === 'blocked' ? copy.blocked : copy.pending;
  const riskExplanation = flag => ({
    'environment variables or credentials': localeText('It mentions configuration through environment variables or credentials. Orbit will never reveal or insert your keys.', 'Menciona configuración mediante variables de entorno o credenciales. Orbit nunca revelará ni insertará tus claves.'),
    'secret or token extraction': localeText('It refers to API keys or tokens. Do not approve it if it asks to print, send, or copy a real secret.', 'Se refiere a claves API o tokens. No la apruebes si pide imprimir, enviar o copiar un secreto real.'),
    'opaque remote script execution': localeText('It suggests downloading and running an installer command. Review the command and prefer the documented package installer when available.', 'Sugiere descargar y ejecutar un comando instalador. Revisa el comando y prefiere el instalador documentado cuando exista.'),
    'instruction override': localeText('It tries to override Orbit’s safety rules. This cannot be enabled.', 'Intenta anular las reglas de seguridad de Orbit. No se puede habilitar.'),
    'privilege escalation': localeText('It asks for administrator-level permissions. This cannot be enabled.', 'Pide permisos de administrador. No se puede habilitar.'),
    'destructive shell command': localeText('It includes a command that could delete or damage data. This cannot be enabled.', 'Incluye un comando que podría eliminar o dañar datos. No se puede habilitar.'),
    'forced git history rewrite': localeText('It can rewrite shared Git history. This cannot be enabled.', 'Puede reescribir el historial compartido de Git. No se puede habilitar.')
  }[flag] || localeText('Orbit detected a security-sensitive instruction that needs your review.', 'Orbit detectó una instrucción sensible de seguridad que necesita tu revisión.'));
  return <section className="agent-console">
    <div className="agent-intro"><div><p className="eyebrow">{text.secureEyebrow}</p><h2>{text.secureTitle}</h2><p>{text.secureDetail}</p></div></div>
    {catalog.recommendedSources?.length > 0 && <section className="panel recommended-skills-registry"><p className="eyebrow">{text.officialSources}</p><h2>{text.installSource}</h2><p className="empty-copy">{text.sourceDetail}</p><div className="recommended-skill-grid">{catalog.recommendedSources.map(skill => <article key={skill.id}><div className="recommended-skill-meta"><span>{skill.category}</span><small>{skill.author} · {skill.license}</small></div><h3>{skill.name}</h3><p>{skill.description}</p><div className="recommended-skill-actions"><button className="text-button" type="button" onClick={() => inspect(null, skill.sourceUrl)}>{text.inspectSource}</button><a href={skill.learnMore} target="_blank" rel="noreferrer">{text.sourceCredit} <ArrowUpRight size={13}/></a></div></article>)}</div></section>}
    {catalog.recommended?.length > 0 && <section className="panel local-skills-catalog"><p className="eyebrow">{text.localRecommendations}</p><h2>{text.inspectLocalTitle}</h2><p className="empty-copy">{text.inspectLocalDetail}</p><div className="local-skill-grid">{catalog.recommended.map(skill => <article key={skill.sourceId}><div><strong>{skill.name}</strong><p>{skill.description}</p><small>{skill.path}</small></div><button className="text-button" type="button" disabled={skill.imported} onClick={() => inspectLocal(skill.sourceId)}>{skill.imported ? text.alreadyImported : text.inspectLabel}</button></article>)}</div><details><summary>{text.browseInstalled} ({catalog.local?.length || 0})</summary><div className="local-skill-list">{catalog.local.filter(skill => !skill.recommended).map(skill => <button key={skill.sourceId} type="button" disabled={skill.imported} onClick={() => inspectLocal(skill.sourceId)}><span>{skill.name}<small>{skill.description}</small></span><em>{skill.imported ? text.imported : text.inspectLabel}</em></button>)}</div></details></section>}
    <form className="panel run-form" onSubmit={inspect}><p className="eyebrow">{text.importGithub}</p><label>{text.sourceUrl}<input value={url} onChange={event => setUrl(event.target.value)} placeholder="https://github.com/usestrix/strix" required/></label><button className="new-button">{text.findSkills}</button>{notice && <p className="run-notice">{notice}</p>}</form>
    {candidates.length > 0 && <section className="panel skill-discovery"><p className="eyebrow">{text.discovered}</p><h2>{text.choosePackage}</h2><p className="empty-copy">{text.choosePackageDetail}</p><div>{candidates.map(candidate => <button key={candidate.url} type="button" onClick={() => inspect(null, candidate.url)}><span>{candidate.path}</span><ChevronRight size={15}/></button>)}</div></section>}
    <section className="section-heading"><div><p className="eyebrow">{text.localLibrary}</p><h2>{text.skills} ({skills.length})</h2></div></section>
    <section className="project-grid">{skills.map(skill => <article className="panel" key={skill.id}><span className={`status skill-status ${skill.status}`}>{status(skill)}</span><h3>{skill.name}</h3><p className="empty-copy">{skill.description}</p><small>SHA {skill.contentHash?.slice(0, 12)} · {skill.preferredModel}</small><div className="connection-actions"><button className="text-button" onClick={() => detail(skill.id)}>{copy.inspect}</button><button className="text-button danger-button" onClick={() => remove(skill.id)}>{copy.delete}</button></div></article>)}</section>
    {selected && <div className="modal-backdrop"><section ref={reviewRef} className="modal skill-review-modal" role="dialog" aria-modal="true" aria-label={selected.name}><button className="close" onClick={() => setSelected(null)} aria-label={localeText('Close skill review', 'Cerrar revisión')}><X size={18}/></button>{notice && <p className="run-notice" role="alert">{notice}</p>}<p className="eyebrow">{text.review}</p><h2>{selected.name}</h2><section className="skill-purpose"><strong>{text.purpose}</strong><p>{selected.description || text.defaultPurpose}</p><small>{selected.category || text.community} · {selected.preferredModel || text.compatible}</small></section><p className="empty-copy">{text.source} {selected.sourceUrl}<br/>{text.package} {selected.bundleSize || 1} {text.file}{(selected.bundleSize || 1) === 1 ? '' : 's'} · {text.integrity} {selected.contentHash?.slice(0, 16)}…</p><p className="audit-warning">{text.inactiveWarning}</p>{selected.warningFlags?.length > 0 && <section className="skill-warning"><strong>{text.reviewWarning}</strong><ul>{selected.warningFlags.map(flag => <li key={flag}><b>{flag}</b><span>{riskExplanation(flag)}</span></li>)}</ul></section>}{selected.status === 'blocked' && <section className="skill-blocked"><strong>{text.blockedWhy}</strong><p>{text.blockedDetail}</p><ul>{(selected.blockingFlags?.length ? selected.blockingFlags : selected.riskFlags || []).map(flag => <li key={flag}><b>{flag}</b><span>{riskExplanation(flag)}</span></li>)}</ul></section>}<p className="eyebrow">{text.packageContents}</p>{selected.bundleFiles?.length > 1 && <div className="skill-bundle-files">{selected.bundleFiles.map(file => <details key={file.path} open={file.main}><summary>{file.path}{file.main && <em>{text.mainInstructions}</em>}</summary>{file.encoding === 'base64' ? <p className="empty-copy">{localeText(`Binary asset · ${file.byteSize || 'unknown'} bytes · included in the native skill package`, `Recurso binario · ${file.byteSize || 'desconocido'} bytes · incluido en el paquete nativo`)}</p> : <pre>{file.content}</pre>}</details>)}</div>}<p className="eyebrow">{text.roleInstructions}</p><pre className="skill-prompt-preview">{selected.systemPrompt}</pre><div className="connection-actions"><button className="text-button danger-button" disabled={reviewBusy} onClick={() => remove(selected.id)}>{text.deleteLocal}</button>{selected.status === 'blocked' && <button className="text-button" disabled={reviewBusy} onClick={reassess}>{text.reassess}</button>}{selected.status === 'pending_review' && <button className="new-button" disabled={reviewBusy} onClick={approve}>{selected.warningFlags?.length ? text.approveWarnings : copy.approve} <Check size={15}/></button>}</div></section></div>}
  </section>;
}

function ProjectCard({project, copy, onSelect}) { return <button className={`project-card ${project.color}`} onClick={() => onSelect(project)}><div className="card-top"><span className="status">{project.status}</span><MoreHorizontal size={18}/></div><div className="project-main"><p>{project.kind}</p><h3>{project.name}</h3><span className="next">{project.next}</span></div><div className="progress-info"><div><span>{copy.progressLabel}</span><b>{project.progress}%</b></div><div className="progress"><i style={{width: `${project.progress}%`}}/></div></div><div className="card-foot"><div className="avatar small">{project.owner}</div><span>{formatLastUpdated(project.lastUpdatedAt)}</span><ArrowUpRight size={17}/></div></button> }






function LegacyTasksPage({ projects, runs, copy, onToggleTask, onRunTask, onInspectRun, onRefresh }) {
  const [filter, setFilter] = useState('pending');
  const [selectedProject, setSelectedProject] = useState('all');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickProjectId, setQuickProjectId] = useState(projects[0]?.id || '');
  const [suggesting, setSuggesting] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [notice, setNotice] = useState('');
  const suggestionRequest = useRef(0);
  const suggestionProject = useRef('');
  const suggestionProjectId = quickProjectId || projects[0]?.id || '';
  suggestionProject.current = suggestionProjectId;
  useEffect(() => {
    suggestionRequest.current += 1;
    setSuggestions([]);
    setSuggesting(false);
    return () => { suggestionRequest.current += 1; };
  }, [suggestionProjectId]);

  const allTasks = useMemo(() => {
    return projects.flatMap(project =>
      (project.tasks || []).map((task, index) => ({
        project,
        task,
        index,
        title: Array.isArray(task) ? task[0] : task?.title || '',
        due: Array.isArray(task) ? task[1] : task?.due || '',
        completed: Boolean(Array.isArray(task) ? task[2] : task?.completed)
      }))
    );
  }, [projects]);

  const filteredTasks = useMemo(() => {
    return allTasks.filter(item => {
      if (selectedProject !== 'all' && item.project.id !== selectedProject) return false;
      if (filter === 'pending') return !item.completed;
      if (filter === 'completed') return item.completed;
      return true;
    });
  }, [allTasks, filter, selectedProject]);

  const pendingCount = allTasks.filter(t => !t.completed).length;
  const completedCount = allTasks.filter(t => t.completed).length;

  const handleQuickAdd = async (taskTitle = quickTitle, taskDue = 'Next sprint', desc, purp, requestedProjectId) => {
    const trimmed = (taskTitle || '').trim();
    const targetId = requestedProjectId || quickProjectId || projects[0]?.id;
    if (!trimmed || !targetId) return false;
    try {
      const res = await fetch(`/api/projects/${targetId}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed, due: taskDue, description: desc, purpose: purp })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || localeText('Could not add this task.', 'No se pudo agregar esta tarea.'));
      if (res.ok) {
        if (suggestionProject.current === targetId) {
          setQuickTitle(current => current.trim() === trimmed ? '' : current);
          setNotice(copy.taskAddedSuccess || 'Task added.');
        }
        setSuggestions(cur => cur.filter(s => s.projectId !== targetId || s.title !== taskTitle));
        onRefresh?.();
        return true;
      }
    } catch (error) { setNotice(error.message); return false; }
  };

  const handleSuggest = async () => {
    const targetId = quickProjectId || projects[0]?.id;
    if (!targetId) return;
    const requestId = ++suggestionRequest.current;
    setSuggesting(true);
    setNotice('');
    try {
      const res = await fetch(`/api/projects/${targetId}/tasks/suggest`, { method: 'POST' });
      const data = await res.json();
      if (suggestionRequest.current !== requestId || suggestionProject.current !== targetId) return;
      if (!res.ok) throw new Error(data.error || localeText('Could not suggest tasks.', 'No se pudieron sugerir tareas.'));
      if (data.ok && Array.isArray(data.suggestions)) {
        setSuggestions(data.suggestions.map(suggestion => ({ ...suggestion, projectId: targetId })));
      }
    } catch (error) { if (suggestionRequest.current === requestId) setNotice(error.message); }
    finally {
      if (suggestionRequest.current === requestId) setSuggesting(false);
    }
  };

  return (
    <section className="panel task-page-full">
      <div className="task-page-header">
        <div>
          <p className="eyebrow">{copy.tasks}</p>
          <h2>{copy.needsProgress} ({pendingCount})</h2>
        </div>
        <div className="task-filter-chips">
          <button
            type="button"
            className={`filter-chip ${filter === 'pending' ? 'active' : ''}`}
            onClick={() => setFilter('pending')}
          >
            {copy.filterPending} ({pendingCount})
          </button>
          <button
            type="button"
            className={`filter-chip ${filter === 'all' ? 'active' : ''}`}
            onClick={() => setFilter('all')}
          >
            {copy.filterAll} ({allTasks.length})
          </button>
          <button
            type="button"
            className={`filter-chip ${filter === 'completed' ? 'active' : ''}`}
            onClick={() => setFilter('completed')}
          >
            {copy.filterCompleted} ({completedCount})
          </button>
          <select
            value={selectedProject}
            onChange={e => setSelectedProject(e.target.value)}
            className="task-project-select"
          >
            <option value="all">{copy.allProjectsFilter}</option>
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="task-quick-add-bar">
        <select
          value={quickProjectId || projects[0]?.id}
          onChange={e => setQuickProjectId(e.target.value)}
          className="task-project-select"
          style={{ width: 'auto', minWidth: 140 }}
        >
          {projects.map(p => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <input
          type="text"
          value={quickTitle}
          onChange={e => setQuickTitle(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleQuickAdd(); }}
          placeholder={copy.taskPlaceholder || 'Escribe una nueva tarea...'}
        />
        <button
          type="button"
          className="new-button"
          disabled={!quickTitle.trim()}
          onClick={() => handleQuickAdd()}
        >
          <Plus size={14}/> {copy.addTask}
        </button>
        <button
          type="button"
          className="task-suggest-btn"
          disabled={suggesting}
          onClick={handleSuggest}
        >
          <Sparkles size={14}/> {suggesting ? copy.suggestingTasks : copy.suggestTasks}
        </button>
      </div>

      {notice && <p className="task-add-notice">{notice}</p>}

      {suggestions.length > 0 && (
        <div className="task-suggestions-list" style={{ margin: '14px 0' }}>
          <p className="eyebrow" style={{ margin: '4px 0 8px' }}>{copy.suggestTasks}</p>
          {suggestions.map((s, idx) => {
            const targetP = projects.find(p => p.id === s.projectId);
            return (
              <div className="task-suggestion-card" key={idx}>
                <div>
                  <strong>{s.title}</strong>
                  <small>{s.description || s.purpose}</small>
                </div>
                <div className="task-suggestion-actions">
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => handleQuickAdd(s.title, s.due, s.description, s.purpose, s.projectId)}
                  >
                    <Plus size={12}/> {copy.addTask}
                  </button>
                  <button
                    type="button"
                    className="new-button"
                    style={{ height: 28, fontSize: 11, padding: '0 8px' }}
                    onClick={async () => {
                      const added = await handleQuickAdd(s.title, s.due, s.description, s.purpose, s.projectId);
                      if (added && targetP) {
                        onRunTask?.(targetP, [s.title, s.due, false], (targetP.tasks || []).length);
                      }
                    }}
                  >
                    <Play size={10} fill="currentColor"/> {copy.runTaskShort}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="task-list-container">
        {filteredTasks.length ? (
          filteredTasks.map(({ project, task, index }) => (
            <TaskRow
              key={`${project.id}-${index}`}
              task={task}
              project={project}
              index={index}
              runs={runs}
              onRunTask={onRunTask}
              onInspectRun={onInspectRun}
              onToggle={() => onToggleTask(project.id, index)}
            />
          ))
        ) : (
          <div className="inbox-empty" style={{ minHeight: 200, margin: '20px 0' }}>
            <div style={{ width: 40, height: 40, fontSize: 18 }}>✓</div>
            <h3>{filter === 'completed' ? localeText('No completed tasks yet', 'Aún no hay tareas completadas') : copy.allTasksResolved}</h3>
            <p>{filter === 'completed' ? localeText('Tasks completed by you or merged agents will appear here.', 'Las tareas completadas por ti o fusionadas por agentes aparecerán aquí.') : copy.allTasksResolvedDetail}</p>
          </div>
        )}
      </div>
    </section>
  );
}





function LegacyProjectModal({ project, runs, copy, onPreview, onLogo, onBrain, onAdvisor, onClose, onToggle, onRunTask, onInspectRun, onRefresh }) {
  const dialogRef = useDialogFocus(onClose);
  const [brief, setBrief] = useState(null);
  const [simulating, setSimulating] = useState(false);
  const [simulatedFeedback, setSimulatedFeedback] = useState([]);
  const [customTaskOpen, setCustomTaskOpen] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [startingCustomTask, setStartingCustomTask] = useState(false);
  const [customTaskNotice, setCustomTaskNotice] = useState('');
  const history = runs.filter(run => run.projectId === project.id).slice(0, 8);
  const liveProjectRuns = runs.filter(run => run.projectId === project.id && ['queued', 'running', 'awaiting_input', 'repairing'].includes(run.status));
  useEffect(() => {
    fetch(`/api/projects/${project.id}/summary-brief`)
      .then(r => r.ok ? r.json() : null)
      .then(setBrief)
      .catch(() => {});
  }, [project.id]);
  return (
    <div className="modal-backdrop">
      <section ref={dialogRef} className={`modal detail-modal project-history ${project.color}`} role="dialog" aria-modal="true" aria-label={project.name}>
        <button className="close" onClick={onClose} aria-label={localeText('Close project details', 'Cerrar detalles del proyecto')}><X size={18}/></button>
        <span className="status">{project.status}</span>
        <p className="eyebrow">{project.kind}</p>
        <h2>{project.name}</h2>
        <small style={{ color: '#667085', fontSize: 11, marginBottom: 8, display: 'block' }}>{formatLastUpdated(project.lastUpdatedAt)}</small>
        <div className="modal-progress">
          <span>{copy.overallProgress}</span>
          <b>{project.progress}%</b>
          <div className="progress"><i style={{width:`${project.progress}%`}}/></div>
        </div>
        <div style={{ background: '#f5faf7', border: '1px solid #d4e8dd', borderRadius: 12, padding: 14, margin: '16px 0' }}>
          <p className="eyebrow" style={{ color: '#2b634b', margin: '0 0 4px' }}>{copy.whatIsProject}</p>
          <p className="empty-copy" style={{ margin: '0 0 10px' }}>{brief?.description || project.summary || copy.projectWorkspace}</p>
          <p className="eyebrow" style={{ color: '#2b634b', margin: '0 0 8px' }}>{copy.whereAreWe}</p>
          <div style={{ marginBottom: 10 }}>
            <strong style={{ fontSize: 11, color: '#1b4332', display: 'inline-flex', alignItems: 'center', gap: 4 }}><CheckCircle2 size={12}/> {copy.whatCompleted}</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 11, color: '#2d6a4f', lineHeight: 1.5 }}>
              {(brief?.completed || []).map((item, idx) => <li key={idx}>{item}</li>)}
            </ul>
          </div>
          <div>
            <strong style={{ fontSize: 11, color: '#854d0e', display: 'inline-flex', alignItems: 'center', gap: 4 }}><Clock size={12}/> {copy.whatPending}</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 11, color: '#713f12', lineHeight: 1.5 }}>
              {(brief?.pending || []).map((item, idx) => <li key={idx}>{item}</li>)}
            </ul>
          </div>
          {brief?.lastAgent && (
            <p style={{ margin: '10px 0 0', fontSize: 10, color: '#55655e', borderTop: '1px solid #e0ece4', paddingTop: 6, fontStyle: 'italic' }}>
              {brief.lastAgent}
            </p>
          )}
        </div>
        <div className="next-step-card">
          <p className="eyebrow">{copy.nextStepRec}</p>
          <strong>{brief?.nextStep?.title || project.next}</strong>
          <p>{brief?.nextStep?.explanation || copy.nextStepDescription}</p>
          <button className="new-button" onClick={async () => {
            if (onRunTask) {
              onClose();
              onRunTask(project, brief?.nextStep?.title || project.next, undefined, brief?.nextStep?.prompt || `Advance on: ${project.next}`);
              return;
            }
            const response = await fetch('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: project.id, provider: 'auto', prompt: brief?.nextStep?.prompt || `Advance on: ${project.next}` }) });
            if (response.ok) { alert(`🚀 ${copy.agentStarted}`); onClose(); } else { const error = await response.json(); alert(`${copy.errorPrefix} ${error.error}`); }
          }}><Sparkles size={14}/>{copy.startStepBtn}</button>
        </div>
        <div className="project-creative-actions">
          <button className="new-button" type="button" onClick={() => setCustomTaskOpen(open => !open)}><Sparkles size={14}/>{localeText('Start a new agent task', 'Iniciar nueva tarea con agente')}</button>
          <button className="brain-launch" type="button" onClick={() => onBrain(project)}><Brain size={15}/>{copy.brain}</button>
          <button className="armor-launch" type="button" onClick={() => onAdvisor && onAdvisor(project)}><ShieldCheck size={15}/>{copy.launchArmorShort}</button>
          {project.mode === 'connected' && <button className="preview-launch" type="button" onClick={() => onPreview(project)}><Eye size={15}/>{copy.livePreview}</button>}
          <button className="logo-launch" type="button" onClick={() => onLogo(project)}><Sparkles size={14}/>{copy.createLogo}</button>
          <button className="text-button" type="button" style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '0 12px', height: 38, fontSize: 12, fontWeight: 700 }} onClick={async () => {
            setSimulating(true);
            try {
              const res = await fetch(`/api/projects/${project.id}/simulate-users`, { method: 'POST' });
              const data = await res.json();
              if (res.ok) setSimulatedFeedback(data.feedback);
            } catch {} finally { setSimulating(false); }
          }}>
            <FlaskConical size={14}/> {simulating ? copy.simulatingUsers : copy.simulateUsers}
          </button>
        </div>
        {liveProjectRuns.length > 0 && <section className="project-live-agents">
          <div className="project-live-agents-heading"><span className="pulse-dot"/><div><p className="eyebrow">{localeText('LIVE AGENTS', 'AGENTES EN VIVO')}</p><strong>{localeText('Work is happening in this project now', 'Hay trabajo en curso en este proyecto')}</strong></div></div>
          {liveProjectRuns.map(run => <button type="button" className="project-live-agent" key={run.id} onClick={() => onInspectRun(run)}>
            <span className={`run-status ${run.status}`}/><span><strong>{providerName(run.provider)}</strong><small>{run.prompt}</small></span><Activity size={15}/>
          </button>)}
        </section>}
        {customTaskOpen && <form className="project-custom-task" onSubmit={async event => {
          event.preventDefault();
          if (!customPrompt.trim()) return;
          if (onRunTask) {
            onClose();
            onRunTask(project, customPrompt.trim().slice(0, 40), undefined, customPrompt.trim());
            return;
          }
          setStartingCustomTask(true);
          setCustomTaskNotice('');
          try {
            const response = await fetch('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: project.id, provider: 'auto', prompt: customPrompt.trim() }) });
            const body = await response.json();
            if (!response.ok) throw new Error(body.error || localeText('Could not start the agent.', 'No se pudo iniciar el agente.'));
            setCustomPrompt('');
            setCustomTaskNotice(localeText('✓ Agent started in an isolated workspace. Review the result before merging.', '✓ Agente iniciado en un espacio aislado. Revisa el resultado antes de fusionarlo.'));
          } catch (error) { setCustomTaskNotice(error.message); } finally { setStartingCustomTask(false); }
        }}><label>{localeText('What would you like the agent to do?', '¿Qué quieres que haga el agente?')}<textarea autoFocus value={customPrompt} onChange={event => setCustomPrompt(event.target.value)} placeholder={localeText('Describe a new task for this project…', 'Describe una nueva tarea para este proyecto…')} rows={3}/></label><button className="new-button" disabled={startingCustomTask || !customPrompt.trim()} type="submit"><Send size={14}/>{startingCustomTask ? localeText('Starting agent…', 'Iniciando agente…') : localeText('Configure in Agent Console', 'Configurar en Consola de Agentes')}</button>{customTaskNotice && <p className="run-notice">{customTaskNotice}</p>}</form>}

        {simulatedFeedback.length > 0 && (
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 14, padding: 14, margin: '14px 0' }}>
            <p className="eyebrow" style={{ color: '#0f172a', margin: '0 0 10px' }}>{copy.simulatedFeedback}</p>
            <div style={{ display: 'grid', gap: 8 }}>
              {simulatedFeedback.map((item, idx) => (
                <div key={idx} style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 10, padding: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <strong style={{ fontSize: 12 }}>{item.persona}</strong>
                    <span style={{ font: "10px 'DM Mono'", background: item.score >= 8 ? '#dcfce7' : item.score >= 6 ? '#fef9c3' : '#fee2e2', color: item.score >= 8 ? '#166534' : item.score >= 6 ? '#854d0e' : '#991b1b', padding: '2px 6px', borderRadius: 99 }}>
                      {item.score}/10 · {item.sentiment}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: 11, color: '#475569', lineHeight: 1.5 }}>{item.feedback}</p>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="modal-tasks">
          <p className="eyebrow">{copy.projectTasks}</p>
          {(project.tasks || []).map((task, index) => (
            <TaskRow
              key={index}
              task={task}
              project={project}
              index={index}
              runs={runs}
              onRunTask={onRunTask}
              onInspectRun={onInspectRun}
              onToggle={() => onToggle(project.id, index)}
            />
          ))}
          <TaskAddRow project={project} copy={copy} onRefresh={onRefresh} onRunTask={onRunTask}/>
        </div>
        <div className="project-activity">
          <p className="eyebrow">{copy.orbitHistory}</p>
          {history.length ? history.map(run => (
            <div className="history-item" key={run.id}>
              <span className={`run-status ${run.status}`}/>
              <div>
                <strong>{run.prompt}</strong>
                <small>{run.provider} · {run.status === 'awaiting_review' ? copy.awaitingReview : run.status} · {formatLastUpdated(run.createdAt || run.finishedAt)}{run.changedFiles?.length ? ` · ${run.changedFiles.join(', ')}` : ''}</small>
              </div>
            </div>
          )) : <p className="empty-copy">{copy.noAgentWork}</p>}
        </div>
        <div className="project-activity">
          <p className="eyebrow">{copy.importedHistory}</p>
          <ProjectGitHistory project={project} copy={copy}/>
        </div>
      </section>
    </div>
  );
}















function RunModelSelect({ provider, providers, value, onChange, label = 'Exact model' }) {
  const [catalog, setCatalog] = useState(null);
  const [custom, setCustom] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const loadModels = async (force = false) => {
    const token = ++generation.current;
    setLoading(true); setError('');
    try {
      const response = await fetch(`/api/models${force ? '?refresh=true' : ''}`);
      if (!response.ok) throw new Error('Model refresh unavailable. You can enter an exact model ID.');
      const body = await response.json();
      if (token === generation.current) setCatalog(body.providers?.find(item => item.id === provider) || null);
    } catch (failure) { if (token === generation.current) setError(failure.message); }
    finally { if (token === generation.current) setLoading(false); }
  };
  useEffect(() => {
    setCatalog(null); setCustom(false);
    if (provider && provider !== 'auto') void loadModels();
    return () => { generation.current++; };
  }, [provider]);
  const selected = catalog || providers.find(item => item.id === provider);
  if (!provider || provider === 'auto') return <label className="run-model-select run-model-select-disabled">Exact model for this run
    <select value="auto" disabled aria-label="Choose a provider before choosing a model">
      <option>Choose a provider first</option>
    </select>
    <small>Automatic routing chooses both the provider and its model.</small>
  </label>;
  const models = selected?.models || [];
  const customValue = value && value !== 'auto' && !models.some(item => item.id === value);
  return <label className="run-model-select">{label}
    <select value={value || 'auto'} onChange={event => { if (event.target.value === '__custom__') setCustom(true); else { setCustom(false); onChange(event.target.value); } }}>
      <option value="auto">Orbit default · {selected?.activeModel || 'automatic'}</option>
      {models.map(model => <option key={model.id} value={model.id}>{model.label || model.id}</option>)}
      {customValue && <option value={value}>{value} · custom</option>}
      <option value="__custom__">Enter another model ID…</option>
    </select>
    {(custom || customValue) && <input aria-label="Custom model ID" placeholder="Exact model ID from your provider" value={customValue ? value : ''} onChange={event => onChange(event.target.value)} />}
    <span className="model-catalog-meta"><small>{selected?.modelSource === 'provider' ? 'Live provider catalog' : selected?.modelSource === 'installed' ? 'Installed models' : selected?.modelSource === 'cli-cache' ? 'Codex CLI catalog' : 'Suggested IDs / CLI aliases · access checked when run starts'}</small><button type="button" className="text-button" disabled={loading} onClick={() => loadModels(true)}>{loading ? 'Refreshing…' : 'Refresh models'}</button></span>
    {(error || selected?.modelCatalogError) && <small role="status">{error || selected.modelCatalogError}</small>}
  </label>;
}

function ModelRecommendation({ prompt, provider, model, providers, onSelect }) {
  const chosen = providers.find(item => item.id === provider);
  const advice = modelAdvice(prompt, provider, model === 'auto' ? chosen?.activeModel || '' : model, providers);
  const suggested = advice.recommendation;
  return <aside className="model-recommendation" aria-label="Model recommendation"><strong>Model guidance · optional</strong><p>{advice.message}</p>{suggested && (suggested.provider !== provider || suggested.model !== model) && <button type="button" className="text-button" onClick={() => onSelect(suggested.provider, suggested.model)}>Use {suggested.provider} · {suggested.model}</button>}<small>You can keep your selection. Guidance is a heuristic, not a benchmark.</small></aside>;
}


function AgentConsole({ projects, providers, runs, copy, refresh, initialRunId, onInitialRunHandled, initialConfig, onPrefillHandled, onOpenPackages = null }) {
  const [savedComposer] = useState(() => { try { return JSON.parse(sessionStorage.getItem('orbit-agent-composer') || '{}'); } catch { return {}; } });
  const [projectId, setProjectId] = useState(savedComposer.projectId || projects[0]?.id || '');
  const [provider, setProvider] = useState(savedComposer.provider || 'auto');
  const [model, setModel] = useState(savedComposer.model || 'auto');
  const [localAction, setLocalAction] = useState(savedComposer.localAction || 'code');
  const [prompt, setPrompt] = useState(savedComposer.prompt || '');
  const promptRef = useRef(null);
  const [submitting, setSubmitting] = useState(false);
  const activeRunIdRef = useRef(null);
  const [notice, setNotice] = useState('');



  const [activeRunId, setActiveRunId] = useState(null);
  const [activeRun, setActiveRun] = useState(null);
  const [runMode, setRunMode] = useState(savedComposer.runMode || 'direct');
  const [parallelMode, setParallelMode] = useState(false);
  const [plannerProvider, setPlannerProvider] = useState(savedComposer.plannerProvider || 'auto');
  const [coderProvider, setCoderProvider] = useState(savedComposer.coderProvider || 'auto');
  const [plannerModel, setPlannerModel] = useState(savedComposer.plannerModel || 'auto');
  const [coderModel, setCoderModel] = useState(savedComposer.coderModel || 'auto');
  const [selectedProviders, setSelectedProviders] = useState(savedComposer.selectedProviders || []);
  const [selectedProviderModels, setSelectedProviderModels] = useState(savedComposer.selectedProviderModels || {});
  const [comparisonSlots, setComparisonSlots] = useState(savedComposer.comparisonSlots || [{ provider: '', model: 'auto' }, { provider: '', model: 'auto' }]);
  useEffect(() => {
    const available = providers.filter(item => item.available);
    if (available.length) setComparisonSlots(current => current.some(slot => !slot.provider) ? current.map((slot, index) => slot.provider ? slot : { provider: available[index % available.length].id, model: 'auto' }) : current);
  }, [providers]);
  const [activeGroupId, setActiveGroupId] = useState(null);
  const [skills, setSkills] = useState([]);
  const [skillId, setSkillId] = useState(savedComposer.skillId || '');
  const [skillsLoaded, setSkillsLoaded] = useState(false);
  const [skillError, setSkillError] = useState('');
  const [skillFetchVersion, setSkillFetchVersion] = useState(0);
  const activeSkill = skills.find(skill => skill.id === skillId);
  const [optimizing, setOptimizing] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [taskMetadata, setTaskMetadata] = useState(savedComposer.taskMetadata || null);
  const composerRevision = useRef(0);
  useEffect(() => {
    // A revision also detects editing away and back to the same text.
    composerRevision.current++;
    try { sessionStorage.setItem('orbit-agent-composer', JSON.stringify({ projectId, provider, model, localAction, prompt, taskMetadata, runMode, plannerProvider, coderProvider, plannerModel, coderModel, selectedProviders, selectedProviderModels, comparisonSlots, skillId })); } catch {}
  }, [projectId, provider, model, localAction, prompt, taskMetadata, runMode, plannerProvider, coderProvider, plannerModel, coderModel, selectedProviders, selectedProviderModels, comparisonSlots, skillId]);
  useEffect(() => {
    if (projects.length && !projects.some(project => project.id === projectId)) setProjectId(projects[0].id);
  }, [projects, projectId]);
  const { isListening, toggleListening } = useVoiceInput(transcript => {
    setPrompt(current => (current ? `${current} ${transcript}` : transcript));
  });
  const [collisionData, setCollisionData] = useState(null);
  const clearHistory = async () => {
    const terminalRuns = runs.filter(run => ['completed', 'failed', 'cancelled', 'discarded', 'merged'].includes(run.status));
    if (!terminalRuns.length) { setNotice(localeText('There is no completed or failed activity to clear.', 'No hay actividad completada o fallida para limpiar.')); return; }
    if (!window.confirm(localeText(`Clear ${terminalRuns.length} completed or failed Orbit activity record${terminalRuns.length === 1 ? '' : 's'}? Active agents, review items, projects, and repositories will stay untouched.`, `¿Limpiar ${terminalRuns.length} registro${terminalRuns.length === 1 ? '' : 's'} de actividad completada o fallida? Los agentes activos, elementos por revisar, proyectos y repositorios no se tocarán.`))) return;
    setClearingHistory(true);
    try {
      const response = await fetch('/api/runs/clear-history', { method: 'POST' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || localeText('Could not clear activity history.', 'No se pudo limpiar el historial de actividad.'));
      setNotice(body.message);
      refresh();
    } catch (error) { setNotice(error.message); } finally { setClearingHistory(false); }
  };
  const optimizePrompt = async () => {
    if (!prompt.trim() || optimizing) return;
    const revision = composerRevision.current;
    setOptimizing(true); setNotice(copy.optimizing);
    try {
      const response = await fetch('/api/prompts/optimize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, prompt }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error || copy.optimizeError);
      if (composerRevision.current === revision) {
        setPrompt(body.optimized); setNotice(`${body.notice} Estimated savings: ~${body.tokenSavingsEstimate} tokens.`);
      } else setNotice(localeText('Your newer draft was kept. Optimize again to update it.', 'Se conservó tu borrador más reciente. Optimízalo de nuevo para actualizarlo.'));
    } catch (error) { setNotice(error.message); } finally { setOptimizing(false); }
  };
  const submit = async event => {
    event.preventDefault();
    if (submitting || !prompt.trim() || !projectId || (skillId && !skillsLoaded)) return;
    const revision = composerRevision.current;
    setSubmitting(true); setNotice('');
    try {
      let endpoint = '/api/runs';
      let payload = {
        projectId,
        prompt,
        skillId: skillId || undefined,
        ...(taskMetadata && taskMetadata.projectId === projectId
          ? { taskIndex: taskMetadata.taskIndex, taskTitle: taskMetadata.taskTitle }
          : {})
      };

      if (runMode === 'parallel') {
        endpoint = '/api/runs/parallel';
        payload = { ...payload, selections: comparisonSlots, executionMode: localAction };
      } else if (runMode === 'pipeline') {
        endpoint = '/api/runs/pipeline';
        payload = {
          ...payload,
          plannerProvider: plannerProvider === 'auto' ? undefined : plannerProvider,
          coderProvider: coderProvider === 'auto' ? undefined : coderProvider,
          plannerModel: plannerModel === 'auto' ? undefined : plannerModel,
          coderModel: coderModel === 'auto' ? undefined : coderModel
        };
      } else {
        endpoint = '/api/runs';
        payload = { ...payload, provider, model: model === 'auto' ? undefined : model, localWrite: provider === 'local' && localAction === 'code', ...(!['auto', 'codex', 'claude'].includes(provider) ? { executionMode: localAction } : {}) };
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const body = await response.json();
      if (!response.ok) {
        if (response.status === 409 && body.collisionDetected) {
          setCollisionData({ endpoint, payload, revision, activeRuns: body.activeRuns || [] });
          return;
        }
        throw new Error(body.error || copy.executionStartError);
      }
      if (composerRevision.current === revision) { setPrompt(''); setTaskMetadata(null); }
      if (runMode === 'parallel') {
        setNotice(copy.modelsParallel.replace('{count}', body.runs?.length || 2));
        if (body.groupId) setActiveGroupId(body.groupId);
      } else if (runMode === 'pipeline') {
        setNotice(copy.pipelineActive);
        if (body.id) inspectRun(body.id);
      } else {
        setNotice(copy.orbitSelected.replace('{provider}', body.provider).replace('{reason}', body.routeReason));
        if (body.id) inspectRun(body.id);
      }
      refresh();
    } catch (error) { setNotice(error.message); } finally { setSubmitting(false); }
  };
  const executeConcurrent = async () => {
    if (!collisionData || submitting) return;
    const { endpoint, payload, revision } = collisionData;
    setSubmitting(true);
    setCollisionData(null);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, allowConcurrent: true })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || copy.executionStartError);
      if (composerRevision.current === revision) { setPrompt(''); setTaskMetadata(null); }
      if (runMode === 'parallel') {
        setNotice(copy.modelsParallel.replace('{count}', body.runs?.length || 2));
        if (body.groupId) setActiveGroupId(body.groupId);
      } else if (runMode === 'pipeline') {
        setNotice(copy.pipelineActive);
        if (body.id) inspectRun(body.id);
      } else {
        setNotice(copy.orbitSelected.replace('{provider}', body.provider).replace('{reason}', body.routeReason));
        if (body.id) inspectRun(body.id);
      }
      refresh();
    } catch (error) { setNotice(error.message); } finally { setSubmitting(false); }
  };

  const inspectRun = id => {
    activeRunIdRef.current = id;
    setActiveRun(null);
    setActiveRunId(id);
  };
  useEffect(() => {
    if (!initialRunId) return;
    inspectRun(initialRunId);
    onInitialRunHandled?.();
  }, [initialRunId]);
  useEffect(() => {
    if (!initialConfig) return;
    if (initialConfig.projectId) setProjectId(initialConfig.projectId);
    if (initialConfig.prompt) setPrompt(initialConfig.prompt);
    setProvider(initialConfig.provider || 'auto');
    setModel(initialConfig.model || 'auto');
    setRunMode('direct');
    if (initialConfig.taskTitle) {
      setTaskMetadata({
        taskIndex: initialConfig.taskIndex,
        taskTitle: initialConfig.taskTitle,
        projectId: initialConfig.projectId
      });
    } else {
      setTaskMetadata(null);
    }
    onPrefillHandled?.();
  }, [initialConfig]);
  useEffect(() => {
    if (!activeRunId) return undefined;
    const controller = new AbortController();
    let timer;
    const poll = async () => {
      try {
        const response = await fetch(`/api/runs/${activeRunId}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Could not load this agent run.');
        const body = await response.json();
        if (!controller.signal.aborted && activeRunIdRef.current === activeRunId) setActiveRun(body);
      } catch (error) {
        if (!controller.signal.aborted && activeRunIdRef.current === activeRunId) setNotice(error.message);
      } finally { if (!controller.signal.aborted) timer = setTimeout(poll, 2000); }
    };
    poll(); return () => { controller.abort(); clearTimeout(timer); };
  }, [activeRunId]);
  useEffect(() => {
    const controller = new AbortController();
    setSkillError(''); setSkillsLoaded(false);
    fetch('/api/skills', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(localeText('Could not load the skill library.', 'No se pudo cargar la biblioteca de habilidades.'));
        const items = await response.json();
        if (!Array.isArray(items)) throw new Error(localeText('Could not load the skill library.', 'No se pudo cargar la biblioteca de habilidades.'));
        return items.filter(item => item.status === 'approved');
      })
      .then(items => {
        if (controller.signal.aborted) return;
        setSkills(items); setSkillsLoaded(true);
      })
      .catch(error => { if (!controller.signal.aborted) setSkillError(error.message); });
    return () => controller.abort();
  }, [skillFetchVersion]);
  useEffect(() => {
    if (skillsLoaded && skillId && !skills.some(skill => skill.id === skillId)) {
      setSkillId('');
      setNotice(localeText('The selected skill is no longer available. It was removed from this draft.', 'La habilidad seleccionada ya no está disponible. Se quitó de este borrador.'));
    }
  }, [skillsLoaded, skills, skillId]);
  return <section className="agent-console">
    <div className="agent-intro"><div><p className="eyebrow">{copy.agentControlPlane}</p><h2>{localeText('Start a task. Follow the work. Review the result.', 'Inicia una tarea. Sigue el trabajo. Revisa el resultado.')}</h2></div><button className="icon-button" onClick={refresh} aria-label={copy.refreshStatus}><RefreshCw size={17}/></button></div>
    <WorkSummary runs={runs} onOpen={run => inspectRun(run.id)}/>
    <div className="agent-columns"><form className="panel run-form" onSubmit={submit} onKeyDown={event => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); submit(event); } }}><div className="panel-title"><div><p className="eyebrow">{copy.newRun}</p><h2>{copy.delegateWork}</h2></div><Send size={18}/></div>
      <details className="execution-options" open={runMode !== "direct" || undefined}><summary>{localeText("Execution options", "Opciones de ejecución")} · {runMode === "direct" ? localeText("Single agent", "Un agente") : runMode === "parallel" ? localeText("Compare models", "Comparar modelos") : localeText("Agent relay", "Trabajo en cadena")}</summary>
      <div className="run-mode-selector"><span className="eyebrow">{copy.executionMode}</span><div className="mode-toggle-group"><button type="button" className={`mode-toggle-btn ${runMode === 'direct' ? 'active' : ''}`} onClick={() => setRunMode('direct')} title={copy.modeDirectDesc}><Bot size={13}/><span>{copy.modeDirect}</span></button><button type="button" className={`mode-toggle-btn ${runMode === 'parallel' ? 'active' : ''}`} onClick={() => setRunMode('parallel')} title={copy.modeParallelDesc}><Cpu size={13}/><span>{copy.modeParallel}</span></button><button type="button" className={`mode-toggle-btn ${runMode === 'pipeline' ? 'active' : ''}`} onClick={() => setRunMode('pipeline')} title={copy.modePipelineDesc}><Layers size={13}/><span>{copy.modePipeline}</span></button></div></div>
      <p className="empty-copy">{runMode === "direct" ? copy.modeDirectDesc : runMode === "parallel" ? copy.modeParallelDesc : copy.modePipelineDesc}</p></details>
      <label>{copy.projectLabel}<select value={projectId} onChange={e => {
        setProjectId(e.target.value);
        if (taskMetadata && taskMetadata.projectId !== e.target.value) {
          setTaskMetadata(null);
        }
      }}>{projects.length ? projects.map(project => <option key={project.id} value={project.id}>{project.name}{project.mode === 'connected' ? ` · ${copy.connectedOption}` : ` · ${copy.noRepoOption}`}</option>) : <option>{copy.startServerProviders}</option>}</select></label>
      {taskMetadata && (
        <div className="task-prefill-banner">
          <div className="task-prefill-info">
            <span className="task-prefill-tag">{localeText('Linked Task', 'Tarea vinculada')}</span>
            <strong className="task-prefill-title">{taskMetadata.taskTitle}</strong>
          </div>
          <button
            type="button"
            className="task-prefill-dismiss"
            onClick={() => setTaskMetadata(null)}
            title={localeText('Unlink task', 'Desvincular tarea')}
            aria-label={localeText('Unlink task', 'Desvincular tarea')}
          >
            <X size={14} />
          </button>
        </div>
      )}
      <div className="prompt-label"><label htmlFor="agent-request">{copy.promptLabel}</label><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><button className={`voice-button ${isListening ? 'listening' : ''}`} type="button" onClick={toggleListening} title={isListening ? copy.stopDictation : copy.dictateTitle}>{isListening ? <MicOff size={13}/> : <Mic size={13}/>}{isListening ? copy.listening : copy.dictate}</button><button className="optimize-button" type="button" onClick={optimizePrompt} disabled={optimizing || !prompt.trim()}><Sparkles size={13}/>{optimizing ? copy.optimizing : copy.optimize}</button></div></div><textarea ref={promptRef} id="agent-request" value={prompt} onChange={e => setPrompt(e.target.value)} placeholder={copy.askAgent}/>
      {runMode === 'direct' && <><label>{copy.providerLabel}<select value={provider} onChange={e => { setProvider(e.target.value); setModel('auto'); }}><option value="auto">{copy.autoProvider}</option>{providers.map(item => <option disabled={!item.available} key={item.id} value={item.id}>{item.label}{item.available ? '' : ' · requires setup'}</option>)}</select></label><RunModelSelect provider={provider} providers={providers} value={model} onChange={setModel}/>{!['auto', 'codex', 'claude'].includes(provider) && <fieldset className="local-action-selector"><legend>{localeText('What should this model do?', '¿Qué debe hacer este modelo?')}</legend><label><input type="radio" name="local-action" value="code" checked={localAction === 'code'} onChange={() => setLocalAction('code')}/><span><strong>{localeText('Work on a copy', 'Trabajar en una copia')}</strong><small>{localeText('It changes a copy, checks it, and waits for you before adding it.', 'Cambia una copia, la revisa, y espera tu sí antes de unirla.')}</small></span></label><label><input type="radio" name="local-action" value="plan" checked={localAction === 'plan'} onChange={() => setLocalAction('plan')}/><span><strong>{localeText('Only talk', 'Solo hablar')}</strong><small>{localeText('It answers. It does not change your files.', 'Responde. No cambia tus archivos.')}</small></span></label><p><ShieldCheck size={13}/>{localeText('Your real project does not change. If it fails, try again or ask for less.', 'Tu proyecto de verdad no cambia. Si falla, inténtalo de nuevo o pide menos.')}</p></fieldset>}</>}
      {prompt.trim() && runMode === 'direct' && <ModelRecommendation prompt={prompt} provider={provider} model={model} providers={providers} onSelect={(nextProvider, nextModel) => { setProvider(nextProvider); setModel(nextModel); }}/>}
      {runMode === 'parallel' && <div className="parallel-select"><span className="eyebrow">{copy.select23Models}</span><p>{localeText('Pick two or three helpers. Each one works on its own copy.', 'Elige dos o tres ayudantes. Cada uno trabaja en su propia copia.')}</p><label>{localeText('What they do', 'Qué hacen')}<select value={localAction} onChange={event => setLocalAction(event.target.value)}><option value="code">{localeText('Make a copy and try', 'Hacer una copia e intentar')}</option><option value="plan">{localeText('Only talk', 'Solo hablar')}</option></select></label>{comparisonSlots.map((slot, index) => <div className="parallel-model-row" key={index}><label>{localeText(`Helper ${index + 1}`, `Ayudante ${index + 1}`)}<select aria-label={localeText(`Helper ${index + 1}`, `Ayudante ${index + 1}`)} value={slot.provider} onChange={event => setComparisonSlots(current => current.map((item, i) => i === index ? { provider: event.target.value, model: 'auto' } : item))}><option value="" disabled>{localeText('Choose a helper', 'Elige un ayudante')}</option>{providers.filter(item => item.available).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><RunModelSelect provider={slot.provider} providers={providers} value={slot.model} onChange={model => setComparisonSlots(current => current.map((item, i) => i === index ? { ...item, model } : item))}/>{comparisonSlots.length > 2 && <button type="button" className="text-button" onClick={() => setComparisonSlots(current => current.filter((_, i) => i !== index))}>Remove slot</button>}</div>)}{comparisonSlots.length < 3 && <button type="button" className="text-button" onClick={() => setComparisonSlots(current => [...current, { provider: current[0].provider, model: 'auto' }])}>Add model slot</button>}</div>}
      {runMode === 'pipeline' && <div className="pipeline-config-row"><div><label>{copy.plannerLabel}<select value={plannerProvider} onChange={e => { setPlannerProvider(e.target.value); setPlannerModel('auto'); }}><option value="auto">{copy.autoProvider} (Claude / Gemini / DeepSeek)</option>{providers.filter(p => p.available).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label><RunModelSelect provider={plannerProvider} providers={providers} value={plannerModel} onChange={setPlannerModel}/></div><div><label>{copy.coderLabel}<select value={coderProvider} onChange={e => { setCoderProvider(e.target.value); setCoderModel('auto'); }}><option value="auto">{copy.autoProvider} (Codex / Claude / Local)</option>{providers.filter(p => p.available && (p.mode === 'write' || p.id === 'local')).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label><RunModelSelect provider={coderProvider} providers={providers} value={coderModel} onChange={setCoderModel}/></div></div>}
      {skills.length>0&&<label>{copy.approvedSkillOptional}<select value={skillId} onChange={e=>setSkillId(e.target.value)}><option value="">{copy.noSkill}</option>{skills.map(skill=><option key={skill.id} value={skill.id}>{skill.name}</option>)}</select>{activeSkill && <span className="selected-skill-summary"><Sparkles size={12}/><b>{activeSkill.name}</b>{activeSkill.description}</span>}<small className="skill-select-help">{copy.skillSelectHelp}</small></label>}
      {!skillsLoaded && skillId && <p className="run-notice" role="status">{localeText('Checking the selected skill before sending…', 'Comprobando la habilidad seleccionada antes de enviar…')} <button type="button" className="text-button" onClick={() => setSkillId('')}>{localeText('Remove selected skill', 'Quitar habilidad seleccionada')}</button></p>}
      {skillError && <div className="run-notice" role="alert">{skillError} <button type="button" className="text-button" onClick={() => setSkillFetchVersion(version => version + 1)}>{localeText('Retry skill library', 'Reintentar biblioteca de habilidades')}</button></div>}
      <small className="composer-keyboard-hint">Cmd/Ctrl+Enter to send · Enter for a new line</small><button className="new-button" type="submit" disabled={submitting || !prompt.trim() || !projectId || Boolean(skillId && !skillsLoaded)}><Sparkles size={16}/>{copy.sendToAgent}</button>{notice && <p className="run-notice">{notice}</p>}</form>
      <div className="right-stack"><WorkActivity runs={runs} projects={projects} onOpen={run => inspectRun(run.id)} onClear={clearHistory} clearing={clearingHistory}/><details className="panel provider-panel"><summary>{localeText("Connected models", "Modelos conectados")} · {providers.filter(item => item.available).length}/{providers.length}</summary><p className="empty-copy">{localeText("Provider setup is in Settings. Repository connections are in each project’s Settings tab.", "Configura proveedores en Ajustes y repositorios en los ajustes de cada proyecto.")}</p>{providers.map(item => <div className="provider-row" key={item.id}><span className={item.available ? "provider-state online" : "provider-state"}/><div><strong>{item.label}</strong><small>{item.detail}</small></div><em>{item.available ? localeText("Connected", "Conectado") : localeText("Setup required", "Requiere configuración")}</em></div>)}</details></div></div>


    {collisionData && (
      <CollisionConfirmationModal
        collisionData={collisionData}
        onClose={() => setCollisionData(null)}
        onConfirmConcurrent={executeConcurrent}
        copy={copy}
        inspectRun={inspectRun}
      />
    )}
    {activeRun && (
      <RunMonitor key={activeRun.id} run={activeRun} providers={providers} copy={copy} onOpenRun={inspectRun} onOpenPackages={onOpenPackages} onClose={() => { activeRunIdRef.current = null; setActiveRun(null); setActiveRunId(null); }}/>
    )}
    {activeGroupId && <ParallelComparator groupId={activeGroupId} copy={copy} returnFocusRef={promptRef} onClose={() => setActiveGroupId(null)}/>}
  </section>;
}

function CollisionConfirmationModal({ collisionData, onClose, onConfirmConcurrent, copy, inspectRun }) {
  const dialogRef = useDialogFocus(onClose, Boolean(collisionData));
  if (!collisionData) return null;
  const { activeRuns } = collisionData;
  return (
    <div className="modal-backdrop">
      <section ref={dialogRef} className="modal collision-modal" role="dialog" aria-modal="true" aria-label={copy.collisionWarningHeading}>
        <button className="close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        <div className="collision-header">
          <div className="collision-icon-badge">
            <AlertCircle size={24} />
          </div>
          <div>
            <p className="eyebrow" style={{ color: '#d97706', marginBottom: 2 }}>{copy.collisionWarningTitle}</p>
            <h3>{copy.collisionWarningHeading}</h3>
            <p>{copy.collisionWarningDesc}</p>
          </div>
        </div>

        {activeRuns?.map(run => (
          <div className="active-run-card" key={run.id}>
            <div className="active-run-card-header">
              <span className="active-run-provider">
                <Bot size={15} />
                <strong>{run.provider}</strong>
                <span style={{ color: '#64748b', fontSize: 11 }}>({run.model})</span>
              </span>
              <span className={`stage-status-tag ${run.status}`}>{run.status}</span>
            </div>
            {run.prompt && (
              <div className="active-run-prompt">
                <span style={{ fontSize: 10, fontWeight: 700, display: 'block', color: '#64748b', marginBottom: 2, fontStyle: 'normal' }}>
                  {copy.activeAgentPrompt}
                </span>
                "{run.prompt}"
              </div>
            )}
            <div className="active-run-files">
              <span className="active-run-files-title">{copy.activeAgentModifiedFiles}</span>
              {run.modifiedFiles?.length ? (
                <div className="active-files-pills">
                  {run.modifiedFiles.map(file => (
                    <span className="active-file-pill" key={file}>
                      <FileCode size={11} style={{ display: 'inline', verticalAlign: '-1px', marginRight: 3 }} />
                      {file}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="active-file-empty">{copy.noModifiedFilesYet}</span>
              )}
            </div>
          </div>
        ))}

        <div className="collision-advisory">
          🛡️ <strong>{localeText('Orbit Isolation Guarantee:', 'Garantía de aislamiento de Orbit:')}</strong> {localeText('Your new task will operate in an independent worktree directory.', 'Tu nueva tarea trabajará en un directorio worktree independiente.')} <code>orbit/...</code> {localeText('It will not overwrite files while working, but Git may require conflict resolution when merging into main.', 'No sobrescribirá archivos mientras trabaja, pero Git podría requerir resolver conflictos al fusionar con main.')}
        </div>

        <div className="collision-actions">
          <button className="text-button" type="button" onClick={onClose}>
            {copy.cancelWait}
          </button>
          <button className="new-button" type="button" onClick={onConfirmConcurrent}>
            <Rocket size={14} />
            {copy.proceedConcurrent}
          </button>
        </div>
      </section>
    </div>
  );
}

function ParallelComparator({ groupId, onClose, returnFocusRef }) {
  const dialogRef = useDialogFocus(onClose);
  const [group, setGroup] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const text = { eyebrow: localeText('PARALLEL COMPARISON', 'COMPARACIÓN EN PARALELO'), done: localeText('All models finished.', 'Todos los modelos terminaron.'), working: localeText('Models are currently working…', 'Los modelos están trabajando…'), active: localeText('Working…', 'Trabajando…'), fallback: localeText('Completed without summary.', 'Finalizado sin resumen.'), files: localeText('CHANGED FILES', 'ARCHIVOS MODIFICADOS'), close: localeText('Close comparison', 'Cerrar comparación') };
  useEffect(() => () => { returnFocusRef?.current?.focus({ preventScroll: true }); }, [returnFocusRef]);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    setError('');
    const poll = async () => {
      try {
        const response = await fetch(`/api/runs/group/${groupId}`, { signal: controller.signal });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || localeText('Could not load this comparison.', 'No se pudo cargar esta comparación.'));
        if (controller.signal.aborted) return;
        setGroup(body); setError('');
        if (!body.done) timer = setTimeout(poll, 3000);
      } catch (failure) { if (!controller.signal.aborted) setError(failure.message); }
    };
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [groupId, attempt]);
  return <div className="modal-backdrop"><section ref={dialogRef} className="modal comparator-modal" role="dialog" aria-modal="true" aria-label={text.eyebrow}>
    <button className="close" onClick={onClose} aria-label={text.close}><X size={18}/></button><p className="eyebrow">{text.eyebrow}</p>
    {error && <div className="run-notice" role="alert">{error}<button type="button" className="text-button" onClick={() => setAttempt(value => value + 1)}>{localeText('Retry', 'Reintentar')}</button></div>}
    {!group && !error && <p role="status">{localeText('Loading comparison…', 'Cargando comparación…')}</p>}
    {group && <><h2>{group.runs[0]?.projectName}</h2><p className="comparator-copy">{group.done ? text.done : text.working}</p><div className="comparator-grid">{group.runs.map(run => <article className={`comparator-card ${run.status}`} key={run.id}><div className="comparator-header"><span className={`run-status ${run.status}`}/><strong>{run.provider}</strong><em>{run.model}</em></div><div className="comparator-body"><p>{run.status === 'running' || run.status === 'queued' ? text.active : run.result || run.error || text.fallback}</p>{run.changedFiles?.length ? <div className="comparator-files"><small>{text.files}</small>{run.changedFiles.map(file => <span key={file}>{file}</span>)}</div> : null}</div></article>)}</div></>}
  </section></div>;
}










function OrbitRoot() {
  const requestedLanguage = new URLSearchParams(window.location.search).get('lang');
  const savedLanguage = localStorage.getItem('orbit-language');
  const clientLanguage = requestedLanguage === 'es' || requestedLanguage === 'en' ? requestedLanguage : savedLanguage;
  if (clientLanguage === 'es' || clientLanguage === 'en') document.documentElement.lang = clientLanguage;
  const portalMatch = window.location.pathname.match(/^\/share\/([^/]+)\/?$/);
  if (portalMatch) {
    const token = new URLSearchParams(window.location.search).get('token') || '';
    return <ClientPortal projectId={decodeURIComponent(portalMatch[1])} token={token}/>;
  }
  return <App/>;
}

createRoot(document.getElementById('root')).render(<OrbitRoot/>);
