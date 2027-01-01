import { Activity, AlertCircle, Check, ChevronRight, Eye, FolderOpen, MoreHorizontal, Play, Plus, Rocket, Sparkles, X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { dictionaries } from './copy.jsx';
import { plainProgress } from './work-state.mjs';

export const LocaleContext = createContext('en');
export function useLocaleText() {
  const language = useContext(LocaleContext);
  return (english, spanish) => language === 'es' ? spanish : english;
}
export function localeText(english, spanish) {
  return typeof document !== 'undefined' && document.documentElement.lang === 'es' ? spanish : english;
}
export function useDialogFocus(onClose, enabled = true) {
  const dialogRef = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!enabled || !dialog) return undefined;
    const previousFocus = document.activeElement;
    const isTopmost = () => dialog.closest('.modal-backdrop') === [...document.querySelectorAll('.modal-backdrop')].at(-1);
    const focusable = () => [...dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(element => element.getClientRects().length && !element.closest('[hidden], [inert]'));
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.tabIndex = -1;
    const first = dialog.querySelector('[data-autofocus]') || focusable()[0] || dialog;
    if (isTopmost()) first.focus({ preventScroll: true });
    const onKeyDown = event => {
      if (!isTopmost() || event.isComposing) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCloseRef.current?.(); return; }
      if (event.key !== 'Tab') return;
      const elements = focusable();
      if (!elements.length) { event.preventDefault(); return; }
      const firstElement = elements[0];
      const lastElement = elements.at(-1);
      if (!dialog.contains(document.activeElement) || document.activeElement === dialog) { event.preventDefault(); (event.shiftKey ? lastElement : firstElement).focus(); }
      else if (event.shiftKey && document.activeElement === firstElement) { event.preventDefault(); lastElement.focus(); }
      else if (!event.shiftKey && document.activeElement === lastElement) { event.preventDefault(); firstElement.focus(); }
    };
    const keepFocusInside = event => {
      if (isTopmost() && !dialog.contains(event.target)) (focusable()[0] || dialog).focus({ preventScroll: true });
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', keepFocusInside);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', keepFocusInside);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  // Keep the dialog stable across background refreshes; re-focusing on every
  // parent render would pull a scrolled modal back to its close button.
  }, [enabled]);
  return dialogRef;
}
export function beginnerNote(run) {
  const notes = {
    wait: ['Orbit is waiting its turn. You do not need to do anything yet.', 'Orbit está en la fila. Todavía no tienes que hacer nada.'],
    watch: ['The helper is working on a copy. Your real project is not changed. You can watch.', 'El ayudante trabaja en una copia. Tu proyecto de verdad no cambia. Puedes mirar.'],
    answer: ['The helper stopped to ask you something. Read it and answer.', 'El ayudante se detuvo para preguntarte algo. Léelo y respóndele.'],
    look: ['Something did not pass. Open it and look. Nothing was mixed into your project.', 'Algo no pasó. Ábrelo y míralo. Nada se mezcló con tu proyecto.'],
    accept: ['The checks passed. If you like it, you can add it to your project. If not, throw it away.', 'Las pruebas pasaron. Si te gusta, lo puedes unir a tu proyecto. Si no, lo puedes tirar.'],
    done: ['This one is finished.', 'Esto ya terminó.'],
    merged: ['This change is now part of your project.', 'Este cambio ya es parte de tu proyecto.'],
    stopped: ['This was stopped. Nothing was mixed into your project.', 'Esto se detuvo. No se mezcló nada con tu proyecto.'],
    unchecked: ['Nothing failed. There was no test to run, so Orbit cannot call this verified. Nothing was mixed into your project.', 'Nada falló. No había ninguna prueba que correr, así que Orbit no puede darlo por verificado. Nada se mezcló con tu proyecto.'],
    resume: ['Orbit stopped in the middle. The copy is still here. You can tell it to continue.', 'Orbit se detuvo a la mitad. La copia sigue aquí. Puedes decirle que siga.']
  };
  return localeText(...(notes[plainProgress(run).tone] || notes.watch));
}
export function GithubLight({ projectId, head = '', onStarted }) {
  const [report, setReport] = useState(null);
  const [asking, setAsking] = useState(false);
  const [askNote, setAskNote] = useState('');
  useEffect(() => {
    if (!projectId) return undefined;
    const controller = new AbortController();
    const query = head ? `?ref=${encodeURIComponent(head)}` : '';
    fetch(`/api/projects/${projectId}/actions${query}`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(body => body && setReport(body))
      .catch(() => {});
    return () => controller.abort();
  }, [projectId, head]);
  if (!report) return null;
  const lights = {
    green: ['GitHub’s light is green. Its checks passed.', 'La luz de GitHub está verde. Sus pruebas pasaron.'],
    red: ['GitHub’s light is red. Its checks failed.', 'La luz de GitHub está roja. Sus pruebas fallaron.'],
    yellow: ['GitHub is still checking.', 'GitHub todavía está revisando.'],
    none: ['GitHub has no checks for this yet.', 'GitHub todavía no tiene pruebas de esto.'],
    offline: ['Orbit could not ask GitHub. The checks on this computer still count.', 'Orbit no pudo preguntarle a GitHub. Las pruebas de esta computadora siguen contando.']
  };
  const sentence = report.story
    ? localeText(report.story.en, report.story.es)
    : report.linked
    ? localeText(...(lights[report.light] || lights.offline))
    : localeText('This project is not connected to GitHub yet. Tests here still count.', 'Este proyecto todavía no está conectado a GitHub. Las pruebas de aquí siguen contando.');
  const ask = async () => {
    if (!report.fixPrompt || asking) return;
    setAsking(true);
    setAskNote('');
    try {
      const response = await fetch('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, provider: 'auto', prompt: report.fixPrompt, taskTitle: 'Fix the GitHub check' }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || localeText('Could not start the helper.', 'No se pudo empezar el ayudante.'));
      setAskNote(localeText('The helper is starting on a copy. Your project is not changed yet.', 'El ayudante empieza en una copia. Tu proyecto todavía no cambia.'));
      onStarted?.(body);
    } catch (error) { setAskNote(error.message); }
    finally { setAsking(false); }
  };
  return <section className="github-light" aria-label={localeText('GitHub light', 'Luz de GitHub')}>
    <p className="eyebrow">GITHUB</p>
    <p><span className={`github-dot ${report.linked ? report.light : 'none'}`}/>{sentence}</p>
    {!!report.workflows?.length && <small>{report.workflows.join(' · ')}</small>}
    {report.fixPrompt && <button className="new-button" type="button" disabled={asking} onClick={ask}>{asking ? localeText('Asking…', 'Pidiendo…') : localeText('Ask the helper to fix it', 'Pídele al ayudante que lo arregle')}</button>}
    {askNote && <small role="status">{askNote}</small>}
  </section>;
}
export const providerName = provider => ({ codex: 'Codex', claude: 'Claude', ollama: 'Ollama', local: 'Ollama', gemini: 'Gemini', deepseek: 'DeepSeek', nvidia: 'NVIDIA', xai: 'Grok', groq: 'Groq', mistral: 'Mistral' }[String(provider || '').toLowerCase()] || provider || 'Agent');
export function DeploymentModal({ project, copy, onClose, onDeployed }) {
  const dialogRef = useDialogFocus(onClose);
  const spanish = document.documentElement.lang === 'es';
  const text = spanish ? {
    eyebrow: 'PUBLICAR PROYECTO', title: '¿Dónde quieres publicar?', loading: 'Revisando destinos disponibles…', unavailable: 'Falta configuración local', ready: 'Listo', output: 'Carpeta de compilación', cloudflareProject: 'Nombre del proyecto en Cloudflare', command: 'Comando de despliegue', commandHint: 'Solo se permiten comandos npm, pnpm, yarn, bun, npx o node.', confirm: 'Entiendo que esto publicará en producción.', cancel: 'Cancelar', publish: 'Publicar ahora', publishing: 'Publicando…', success: 'Proyecto publicado correctamente.', noTargets: 'No se encontraron destinos de despliegue.'
  } : {
    eyebrow: 'PUBLISH PROJECT', title: 'Where would you like to deploy?', loading: 'Checking available targets…', unavailable: 'Local configuration required', ready: 'Ready', output: 'Build output folder', cloudflareProject: 'Cloudflare project name', command: 'Deployment command', commandHint: 'Only npm, pnpm, yarn, bun, npx, or node commands are accepted.', confirm: 'I understand this publishes to production.', cancel: 'Cancel', publish: 'Deploy now', publishing: 'Deploying…', success: 'Project deployed successfully.', noTargets: 'No deployment targets were found.'
  };
  const [targets, setTargets] = useState([]);
  const [selected, setSelected] = useState(project.deployment?.target || 'vercel');
  const [outputDir, setOutputDir] = useState(project.deployment?.outputDir || 'dist');
  const [cloudflareProject, setCloudflareProject] = useState(project.deployment?.cloudflareProject || project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  const [customCommand, setCustomCommand] = useState(project.deployment?.customCommand || 'npm run deploy');
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [deploying, setDeploying] = useState(false);
  const [notice, setNotice] = useState('');
  const [launchGate, setLaunchGate] = useState(null);
  useEffect(() => {
    let active = true;
    fetch(`/api/projects/${project.id}/deploy/targets`).then(response => response.json()).then(body => {
      if (!active) return;
      if (!body.targets) throw new Error(body.error || 'Could not load deployment targets.');
      setTargets(body.targets);
      if (body.deployment?.target) setSelected(body.deployment.target);
    }).catch(error => active && setNotice(error.message)).finally(() => active && setLoading(false));
    fetch(`/api/projects/${project.id}/launch-advisory?lang=${spanish ? 'es' : 'en'}`).then(response => response.json()).then(body => {
      if (active && body.launchGate) setLaunchGate(body.launchGate);
    }).catch(() => {});
    return () => { active = false; };
  }, [project.id]);
  const selectedTarget = targets.find(target => target.id === selected);
  const deploy = async () => {
    if (!confirmed || !selectedTarget?.ready || launchGate?.canDeploy === false) return;
    setDeploying(true); setNotice('');
    try {
      const response = await fetch(`/api/projects/${project.id}/deploy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: selected, confirm: true, outputDir, cloudflareProject, customCommand })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Deployment could not start.');
      setNotice(body.url ? `${text.success} ${body.url}` : text.success);
      onDeployed();
    } catch (error) { setNotice(error.message); } finally { setDeploying(false); }
  };
  return <div className="modal-backdrop deployment-backdrop"><section ref={dialogRef} className="modal deployment-modal" role="dialog" aria-modal="true" aria-label={text.title}>
    <button className="close" type="button" onClick={onClose} aria-label={text.cancel}><X size={18}/></button>
    <p className="eyebrow">{text.eyebrow}</p><h2>{text.title}</h2>
    {loading ? <p className="empty-copy">{text.loading}</p> : <div className="deployment-target-list">{targets.length ? targets.map(target => <button type="button" key={target.id} className={`deployment-target ${selected === target.id ? 'selected' : ''} ${target.ready ? '' : 'unavailable'}`} onClick={() => target.ready && setSelected(target.id)} disabled={!target.ready}><span><strong>{target.label}</strong><small>{target.description}</small></span><em>{target.ready ? text.ready : text.unavailable}</em></button>) : <p className="empty-copy">{text.noTargets}</p>}</div>}
    {selected === 'cloudflare' && <div className="deployment-fields"><label>{text.output}<input value={outputDir} onChange={event => setOutputDir(event.target.value)} placeholder="dist"/></label><label>{text.cloudflareProject}<input value={cloudflareProject} onChange={event => setCloudflareProject(event.target.value)} placeholder="my-project"/></label></div>}
    {selected === 'custom' && <div className="deployment-fields"><label>{text.command}<input value={customCommand} onChange={event => setCustomCommand(event.target.value)} placeholder="npm run deploy"/><small>{text.commandHint}</small></label></div>}
    <label className="deployment-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/><span>{text.confirm}</span></label>
    {launchGate?.canDeploy === false && <p className="deployment-notice deployment-blocked" role="status">{spanish ? `El lanzamiento está bloqueado por ${launchGate.blockers.length} requisito(s) de privacidad o confianza. Abre Blindaje y Asesoría para resolverlos.` : `Launch is blocked by ${launchGate.blockers.length} privacy or trust requirement(s). Open Hardening & Advisory to resolve them.`}</p>}
    {notice && <p className="deployment-notice" role="status">{notice}</p>}
    <div className="deployment-modal-actions"><button className="text-button" type="button" onClick={onClose}>{text.cancel}</button><button className="new-button" type="button" onClick={deploy} disabled={!confirmed || !selectedTarget?.ready || deploying || launchGate?.canDeploy === false}><Rocket size={15}/>{deploying ? text.publishing : text.publish}</button></div>
  </section></div>;
}
export function projectTaskTitle(task) {
  return String(Array.isArray(task) ? task[0] : task?.title || '').trim();
}
export function projectTaskDone(task) {
  return Boolean(Array.isArray(task) ? task[2] : task?.completed);
}
export function projectDisplayState(project, projectRuns) {
  const liveRun = projectRuns.find(run => ['queued', 'running', 'streaming', 'repairing'].includes(run.status));
  if (liveRun) return { label: localeText('Agent working', 'Agente trabajando'), tone: 'active' };
  if (projectRuns.some(run => run.status === 'awaiting_input')) return { label: localeText('Needs your answer', 'Necesita tu respuesta'), tone: 'attention' };
  if (projectRuns.some(run => run.status === 'awaiting_review')) return { label: localeText('Ready to review', 'Listo para revisar'), tone: 'review' };
  const tasks = project.tasks || [];
  if (tasks.length && tasks.every(projectTaskDone)) return { label: localeText('Stage complete', 'Etapa completada'), tone: 'complete' };
  return { label: project.status || localeText('In progress', 'En progreso'), tone: 'neutral' };
}
export function formatLastUpdated(timestamp) {
  const spanish = typeof document !== 'undefined' && document.documentElement.lang === 'es';
  if (!timestamp) return spanish ? 'Sin actividad todavía' : 'No activity yet';
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return spanish ? 'Sin actividad todavía' : 'No activity yet';

  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  if (isToday) return spanish ? 'Actualizado hoy' : 'Updated today';

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday = date.toDateString() === yesterday.toDateString();
  if (isYesterday) return spanish ? 'Actualizado ayer' : 'Updated yesterday';

  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays >= 1 && diffDays < 7) return spanish ? `Actualizado hace ${diffDays} d` : `Updated ${diffDays}d ago`;

  return spanish
    ? `Actualizado ${date.toLocaleDateString('es-ES', { month: 'short', day: 'numeric' })}`
    : `Updated ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}
function taskRunMatches(run, projectId, taskTitle, taskIndex) {
  if (run.projectId !== projectId) return false;
  const indexMatches = Number.isInteger(run.taskIndex) && run.taskIndex === taskIndex && (!run.taskTitle || run.taskTitle === taskTitle);
  const titleMatches = Boolean(run.taskTitle && run.taskTitle === taskTitle);
  return indexMatches || titleMatches;
}
export function getTaskRunState(runs, project, taskTitle, taskIndex, completed) {
  const relatedRuns = (runs || []).filter(run => taskRunMatches(run, project.id, taskTitle, taskIndex))
    .sort((a, b) => String(b.createdAt || b.finishedAt || '').localeCompare(String(a.createdAt || a.finishedAt || '')));
  const active = relatedRuns.find(run => ['queued', 'running', 'streaming', 'repairing'].includes(run.status));
  // A live run always takes priority. Once it is finished, only the newest
  // associated attempt controls the task state; an old failure must not keep
  // a task in the attention queue after a later successful attempt.
  const run = active || relatedRuns[0] || null;
  if (completed) return { group: 'completed', run };
  if (run?.status === 'awaiting_input') return { group: 'attention', action: 'respond', run };
  if (run?.status === 'awaiting_review') return { group: 'attention', action: 'review', run };
  if (['failed', 'error', 'cancelled', 'needs_model'].includes(run?.status)) return { group: 'attention', action: 'retry', run };
  if (active) return { group: 'inProgress', action: 'progress', run: active };
  return { group: 'todo', action: 'start', run };
}
function taskStateDescription(runState) {
  if (runState.group === 'completed') return localeText('Completed — this is tracked separately from any agent run.', 'Completada — esto se registra aparte de cualquier ejecución del agente.');
  if (runState.action === 'respond') return localeText('Waiting for your response before the agent can continue.', 'Esperando tu respuesta antes de que el agente pueda continuar.');
  if (runState.action === 'review') return localeText('Ready for your review and approval.', 'Lista para tu revisión y aprobación.');
  if (runState.action === 'retry') return localeText('The latest attempt needs review before retrying.', 'El último intento necesita revisión antes de reintentarlo.');
  if (runState.action === 'progress' && runState.run?.gateStatus === 'verifying') return localeText('Running checks before your review.', 'Pasando verificaciones antes de tu revisión.');
  if (runState.action === 'progress') return localeText('An agent is currently working on this task.', 'Un agente está trabajando actualmente en esta tarea.');
  return localeText('Ready to start when you are.', 'Lista para empezar cuando quieras.');
}
function TaskDetailModal({ project, task, runs = [], onClose, onRunTask, onInspectRun }) {
  const dialogRef = useDialogFocus(onClose);
  const t = useLocaleText();
  const [detail, setDetail] = useState(null);
  const [notice, setNotice] = useState('');
  const [starting, setStarting] = useState(false);
  const runState = getTaskRunState(runs, project, task.title, task.index, Boolean(detail?.completed));
  useEffect(() => {
    const controller = new AbortController();
    setDetail(null);
    fetch(`/api/projects/${project.id}/tasks/${task.index}/explain`, { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(body => { if (!controller.signal.aborted) setDetail(body?.task || null); })
      .catch(() => { if (!controller.signal.aborted) setDetail(null); });
    return () => controller.abort();
  }, [project.id, task.index]);
  const startTask = async () => {
    if (onRunTask) {
      onClose();
      onRunTask(project, [task.title, detail?.due || '', false], task.index, detail?.suggestedPrompt);
      return;
    }
    if (!detail?.suggestedPrompt) return;
    setStarting(true); setNotice('');
    try {
      const response = await fetch('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: project.id, provider: 'auto', prompt: detail.suggestedPrompt, taskIndex: task.index, taskTitle: task.title }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || t('Could not start this task.', 'No se pudo iniciar esta tarea.'));
      setNotice(t('✓ Agent started in an isolated workspace. You can follow it in Orbit.', '✓ Agente iniciado en un espacio aislado. Puedes seguirlo en Orbit.'));
    } catch (error) { setNotice(error.message); } finally { setStarting(false); }
  };
  return <div className="modal-backdrop"><section ref={dialogRef} className="modal task-detail-modal" role="dialog" aria-modal="true" aria-label={task.title}><button className="close" onClick={onClose} aria-label={t('Close task details', 'Cerrar detalles de tarea')}><X size={18}/></button><p className="eyebrow">{t('TASK EXPLAINED', 'TAREA EXPLICADA')}</p><h2>{task.title}</h2>{detail ? <><section className="task-detail-section"><strong>{t('What this task does', 'Qué hace esta tarea')}</strong><p>{detail.description}</p></section><section className="task-detail-section"><strong>{t('Why it matters', 'Para qué sirve')}</strong><p>{detail.purpose}</p></section><p className="task-detail-status">{taskStateDescription(runState)}</p><small className="task-detail-meta">{detail.completed ? t('Completed', 'Completada') : t('Planned for', 'Planificada para')} · {detail.due}</small><div className="task-detail-actions">{runState.run && <button className="text-button" type="button" onClick={() => { onClose(); onInspectRun?.(runState.run); }} aria-label={t(`Open latest run for ${task.title}`, `Abrir última ejecución de ${task.title}`)}><Activity size={14}/>{t('Open latest run', 'Abrir última ejecución')}</button>}{!detail.completed && <button className="new-button" disabled={starting || runState.action !== 'start'} onClick={startTask} aria-label={t(`Configure and run ${task.title} with an agent`, `Configurar y ejecutar ${task.title} con un agente`)}><Sparkles size={14}/>{starting ? t('Starting agent…', 'Iniciando agente…') : t('Configure & run with agent', 'Configurar y ejecutar con agente')}</button>}</div></> : <p className="empty-copy" role="status">{t('Loading a clear explanation for this task…', 'Cargando una explicación clara de esta tarea…')}</p>}{notice && <p className="run-notice" role="status">{notice}</p>}</section></div>;
}
export function TaskRow({task, project, onToggle, onRunTask, runs = [], onInspectRun, index = 0}) {
  const language = useContext(LocaleContext);
  const copy = dictionaries[language] || dictionaries.en;
  const t = useLocaleText();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const toggle = async () => {
    if (saving) return;
    setSaving(true); setSaveError('');
    try { await onToggle(); }
    catch (error) { setSaveError(error.message); }
    finally { setSaving(false); }
  };
  const title = Array.isArray(task) ? task[0] : task?.title || '';
  const due = Array.isArray(task) ? task[1] : task?.due || '';
  const completed = Boolean(Array.isArray(task) ? task[2] : task?.completed);

  const runState = getTaskRunState(runs, project, title, index, completed);
  const activeRun = runState.run;

  return (
    <>
      <div className="task-row">
        <button aria-label={completed ? t(`Mark ${title} incomplete`, `Marcar ${title} como pendiente`) : t(`Mark ${title} complete`, `Marcar ${title} como completada`)} aria-pressed={completed} aria-busy={saving} disabled={saving} onClick={toggle} className={completed ? 'check checked' : 'check'}>
          {completed && <Check size={13}/>}
        </button>
        <button className="task-copy task-details-trigger" type="button" onClick={() => setDetailsOpen(true)} aria-label={t(`Open details for ${title}`, `Abrir detalles de ${title}`)}>
          <strong className={completed ? 'done' : ''}>{title}</strong>
          <span><i className={`mini-dot ${project.color}`}/>{project.name}</span>
        </button>
        <div className="task-action-cell">
          {completed ? (
            <span className="task-completed-badge"><Check size={11}/> {copy.taskCompleted}</span>
          ) : runState.action === 'review' ? (
            <button
              type="button"
              className="task-review-badge"
              onClick={() => onInspectRun ? onInspectRun(activeRun) : setDetailsOpen(true)}
              title={copy.taskInReview}
            >
              <Eye size={11}/> <span>{copy.taskInReview}</span>
            </button>
          ) : runState.action === 'respond' || runState.action === 'progress' ? (
            <button
              type="button"
              className="task-running-badge"
              onClick={() => onInspectRun ? onInspectRun(activeRun) : setDetailsOpen(true)}
              title={runState.action === 'respond' ? t('Respond to the agent', 'Responder al agente') : t('View progress', 'Ver progreso')}
              aria-label={runState.action === 'respond' ? t(`Respond to the agent working on ${title}`, `Responder al agente que trabaja en ${title}`) : t(`View progress for ${title}`, `Ver progreso de ${title}`)}
            >
              <span className="pulse-dot"/> <span>{runState.action === 'respond' ? t('Respond', 'Responder') : t('View progress', 'Ver progreso')}</span>
            </button>
          ) : runState.action === 'retry' ? (
            <button
              type="button"
              className="task-failed-badge"
              onClick={() => onInspectRun ? onInspectRun(activeRun) : setDetailsOpen(true)}
              title={t('Review the failure and retry', 'Revisa el fallo y vuelve a intentar')}
              aria-label={t(`Review the failed run for ${title} and retry`, `Revisar la ejecución fallida de ${title} y reintentar`)}
            >
              <AlertCircle size={11}/> <span>{t('Review & retry', 'Revisar y reintentar')}</span>
            </button>
          ) : (
            <button
              type="button"
              className="task-run-btn"
              onClick={(e) => { e.stopPropagation(); onRunTask ? onRunTask(project, task, index) : setDetailsOpen(true); }}
              title={copy.runTask}
              aria-label={t(`Start ${title} with an agent`, `Iniciar ${title} con un agente`)}
            >
              <Play size={10} fill="currentColor"/> <span>{t('Start', 'Iniciar')}</span>
            </button>
          )}
        </div>
        <span className="due">{due}</span>
        <button className="task-more" type="button" onClick={() => setDetailsOpen(true)} aria-label={copy.moreTaskOptions.replace('{task}', title)}>
          <MoreHorizontal size={18}/>
        </button>
      </div>
      {saveError && <p className="run-notice" role="alert">{saveError}</p>}
      {detailsOpen && <TaskDetailModal project={project} task={{ title, index }} runs={runs} onClose={() => setDetailsOpen(false)} onRunTask={onRunTask} onInspectRun={onInspectRun}/>}
    </>
  );
}
export function TaskAddRow({ project, copy, onRefresh, onRunTask }) {
  const [title, setTitle] = useState('');
  const [suggesting, setSuggesting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [notice, setNotice] = useState('');

  const handleAdd = async (taskTitle = title, taskDue = 'Next sprint', desc, purp) => {
    const trimmed = (taskTitle || '').trim();
    if (!trimmed || adding) return null;
    setAdding(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed, due: taskDue, description: desc, purpose: purp })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || localeText('Could not add this task.', 'No se pudo añadir esta tarea.'));
      setTitle('');
      setSuggestions(cur => cur.filter(s => s.title !== taskTitle));
      setNotice(copy.taskAddedSuccess || 'Task added.');
      setTimeout(() => setNotice(''), 3000);
      await onRefresh?.();
      return { task: body.task || [trimmed, taskDue, false], index: Number.isInteger(body.taskIndex) ? body.taskIndex : (project.tasks || []).length };
    } catch (error) {
      setNotice(error.message);
      return null;
    } finally {
      setAdding(false);
    }
  };

  const handleSuggest = async () => {
    setSuggesting(true);
    setNotice('');
    try {
      const res = await fetch(`/api/projects/${project.id}/tasks/suggest`, { method: 'POST' });
      const data = await res.json();
      if (data.ok && Array.isArray(data.suggestions)) {
        setSuggestions(data.suggestions);
      }
    } catch (error) { setNotice(error.message || localeText('Could not suggest tasks.', 'No se pudieron sugerir tareas.')); }
    finally {
      setSuggesting(false);
    }
  };

  return (
    <div className="task-add-container">
      <div className="task-add-row">
        <input
          type="text"
          value={title}
          onChange={e => setTitle(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAdd(); } }}
          placeholder={copy.taskPlaceholder || localeText('Enter a new task…', 'Escribe una nueva tarea…')}
        />
        <button
          type="button"
          className="task-add-btn"
          disabled={adding || !title.trim()}
          onClick={() => handleAdd()}
        >
          <Plus size={13}/> {copy.addTask}
        </button>
        <button
          type="button"
          className="task-suggest-btn"
          disabled={suggesting || adding}
          onClick={handleSuggest}
        >
          <Sparkles size={13}/> {suggesting ? copy.suggestingTasks : copy.suggestTasks}
        </button>
      </div>

      {notice && <p className="task-add-notice">{notice}</p>}

      {suggestions.length > 0 && (
        <div className="task-suggestions-list">
          <p className="eyebrow" style={{ margin: '8px 0 6px' }}>{copy.suggestTasks}</p>
          {suggestions.map((s, idx) => (
            <div className="task-suggestion-card" key={idx}>
              <div>
                <strong>{s.title}</strong>
                <small>{s.description || s.purpose}</small>
              </div>
              <div className="task-suggestion-actions">
                <button
                  type="button"
                  className="text-button"
                  onClick={() => handleAdd(s.title, s.due, s.description, s.purpose)}
                >
                  <Plus size={12}/> {copy.addTask}
                </button>
                <button
                  type="button"
                  className="new-button"
                  style={{ height: 28, fontSize: 11, padding: '0 8px' }}
                  onClick={async () => {
                    const added = await handleAdd(s.title, s.due, s.description, s.purpose);
                    if (added) onRunTask?.(project, added.task, added.index);
                  }}
                >
                  <Play size={10} fill="currentColor"/> {copy.runTaskShort}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export function ProjectGitHistory({ project, copy }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setHistory(null); setError('');
    fetch(`/api/projects/${project.id}/history`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(localeText('Project history could not load.', 'No se pudo cargar el historial del proyecto.'));
        const body = await response.json();
        if (!Array.isArray(body.commits) || !Array.isArray(body.pulls)) throw new Error(localeText('Project history is unavailable.', 'El historial del proyecto no está disponible.'));
        if (!controller.signal.aborted) setHistory(body);
      }).catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [project.id]);
  if (error) return <p className="empty-copy" role="alert">{error}</p>;
  if (!history) return <p className="empty-copy">{copy.gitHistoryLoading}</p>;
  return <>{history.commits.map(commit => <div className="history-item" key={commit.hash}><span className="run-status awaiting_review"/><div><strong>{commit.message}</strong><small>{commit.hash} · {commit.author}</small></div></div>)}{history.pulls.map(pr => <div className="history-item" key={`pr-${pr.number}`}><span className="run-status awaiting_input"/><div><strong>PR #{pr.number}: {pr.title}</strong><small>{pr.state} · GitHub</small></div></div>)}{!history.commits.length && !history.pulls.length && <p className="empty-copy">{copy.gitHistoryEmpty}</p>}</>;
}
export function useVoiceInput(onResult) {
  const [isListening, setIsListening] = useState(false);
  const [supported, setSupported] = useState(true);
  const recognitionRef = useRef(null);
  const resultRef = useRef(onResult);
  resultRef.current = onResult;
  const stopListening = () => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onend = null;
      recognition.onerror = null;
      try { recognition.abort(); } catch {}
    }
    setIsListening(false);
  };
  useEffect(() => () => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) { recognition.onresult = null; recognition.onend = null; recognition.onerror = null; try { recognition.abort(); } catch {} }
  }, []);

  const toggleListening = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert(localeText('Your browser does not support native speech recognition. Use Chrome, Safari, or Edge.', 'Tu navegador no admite reconocimiento de voz nativo. Usa Chrome, Safari o Edge.'));
      setSupported(false);
      return;
    }
    if (recognitionRef.current) {
      stopListening();
      return;
    }
    const recognition = new SpeechRecognition();
    recognitionRef.current = recognition;
    recognition.lang = document.documentElement.lang === 'es' ? 'es-ES' : 'en-US';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => { if (recognitionRef.current === recognition) setIsListening(true); };
    const finish = () => { if (recognitionRef.current === recognition) { recognitionRef.current = null; setIsListening(false); } };
    recognition.onend = finish;
    recognition.onerror = finish;
    recognition.onresult = event => {
      if (recognitionRef.current !== recognition) return;
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) resultRef.current(transcript);
    };
    try { recognition.start(); } catch { finish(); }
  };

  return { isListening, toggleListening, stopListening, supported };
}
export function FolderPicker({ copy, onClose, onSelect, title }) {
  const dialogRef = useDialogFocus(onClose);
  const t = useLocaleText();
  const [directory, setDirectory] = useState(null);
  const [error, setError] = useState('');
  const directoryRequest = useRef({ id: 0, controller: null });
  const open = async path => {
    directoryRequest.current.controller?.abort();
    const controller = new AbortController();
    const requestId = directoryRequest.current.id + 1;
    directoryRequest.current = { id: requestId, controller };
    setError('');
    try {
      const response = await fetch(`/api/directories${path ? `?path=${encodeURIComponent(path)}` : ''}`, { signal: controller.signal });
      const body = await response.json();
      if (controller.signal.aborted || directoryRequest.current.id !== requestId) return;
      if (!response.ok) setError(body.error || t('Could not open this folder.', 'No se pudo abrir esta carpeta.'));
      else setDirectory(body);
    } catch (requestError) {
      if (!controller.signal.aborted && directoryRequest.current.id === requestId) setError(requestError.message);
    }
  };
  useEffect(() => { open(); return () => directoryRequest.current.controller?.abort(); }, []);
  const text = { eyebrow: t('LOCAL DIRECTORY PICKER', 'SELECTOR DE CARPETAS LOCALES'), title: title || t('Select repository folder', 'Selecciona la carpeta del repositorio'), use: t('Use this directory', 'Usar esta carpeta'), git: t('Git repo', 'Repositorio Git'), loading: t('Loading directories…', 'Cargando carpetas…'), close: t('Close folder picker', 'Cerrar selector de carpetas') };
  return <div className="modal-backdrop"><section ref={dialogRef} className="modal folder-picker" role="dialog" aria-modal="true" aria-label={text.title}><button className="close" onClick={onClose} aria-label={text.close}><X size={18}/></button><p className="eyebrow">{text.eyebrow}</p><h2>{text.title}</h2>{error && <p className="picker-error" role="alert">{error}</p>}{directory ? <><div className="breadcrumb"><button disabled={!directory.parent} onClick={() => open(directory.parent)} aria-label={t('Go to parent folder', 'Ir a la carpeta superior')}>←</button><span>{directory.path}</span></div><button className="use-folder" onClick={() => onSelect(directory.path)}>{text.use} <ChevronRight size={16}/></button><div className="folder-list">{directory.entries.map(entry => <button key={entry.path} onClick={() => open(entry.path)} aria-label={t(`Open folder ${entry.name}`, `Abrir carpeta ${entry.name}`)}><FolderOpen size={16}/><span>{entry.name}</span>{entry.isGit && <em>{text.git}</em>}<ChevronRight size={15}/></button>)}</div></> : <p className="empty-copy" role="status">{text.loading}</p>}</section></div>;
}
export function statusCopy(status) {
  const spanish = typeof document !== 'undefined' && document.documentElement.lang === 'es';
  if (status === 'queued') return spanish ? ['En cola', 'Orbit está preparando la ejecución.'] : ['Queued', 'Orbit is preparing the execution.'];
  if (status === 'running') return spanish ? ['En progreso', 'El agente está trabajando. Esta pantalla se actualiza automáticamente.'] : ['In progress', 'The agent is actively working. This screen updates automatically.'];
  if (status === 'awaiting_input') return spanish ? ['Esperando tu respuesta', 'El agente se detuvo para hacer una pregunta antes de continuar.'] : ['Awaiting your input', 'The agent paused to ask a question before continuing.'];
  if (status === 'needs_model') return spanish ? ['Necesita un modelo más capaz', 'El modelo local indicó que esta tarea requiere un agente más potente.'] : ['Needs stronger model', 'Local model flagged that this task requires a more capable agent.'];
  if (status === 'awaiting_dependency_approval') return spanish ? ['Esperando tu sí para los paquetes', 'Hay paquetes que todavía no están. No se instala nada hasta que tú digas que sí.'] : ['Waiting for your yes on the packages', 'Packages are not installed yet. Nothing is installed until you say yes.'];
  if (status === 'awaiting_review') return spanish ? ['Esperando tu revisión', 'El agente terminó. Los cambios permanecen aislados hasta su aprobación.'] : ['Awaiting your review', 'The agent finished. Changes remain isolated until approved.'];
  if (status === 'failed') return spanish ? ['Ejecución fallida', 'El agente se detuvo antes de completar el trabajo. No hay cambios esperando aprobación.'] : ['Run failed', 'The agent stopped before completing the work. There are no changes waiting for approval.'];
  if (status === 'cancelled') return spanish ? ['Detenido por el usuario', 'La ejecución fue interrumpida a tu solicitud.'] : ['Stopped by user', 'Execution was interrupted and halted on your request.'];
  return [status, ''];
}
