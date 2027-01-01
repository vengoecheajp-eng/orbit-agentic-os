import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Copy, FileCode, FolderOpen, Lightbulb, Mic, MicOff, PawPrint, Plus, Rocket, Scissors, Sparkles, X } from 'lucide-react';
import { FolderPicker, formatLastUpdated, localeText, useVoiceInput } from './ui-shared.jsx';
import { useEffect, useRef, useState } from 'react';

const FOUNDRY_DRAFTS_KEY = 'orbit-foundry-drafts';
const FOUNDRY_PROVIDER_KEY = 'orbit-foundry-provider';
function readFoundryDrafts() {
  try { return JSON.parse(localStorage.getItem(FOUNDRY_DRAFTS_KEY) || '[]').filter(draft => draft?.name && Array.isArray(draft.tasks)); } catch { return []; }
}
function saveFoundryDraft(blueprint) {
  const drafts = [{ ...blueprint, savedAt: new Date().toISOString() }, ...readFoundryDrafts().filter(draft => draft.idea !== blueprint.idea)].slice(0, 5);
  try { localStorage.setItem(FOUNDRY_DRAFTS_KEY, JSON.stringify(drafts)); } catch { /* Drafts are a convenience only. */ }
  return drafts;
}
function folderSlug(value) {
  return String(value || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'new-project';
}
function FoundrySection({ title, children, hint }) {
  return <div className="panel foundry-card"><div className="foundry-card-title"><h3>{title}</h3></div>{hint && <p className="foundry-hint">{hint}</p>}{children}</div>;
}
function FoundryList({ items }) {
  return items?.length ? <ul className="foundry-list">{items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : null;
}
export function IdeaFoundry({ copy, providers = [], onCreated, onNavigate }) {
  const t = localeText;
  const language = typeof document !== 'undefined' && document.documentElement.lang === 'es' ? 'es' : 'en';
  const [idea, setIdea] = useState('');
  const [options, setOptions] = useState({ providers: [], suggestedParent: '' });
  const [provider, setProvider] = useState(() => { try { return localStorage.getItem(FOUNDRY_PROVIDER_KEY) || 'auto'; } catch { return 'auto'; } });
  const [forging, setForging] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [blueprint, setBlueprint] = useState(null);
  const [drafts, setDrafts] = useState(readFoundryDrafts);
  const [repoMode, setRepoMode] = useState('create');
  const [parentPath, setParentPath] = useState('');
  const [folderName, setFolderName] = useState('');
  const [startFirst, setStartFirst] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState('');
  const [launched, setLaunched] = useState(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef(null);
  const { isListening, toggleListening } = useVoiceInput(transcript => setIdea(current => current ? `${current} ${transcript}` : transcript));
  const canWriteCode = providers.some(item => item.available && item.mode === 'write');

  useEffect(() => {
    fetch('/api/foundry/options').then(response => response.json()).then(body => { setOptions(body); setParentPath(current => current || body.suggestedParent || ''); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!forging) return undefined;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [forging]);
  useEffect(() => { try { localStorage.setItem(FOUNDRY_PROVIDER_KEY, provider); } catch { /* Preference only. */ } }, [provider]);

  const openBlueprint = next => {
    setBlueprint(next);
    setFolderName(folderSlug(next.name));
    setLaunched(null);
    setLaunchError('');
  };
  const forge = async providerOverride => {
    if (!idea.trim()) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setForging(true); setElapsed(0); setError(null); setNotice('');
    try {
      const response = await fetch('/api/foundry/forge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal, body: JSON.stringify({ idea, language, provider: providerOverride || provider }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) { setError({ message: body.error || t('Could not draft the plan.', 'No se pudo generar el plan.'), canUseTemplate: body.canUseTemplate }); return; }
      openBlueprint(body.blueprint);
      setNotice(body.notice || '');
      setDrafts(saveFoundryDraft(body.blueprint));
    } catch (forgeError) {
      if (forgeError.name !== 'AbortError') setError({ message: forgeError.message, canUseTemplate: true });
    } finally { setForging(false); abortRef.current = null; }
  };
  const update = patch => setBlueprint(current => {
    const next = { ...current, ...patch };
    setDrafts(saveFoundryDraft(next));
    return next;
  });
  const updateTask = (index, patch) => update({ tasks: blueprint.tasks.map((task, position) => position === index ? { ...task, ...patch } : task) });
  const moveTask = (index, offset) => {
    const tasks = [...blueprint.tasks];
    const target = index + offset;
    if (target < 0 || target >= tasks.length) return;
    [tasks[index], tasks[target]] = [tasks[target], tasks[index]];
    update({ tasks });
  };
  const launch = async () => {
    setLaunching(true); setLaunchError('');
    try {
      const response = await fetch('/api/foundry/launch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ blueprint, repository: repoMode === 'create' ? { mode: 'create', parentPath, folderName } : { mode: 'none' } }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || t('Could not create the project.', 'No se pudo crear el proyecto.'));
      let runStarted = false;
      let runError = '';
      if (repoMode === 'create' && startFirst && canWriteCode) {
        const run = await fetch('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: body.project.id, provider: 'auto', prompt: body.firstPrompt, taskIndex: 0, taskTitle: body.project.tasks[0][0] }) });
        const runBody = await run.json().catch(() => ({}));
        runStarted = run.ok;
        runError = run.ok ? '' : runBody.error || '';
      }
      setLaunched({ project: body.project, runStarted, runError });
      onCreated?.();
    } catch (launchFailure) { setLaunchError(launchFailure.message); } finally { setLaunching(false); }
  };
  const copyPrompt = async () => {
    try { await navigator.clipboard.writeText(blueprint.firstPrompt); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* Clipboard may be blocked. */ }
  };

  const providerOptions = options.providers || [];
  const sparks = [
    [PawPrint, t('Dog Walkers On-Demand', 'Paseadores de perros bajo demanda'), t('On-demand dog walking app with live GPS tracking and weekly subscription billing.', 'Aplicación de paseadores de perros bajo demanda con GPS en vivo y suscripción semanal.')],
    [Scissors, t('Barber Booking & Payments', 'Reservas y pagos para barberías'), t('SaaS appointment booking and upfront deposit platform for barbershops and salons.', 'Plataforma SaaS de reservas y depósitos anticipados para barberías y salones.')],
    [FileCode, t('AI Contract Auditor', 'Auditor de contratos con IA'), t('AI agent that analyzes PDF contracts and flags unfair liability clauses.', 'Agente de IA que analiza contratos PDF y detecta cláusulas de responsabilidad injustas.')]
  ];
  const stack = blueprint ? Object.entries(blueprint.techStack || {}).filter(([key, value]) => key !== 'rationale' && value) : [];
  const stackLabels = { frontend: t('Frontend', 'Frontend'), backend: t('Backend', 'Backend'), database: t('Database', 'Base de datos'), auth: t('Sign-in', 'Inicio de sesión'), payments: t('Payments', 'Pagos'), hosting: t('Hosting', 'Alojamiento') };

  return <section className="foundry-container">
    <div className="foundry-hero">
      <div className="foundry-badge"><Lightbulb size={14}/><span>{t('IDEA FOUNDRY', 'LABORATORIO DE IDEAS')}</span></div>
      <h2>{t('Turn an idea into a project agents can build', 'Convierte una idea en un proyecto que los agentes puedan construir')}</h2>
      <p>{t('Describe the idea. Orbit drafts a first-version plan with scope, risks, a fitting stack, and agent-sized tasks. You edit everything, then Orbit creates a local Git repository with the plan and can start the first task.', 'Describe la idea. Orbit prepara un plan de primera versión con alcance, riesgos, un stack adecuado y tareas del tamaño de un agente. Lo editas todo y Orbit crea un repositorio Git local con el plan y puede iniciar la primera tarea.')}</p>
    </div>

    <div className="panel foundry-input-panel">
      <div className="foundry-input-header">
        <label htmlFor="foundry-idea-input"><strong>{t('Describe your idea', 'Describe tu idea')}</strong></label>
        <button type="button" className={`voice-button ${isListening ? 'listening' : ''}`} onClick={toggleListening}>{isListening ? <MicOff size={13}/> : <Mic size={13}/>}{isListening ? copy.listening : copy.dictate}</button>
      </div>
      <textarea id="foundry-idea-input" value={idea} maxLength={4000} onChange={event => setIdea(event.target.value)} rows={4} placeholder={t('Who has the problem, what they do today, and what your product would let them do. E.g. Vet clinics lose appointments to no-shows; send WhatsApp reminders and let owners reschedule in one tap.', 'Quién tiene el problema, qué hace hoy y qué le permitiría hacer tu producto. Ej.: Las clínicas veterinarias pierden citas por ausencias; enviar recordatorios por WhatsApp y permitir reprogramar con un toque.')}/>
      <div className="foundry-input-meta"><small>{idea.length}/4000</small></div>
      <div className="foundry-actions">
        <div className="foundry-examples">
          <small>{t('Examples:', 'Ejemplos:')}</small>
          {sparks.map(([Icon, label, value]) => <button key={label} type="button" onClick={() => setIdea(value)}><Icon size={13}/> {label}</button>)}
        </div>
        <div className="foundry-run">
          <label className="foundry-model">{t('Model', 'Modelo')}
            <select value={provider} onChange={event => setProvider(event.target.value)} disabled={forging}>
              <option value="auto">{providerOptions.length ? t(`Automatic (${providerOptions[0].label})`, `Automático (${providerOptions[0].label})`) : t('Automatic', 'Automático')}</option>
              {providerOptions.map(item => <option key={item.id} value={item.id}>{item.label}{item.local ? t(' · private', ' · privado') : ''}</option>)}
              <option value="template">{t('Template only (no AI)', 'Solo plantilla (sin IA)')}</option>
            </select>
          </label>
          {forging
            ? <button className="text-button" type="button" onClick={() => abortRef.current?.abort()}><X size={14}/> {t('Cancel', 'Cancelar')} · {elapsed}s</button>
            : <button className="new-button foundry-forge-btn" type="button" onClick={() => forge()} disabled={!idea.trim()}><Sparkles size={16}/>{t('Draft the plan', 'Crear el plan')}</button>}
        </div>
      </div>
      {!providerOptions.length && <p className="foundry-hint">{t('No AI model is connected, so Orbit can only offer a fill-in template. Connect one in Settings (Ollama keeps ideas on this computer).', 'No hay ningún modelo de IA conectado; Orbit solo puede ofrecer una plantilla para completar. Conecta uno en Ajustes (Ollama mantiene las ideas en este equipo).')}</p>}
      {error && <div className="run-notice error" role="alert">{error.message}{error.canUseTemplate && <> <button className="text-button" type="button" onClick={() => forge('template')}>{t('Use a template instead', 'Usar una plantilla')}</button></>}</div>}
    </div>

    {forging && <div className="foundry-loading-state" role="status"><div className="foundry-spinner"/><h3>{t('Drafting the plan…', 'Preparando el plan…')}</h3><p>{t('Local models and command-line agents can take a minute or two.', 'Los modelos locales y los agentes de terminal pueden tardar uno o dos minutos.')}</p></div>}

    {!blueprint && !forging && drafts.length > 0 && <div className="panel foundry-drafts">
      <p className="eyebrow">{t('RECENT PLANS ON THIS BROWSER', 'PLANES RECIENTES EN ESTE NAVEGADOR')}</p>
      <div>{drafts.map(draft => <button key={`${draft.name}-${draft.savedAt}`} type="button" onClick={() => { setIdea(draft.idea || ''); openBlueprint(draft); }}>{draft.name}<small>{formatLastUpdated(draft.savedAt)}</small></button>)}</div>
    </div>}

    {blueprint && !forging && <div className="foundry-result-wrapper">
      {notice && <div className="foundry-template-banner" role="status"><AlertCircle size={15}/> {notice}</div>}
      <div className="foundry-result-header">
        <div className="foundry-title-edit">
          <span className={`status ${blueprint.source === 'template' ? 'coral' : 'sky'}`}>{blueprint.source === 'template' ? t('TEMPLATE · NOT AN AI ANALYSIS', 'PLANTILLA · NO ES UN ANÁLISIS DE IA') : `${t('DRAFTED BY', 'CREADO CON')} ${String(blueprint.model || '').toUpperCase()}`}</span>
          <label className="sr-only" htmlFor="foundry-name">{t('Project name', 'Nombre del proyecto')}</label>
          <input id="foundry-name" className="foundry-name-input" value={blueprint.name} maxLength={40} onChange={event => { update({ name: event.target.value }); setFolderName(folderSlug(event.target.value)); }}/>
          <label className="sr-only" htmlFor="foundry-tagline">{t('Tagline', 'Eslogan')}</label>
          <input id="foundry-tagline" className="foundry-tagline-input" value={blueprint.tagline} maxLength={240} placeholder={t('One-sentence value proposition', 'Propuesta de valor en una frase')} onChange={event => update({ tagline: event.target.value })}/>
        </div>
      </div>
      {blueprint.notes?.map(note => <p key={note} className="foundry-hint">{note}</p>)}
      {blueprint.summary && <p className="foundry-summary-text">{blueprint.summary}</p>}
      {blueprint.problem && <p className="foundry-summary-text"><strong>{t('Problem: ', 'Problema: ')}</strong>{blueprint.problem}</p>}

      <div className="foundry-grid">
        {blueprint.targetUsers.length > 0 && <FoundrySection title={t('Target users', 'Usuarios objetivo')}><FoundryList items={blueprint.targetUsers}/></FoundrySection>}
        {blueprint.mvpScope.length > 0 && <FoundrySection title={t('First version', 'Primera versión')}><FoundryList items={blueprint.mvpScope}/></FoundrySection>}
        {blueprint.outOfScope.length > 0 && <FoundrySection title={t('Not yet', 'Todavía no')}><FoundryList items={blueprint.outOfScope}/></FoundrySection>}
        {blueprint.screens.length > 0 && <FoundrySection title={t('Screens', 'Pantallas')}><FoundryList items={blueprint.screens.map(screen => screen.purpose ? `${screen.name}: ${screen.purpose}` : screen.name)}/></FoundrySection>}
        {blueprint.dataModel.length > 0 && <FoundrySection title={t('Data model', 'Modelo de datos')}><FoundryList items={blueprint.dataModel.map(item => `${item.entity}: ${item.fields.join(', ')}`)}/></FoundrySection>}
        {(stack.length > 0 || blueprint.techStack?.rationale) && <FoundrySection title={t('Tech stack', 'Stack técnico')}><FoundryList items={stack.map(([key, value]) => `${stackLabels[key] || key}: ${value}`)}/>{blueprint.techStack.rationale && <p className="foundry-hint">{blueprint.techStack.rationale}</p>}</FoundrySection>}
        {(blueprint.monetization?.model || blueprint.monetization?.pricingHypothesis) && <FoundrySection title={t('Monetization', 'Monetización')} hint={t('A hypothesis to test, not market data.', 'Una hipótesis a validar, no datos de mercado.')}><FoundryList items={[blueprint.monetization.model, blueprint.monetization.pricingHypothesis && `${t('Price to test', 'Precio a probar')}: ${blueprint.monetization.pricingHypothesis}`, blueprint.monetization.rationale].filter(Boolean)}/></FoundrySection>}
        {blueprint.risks.length > 0 && <FoundrySection title={t('Risks', 'Riesgos')}><FoundryList items={blueprint.risks.map(item => item.mitigation ? `${item.risk} → ${item.mitigation}` : item.risk)}/></FoundrySection>}
        {blueprint.validation.length > 0 && <FoundrySection title={t('Validate demand', 'Validar la demanda')}><FoundryList items={blueprint.validation}/></FoundrySection>}
        {blueprint.metrics.length > 0 && <FoundrySection title={t('Success signals', 'Señales de éxito')}><FoundryList items={blueprint.metrics}/></FoundrySection>}
        {blueprint.competitorCategories.length > 0 && <FoundrySection title={t('Alternatives to research', 'Alternativas a investigar')} hint={t('Look these up yourself; the model has no web access.', 'Investígalas tú; el modelo no tiene acceso a internet.')}><FoundryList items={blueprint.competitorCategories}/></FoundrySection>}
      </div>

      <div className="panel foundry-tasks">
        <div className="foundry-card-title"><h3>{t('Build plan for agents', 'Plan de construcción para agentes')}</h3><small>{t('One reviewable change per task, in order. Deployment stays with you.', 'Un cambio revisable por tarea, en orden. El despliegue queda en tus manos.')}</small></div>
        <ol>
          {blueprint.tasks.map((task, index) => <li key={index} className="foundry-task">
            <div className="foundry-task-row">
              <input aria-label={t(`Task ${index + 1} title`, `Título de la tarea ${index + 1}`)} value={task.title} maxLength={120} onChange={event => updateTask(index, { title: event.target.value })}/>
              <div className="foundry-task-tools">
                <button type="button" className="icon-button" aria-label={t('Move up', 'Subir')} disabled={index === 0} onClick={() => moveTask(index, -1)}><ChevronUp size={14}/></button>
                <button type="button" className="icon-button" aria-label={t('Move down', 'Bajar')} disabled={index === blueprint.tasks.length - 1} onClick={() => moveTask(index, 1)}><ChevronDown size={14}/></button>
                <button type="button" className="icon-button" aria-label={t('Remove task', 'Quitar tarea')} disabled={blueprint.tasks.length === 1} onClick={() => update({ tasks: blueprint.tasks.filter((_, position) => position !== index) })}><X size={14}/></button>
              </div>
            </div>
            <textarea aria-label={t(`Task ${index + 1} details`, `Detalles de la tarea ${index + 1}`)} value={task.description} rows={2} maxLength={900} onChange={event => updateTask(index, { description: event.target.value })}/>
            {task.acceptance?.length > 0 && <ul className="foundry-acceptance">{task.acceptance.map(item => <li key={item}>{item}</li>)}</ul>}
          </li>)}
        </ol>
        {blueprint.tasks.length < 10 && <button type="button" className="text-button" onClick={() => update({ tasks: [...blueprint.tasks, { title: t('New task', 'Nueva tarea'), description: '', acceptance: [] }] })}><Plus size={14}/> {t('Add task', 'Añadir tarea')}</button>}
      </div>

      <div className="panel foundry-prompt-panel">
        <div className="foundry-card-title"><h3>{t('First instruction for the agent', 'Primera instrucción para el agente')}</h3><button type="button" className="text-button" onClick={copyPrompt}><Copy size={13}/> {copied ? t('Copied', 'Copiado') : t('Copy', 'Copiar')}</button></div>
        <textarea value={blueprint.firstPrompt} rows={3} maxLength={1500} onChange={event => update({ firstPrompt: event.target.value })}/>
      </div>

      {!launched ? <div className="panel foundry-launch">
        <h3>{t('Create the project', 'Crear el proyecto')}</h3>
        <label className="foundry-radio"><input type="radio" name="foundry-repo" checked={repoMode === 'create'} onChange={() => setRepoMode('create')}/> {t('Create a new local Git repository with this plan', 'Crear un repositorio Git local nuevo con este plan')}</label>
        {repoMode === 'create' && <div className="foundry-repo-fields">
          <label>{t('Parent folder', 'Carpeta padre')}<div className="path-field"><input value={parentPath} onChange={event => setParentPath(event.target.value)}/><button type="button" className="browse-button" aria-label={t('Choose folder', 'Elegir carpeta')} onClick={() => setPickerOpen(true)}><FolderOpen size={15}/></button></div></label>
          <label>{t('Folder name', 'Nombre de la carpeta')}<input value={folderName} maxLength={64} onChange={event => setFolderName(event.target.value)}/></label>
          <p className="foundry-hint">{t('Orbit creates', 'Orbit crea')} <code>{`${parentPath.replace(/\/$/, '')}/${folderName}`}</code> {t('with README.md, docs/PRODUCT_BRIEF.md, and a .gitignore, and makes the first commit.', 'con README.md, docs/PRODUCT_BRIEF.md y un .gitignore, y hace el primer commit.')}</p>
          <label className="foundry-check"><input type="checkbox" checked={startFirst && canWriteCode} disabled={!canWriteCode} onChange={event => setStartFirst(event.target.checked)}/> {canWriteCode ? t('Start the first task with an agent right away', 'Iniciar la primera tarea con un agente enseguida') : t('Connect Codex or Claude in Settings to start the first task automatically', 'Conecta Codex o Claude en Ajustes para iniciar la primera tarea automáticamente')}</label>
        </div>}
        <label className="foundry-radio"><input type="radio" name="foundry-repo" checked={repoMode === 'none'} onChange={() => setRepoMode('none')}/> {t('Only add the project to Orbit (connect an existing folder later)', 'Solo añadir el proyecto a Orbit (conectar una carpeta existente después)')}</label>
        {launchError && <p className="run-notice error" role="alert">{launchError}</p>}
        <button className="new-button foundry-launch-btn" type="button" onClick={launch} disabled={launching || !blueprint.name.trim() || (repoMode === 'create' && (!parentPath || !folderName))}><Rocket size={16}/>{launching ? t('Creating…', 'Creando…') : t('Create project', 'Crear proyecto')}</button>
      </div> : <div className="panel foundry-launched" role="status">
        <CheckCircle2 size={20}/>
        <div>
          <h3>{t(`${launched.project.name} is ready`, `${launched.project.name} está listo`)}</h3>
          <p>{launched.project.repoPath ? `${t('Repository', 'Repositorio')}: ${launched.project.repoPath}` : t('Connect its folder from Agents when you have one.', 'Conecta su carpeta desde Agentes cuando la tengas.')}</p>
          {launched.runStarted && <p>{t('An agent is working on the first task in an isolated branch.', 'Un agente trabaja en la primera tarea en una rama aislada.')}</p>}
          {launched.runError && <p className="run-notice error">{t('The first task did not start: ', 'La primera tarea no se inició: ')}{launched.runError}</p>}
          <div className="foundry-launched-actions">
            {launched.runStarted && <button className="new-button" type="button" onClick={() => onNavigate?.('agents')}>{t('Follow the agent', 'Seguir al agente')}</button>}
            <button className="text-button" type="button" onClick={() => onNavigate?.('projects')}>{t('Open projects', 'Abrir proyectos')}</button>
            <button className="text-button" type="button" onClick={() => { setBlueprint(null); setIdea(''); setLaunched(null); }}>{t('Start another idea', 'Empezar otra idea')}</button>
          </div>
        </div>
      </div>}
    </div>}
    {pickerOpen && <FolderPicker copy={copy} title={t('Where should the project folder go?', '¿Dónde debe ir la carpeta del proyecto?')} onClose={() => setPickerOpen(false)} onSelect={path => { setParentPath(path); setPickerOpen(false); }}/>}
  </section>;
}
