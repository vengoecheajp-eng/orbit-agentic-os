import { Activity, Bot, Check, CheckCircle2, ChevronDown, ChevronUp, Clock, Coins, Copy, FileCode, Layers, Mic, MicOff, Send, Sparkles, Square, Terminal, X } from 'lucide-react';
import { GithubLight, LocaleContext, beginnerNote, localeText, providerName, statusCopy, useDialogFocus, useLocaleText, useVoiceInput } from './ui-shared.jsx';
import { costStory, plainRoute } from '../run-ledger.mjs';
import { dictionaries } from './copy.jsx';
import { nextMove, plainProgress, whoDecides } from './work-state.mjs';
import { openedPlace } from '../desk-shell.mjs';
import { useContext, useEffect, useRef, useState } from 'react';

function BeginnerPath({ run, onMove }) {
  const progress = plainProgress(run);
  const move = nextMove(run);
  const stops = [
    ['You asked', 'Pediste'],
    ['Helper works', 'El ayudante trabaja'],
    ['Checks run', 'Pasan las pruebas'],
    ['You decide', 'Tú decides']
  ];
  const judge = whoDecides(run);
  return <div className="beginner-path" aria-label={localeText('Where this work is', 'En qué va este trabajo')}>
    <p>{beginnerNote(run)}</p>
    {judge && <p className="beginner-judge">{localeText(judge.en, judge.es)}</p>}
    <ol>{stops.map(([english, spanish], index) => <li key={english} className={progress.index > index ? 'done' : progress.index === index ? 'now' : ''}>{index + 1}. {localeText(english, spanish)}</li>)}</ol>
    {move && <button className="new-button beginner-next" type="button" onClick={() => onMove?.(move.does)}>{localeText(move.en, move.es)}</button>}
  </div>;
}
function helperStory(run) {
  const route = run.routeNote || plainRoute(run);
  const routes = {
    small: ['Orbit picked the helper on this computer because the task looks small.', 'Orbit eligió el ayudante de esta computadora porque la tarea se ve pequeña.'],
    careful: ['Orbit picked a stronger helper because this task needs more care.', 'Orbit eligió un ayudante más fuerte porque esta tarea pide más cuidado.'],
    chosen: ['You picked this helper.', 'Tú elegiste este ayudante.']
  };
  const cost = costStory(run);
  const costs = {
    local: ['It did not spend cloud money.', 'No gastó dinero de la nube.'],
    plan: ['This is part of your monthly plan, not a separate bill.', 'Esto va en tu plan mensual, no en una cuenta aparte.'],
    metered: [`About $${Number(cost.usd).toFixed(4)}.`, `Como $${Number(cost.usd).toFixed(4)}.`],
    unpriced: ['The words were counted, but Orbit does not know the price yet.', 'Se contaron las palabras, pero Orbit todavía no sabe el precio.']
  };
  const money = costs[cost.kind] ? ` ${localeText(...costs[cost.kind])}` : '';
  return `${localeText(...(routes[route] || routes.chosen))}${money}`;
}
function readableAgentUpdate(log) {
  if (!log) return '';
  const messages = log.split('\n').flatMap(line => {
    try {
      const event = JSON.parse(line);
      return event.type === 'item.completed' && event.item?.type === 'agent_message' && event.item.text ? [event.item.text] : [];
    } catch { return []; }
  });
  return messages.at(-1) || '';
}
function englishActivityText(value) {
  if (!value || typeof value !== 'string') return value;
  value = value.replace(/^ORBIT_QUESTION:\s*/i, '');
  const translations = [
    ['Inspeccionar estado de Git y rama', 'Inspect Git status and branch'],
    ['Ejecutar pruebas del proyecto', 'Run project tests'],
    ['Compilar proyecto para producción', 'Build project for production'],
    ['Verificar reglas de código (linter)', 'Check code rules (linter)'],
    ['Comprobar tipos de TypeScript', 'Check TypeScript types'],
    ['Instalar paquetes y dependencias', 'Install packages and dependencies'],
    ['Examinar archivos y configuración', 'Inspect files and configuration'],
    ['Plan de acción del agente', 'Agent action plan'],
    ['Mensaje del Agente', 'Agent update'],
    ['Ejecución Detenida', 'Run stopped'],
    ['El usuario detuvo la ejecución del agente.', 'The user stopped this agent run.'],
    ['Proceso detenido por el usuario', 'Run stopped by user'],
    ['Ejecutando:', 'Running:'],
    ['Listo:', 'Completed:'],
    ['Editando:', 'Editing:'],
    ['Modificando ', 'Editing '],
    ['Leyendo ', 'Reading ']
  ];
  return translations.reduce((text, [from, to]) => text.replaceAll(from, to), value);
}
function ActivityStepItem({ step, isLast }) {
  const language = useContext(LocaleContext);
  const localeText = useLocaleText();
  const [showOutput, setShowOutput] = useState(false);
  const activityText = value => language === 'en' ? englishActivityText(value) : value;

  const getIcon = () => {
    switch (step.type) {
      case 'plan':
      case 'message':
        return '💬';
      case 'command':
        return '⚡';
      case 'file':
        return '🛠️';
      case 'stopped':
        return '⏹';
      default:
        return '🔹';
    }
  };

  const getBadge = () => {
    switch (step.status) {
      case 'completed':
        return <span className="step-badge completed">✓ {localeText('Ready', 'Listo')}</span>;
      case 'running':
        return <span className="step-badge running">● {localeText('Running…', 'Ejecutando…')}</span>;
      case 'failed':
        return <span className="step-badge failed">✕ {localeText('Error', 'Error')}</span>;
      case 'cancelled':
        return <span className="step-badge cancelled">⏹ {localeText('Stopped', 'Detenido')}</span>;
      default:
        return null;
    }
  };

  const isCommand = step.type === 'command';

  return (
    <div className="activity-timeline-item">
      {!isLast && <div className="activity-timeline-connector" />}
      <div className={`activity-step-icon-wrap ${step.type || 'default'}`}>
        {getIcon()}
      </div>
      <div className="activity-step-body">
        <div className="activity-step-top">
          <strong className="activity-step-title">{activityText(step.title)}</strong>
          {getBadge()}
        </div>
        <p className={`activity-step-detail ${isCommand ? 'code-font' : ''}`}>
          {isCommand ? `$ ${step.detail}` : activityText(step.detail)}
        </p>

        {step.output && (
          <div>
            <button
              type="button"
              className="activity-output-btn"
              onClick={() => setShowOutput(!showOutput)}
            >
              {showOutput ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            {showOutput ? localeText('Hide output', 'Ocultar salida') : localeText('View command output', 'Ver salida del comando')}
            </button>
            {showOutput && (
              <pre className="activity-output-preview">{step.output}</pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
export function RunMonitor({ run, providers = [], onClose, onOpenRun = null, onOpenPackages = null, copy = dictionaries.en }) {
  const dialogRef = useDialogFocus(onClose);
  const localeText = useLocaleText();
  const draftKey = `orbit-run-composer:${run.id}`;
  const [savedDraft] = useState(() => { try { return JSON.parse(sessionStorage.getItem(draftKey) || '{}'); } catch { return {}; } });
  const cleanAgentText = (value, isQuestion = false) => {
    let text = String(value || '').trim();
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const parsed = JSON.parse(text);
        if (typeof parsed === 'string') text = parsed;
        else if (parsed && typeof parsed === 'object') text = String(parsed.question || parsed.result || parsed.content || parsed.text || text);
        else break;
      } catch { break; }
    }
    // Older question records retained the stream envelope's closing delimiter.
    if (isQuestion) text = text.replace(/"\}\}\s*$/, '');
    return text.replace(/\\r\\n|\\n/g, '\n').replace(/\\"/g, '"').replace(/^ORBIT_QUESTION:\s*/i, '');
  };
  const text = {
    noFormattedLog: localeText('No formatted logs are available yet.', 'Aún no hay registros formateados disponibles.'), noLog: localeText('No output recorded yet.', 'Aún no hay salida registrada.'), voiceUnsupported: localeText('Your browser does not support voice recognition.', 'Tu navegador no admite reconocimiento de voz.'), stopConfirm: localeText('Stop this agent run now?', '¿Detener la ejecución del agente ahora mismo?'), stopped: localeText('Run stopped.', 'Ejecución detenida.'), couldNotStop: localeText('Could not stop the run.', 'No se pudo detener la ejecución.'), stopError: localeText('Error while stopping the run.', 'Error al detener la ejecución.'), terminalOpened: localeText('Opened on this computer.', 'Abierto en esta computadora.'), couldNotOpenTerminal: localeText('Could not open a window.', 'No se pudo abrir una ventana.'), terminalError: localeText('Error while opening a window.', 'Error al abrir una ventana.'), replySent: localeText('Reply sent. The agent is continuing.', 'Respuesta enviada. El agente continúa trabajando.'), couldNotReply: localeText('Could not send reply.', 'No se pudo enviar la respuesta.'), sending: localeText('Sending to', 'Enviando a'), instructionSent: localeText('Instruction sent to', 'Instrucción enviada a'), agentContinuing: localeText('The agent is continuing.', 'El agente continúa trabajando.'), instructionError: localeText('Could not send instruction.', 'Error al enviar la instrucción.'), close: localeText('Close run monitor', 'Cerrar monitor de ejecución'), eyebrow: localeText('CONTINUOUS CHAT & CONTROL PLANE', 'CHAT CONTINUO Y CONTROL PLANE'), model: localeText('Active model:', 'Modelo activo:'), changeModel: localeText('Change active model', 'Cambiar modelo activo'), stop: localeText('Stop agent', 'Parar agente'), stopping: localeText('Stopping…', 'Deteniendo…'), openTerminal: localeText('Open in macOS Terminal', 'Abrir en Terminal de macOS'), openTerminalHint: localeText('Open a macOS Terminal window in this folder', 'Abrir una ventana de Terminal en macOS en esta carpeta'), chat: localeText('Chat & progress', 'Chat y progreso'), terminal: localeText('Live Terminal Console', 'Consola de Terminal en vivo'), you: localeText('You', 'Tú'), agent: localeText('Agent', 'Agente'), currentStep: localeText('Current step:', 'Paso en curso:'), workingIsolated: localeText('Agent is working in an isolated environment…', 'El agente trabaja en un entorno aislado…'), timeline: localeText('Live progress timeline', 'Línea de progreso en vivo'), live: localeText('Live', 'En ejecución'), starting: localeText('Starting agent and preparing environment…', 'Iniciando el agente y preparando el entorno…'), noSteps: localeText('No detailed steps recorded.', 'Sin pasos detallados registrados.'), changedFiles: localeText('Changed files', 'Archivos modificados'), summary: localeText('Agent summary', 'Resumen del agente'), agentNeedsReply: localeText('The agent needs your reply', 'El agente solicita tu respuesta'), confirmationNeeded: localeText('Confirmation is required to continue.', 'Se requiere confirmación para continuar.'), replyPlaceholder: localeText('Write your clarification here…', 'Escribe tu aclaración aquí…'), sendReply: localeText('Send reply', 'Enviar respuesta'), clean: localeText('Clean', 'Limpio'), formattedOutput: localeText('View clean, formatted output', 'Ver salida limpia y formateada'), rawOutput: localeText('View raw JSON output', 'Ver flujo JSON sin procesar'), copied: localeText('Copied', 'Copiado'), copy: localeText('Copy', 'Copiar'), openMacos: localeText('Open in macOS', 'Abrir en macOS'), runningPrompt: localeText('The agent is working… You can write to redirect or adjust the task…', 'El agente está trabajando… Puedes escribir para redirigir o ajustar la tarea…'), followUpPlaceholder: localeText('Write your next instruction to continue in this same chat (Cmd/Ctrl+Enter to send)…', 'Escribe tu siguiente instrucción para continuar en este mismo chat (Cmd/Ctrl+Enter para enviar)…'), changeNextModel: localeText('Change AI model for the next instruction', 'Cambiar modelo de IA para la siguiente instrucción'), stopDictation: localeText('Stop dictation', 'Detener dictado'), dictate: localeText('Dictate instruction by voice', 'Dictar instrucción por voz'), sendInstruction: localeText('Send instruction', 'Enviar instrucción'), sendInstructionHint: localeText('Send instruction to the agent (Cmd/Ctrl+Enter)', 'Enviar instrucción al agente (Cmd/Ctrl+Enter)'), activeAgent: localeText('Agent active · a new instruction redirects it immediately', 'Agente activo · una nueva instrucción lo redirige de inmediato'), workingBranch: localeText('Working on branch', 'Trabajando en rama'), keyboardHint: localeText('Cmd/Ctrl+Enter to send · Enter for a new line', 'Cmd/Ctrl+Enter para enviar · Enter para nueva línea')
  };
  const [viewMode, setViewMode] = useState('summary');
  const [termMode, setTermMode] = useState('formatted');
  const [selectedProvider, setSelectedProvider] = useState(savedDraft.provider || run.provider || 'codex');
  const [selectedModel, setSelectedModel] = useState(savedDraft.model || run.model || 'auto');
  const [nextExecutionMode, setNextExecutionMode] = useState(run.executionMode || (run.localMode === 'plan' && !run.worktreePath ? 'plan' : 'code'));
  const [stopping, setStopping] = useState(false);
  const [copiedLog, setCopiedLog] = useState(false);
  const [terminalNotice, setTerminalNotice] = useState('');
  const [replyNotice, setReplyNotice] = useState('');
  const [followUp, setFollowUp] = useState(savedDraft.text || '');
  const [followUpNotice, setFollowUpNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [reviewMode, setReviewMode] = useState(run.review?.mode || 'off');
  const [reviewProvider, setReviewProvider] = useState(run.review?.provider || '');
  const [reviewModel, setReviewModel] = useState(run.review?.model || 'auto');
  const [reviewing, setReviewing] = useState(false);
  const [reviewNotice, setReviewNotice] = useState('');
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const { isListening, toggleListening } = useVoiceInput(transcript => setFollowUp(current => current ? `${current} ${transcript}` : transcript));
  const terminalEndRef = useRef(null);
  const chatEndRef = useRef(null);
  const scrollAreaRef = useRef(null);
  const followsLiveOutputRef = useRef(true);

  useEffect(() => {
    try { sessionStorage.setItem(draftKey, JSON.stringify({ text: followUp, provider: selectedProvider, model: selectedModel })); } catch {}
  }, [draftKey, followUp, selectedProvider, selectedModel]);

  const [status, explanation] = statusCopy(run.status);
  const result = cleanAgentText(run.result || readableAgentUpdate(run.log));
  const failureDetail = run.status === 'failed' ? String(run.error || run.log || '').trim().slice(-800) : '';
  const formattedOutput = run.formattedLog || run.log || text.noFormattedLog;
  const technicalOutput = run.log || run.error || text.noLog;
  const activeTerminalContent = termMode === 'formatted' ? formattedOutput : technicalOutput;
  const selectedProviderInfo = providers.find(item => item.id === selectedProvider);
  const followUpModels = selectedProviderInfo?.models || [];
  const setFollowUpProvider = nextProvider => {
    setSelectedProvider(nextProvider);
    setSelectedModel('auto');
  };
  const reviewerProviders = providers.filter(item => ['local', 'gemini', 'deepseek', 'groq', 'mistral', 'xai', 'nvidia'].includes(item.id) && item.available);
  const selectedReviewer = reviewerProviders.find(item => item.id === reviewProvider);
  const reviewerProviderIds = reviewerProviders.map(item => item.id).join('|');
  useEffect(() => {
    if (reviewProvider && !reviewerProviders.some(item => item.id === reviewProvider)) {
      setReviewProvider('');
      setReviewModel('auto');
    }
  }, [reviewProvider, reviewerProviderIds]);
  const startIndependentReview = async () => {
    if (reviewing) return;
    if (!selectedReviewer) {
      setReviewNotice(localeText('Select a connected reviewer before starting. Orbit will not silently choose a cloud or paid model.', 'Selecciona un revisor conectado antes de comenzar. Orbit no elegirá silenciosamente un modelo cloud o de pago.'));
      return;
    }
    setReviewing(true); setReviewNotice('');
    const request = async cloudConsent => fetch(`/api/runs/${run.id}/review`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: reviewMode, provider: reviewProvider, model: reviewModel === 'auto' ? undefined : reviewModel, cloudConsent })
    });
    try {
      let response = await request(false);
      let body = await response.json().catch(() => ({}));
      if (response.status === 409 && body.requiresCloudConsent) {
        const allowed = window.confirm(localeText('This sends minimized review evidence after Orbit applies best-effort secret detection and redaction. It does not intentionally send your full repository or chat history. Review the selected provider’s privacy terms before continuing. Continue?', 'Esto envía evidencia mínima de revisión después de que Orbit aplica detección y redacción de secretos con el mejor esfuerzo. No envía intencionalmente el repositorio completo ni el historial del chat. Revisa las condiciones de privacidad del proveedor seleccionado antes de continuar. ¿Continuar?'));
        if (!allowed) { setReviewNotice(localeText('Cloud review was not started.', 'La revisión cloud no se inició.')); return; }
        response = await request(true); body = await response.json().catch(() => ({}));
      }
      if (!response.ok) throw new Error(body.error || localeText('Independent review could not finish.', 'La revisión independiente no pudo completarse.'));
      setReviewNotice(body.review?.status === 'approved'
        ? localeText('Independent review approved the current evidence.', 'La revisión independiente aprobó la evidencia actual.')
        : localeText('Independent review completed. Review its findings before merging.', 'La revisión independiente terminó. Revisa sus hallazgos antes de fusionar.'));
      onOpenRun?.(run.id);
    } catch (error) { setReviewNotice(error.message); }
    finally { setReviewing(false); }
  };

  const updateLiveFollowState = event => {
    const element = event.currentTarget;
    followsLiveOutputRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 72;
    setShowJumpToLatest(!followsLiveOutputRef.current);
  };

  useEffect(() => {
    const scrollArea = scrollAreaRef.current;
    if (!scrollArea || !followsLiveOutputRef.current) return;
    scrollArea.scrollTop = scrollArea.scrollHeight;
  }, [run.log, run.steps, run.messages, run.status, viewMode]);

  const stopRun = async () => {
    if (!confirm(text.stopConfirm)) return;
    setStopping(true);
    try {
      const res = await fetch(`/api/runs/${run.id}/stop`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setTerminalNotice(`⏹ ${text.stopped}`);
      } else {
        alert(data.error || text.couldNotStop);
      }
    } catch (err) {
      alert(err.message || text.stopError);
    }
    setStopping(false);
  };

  const continueRun = async () => {
    setTerminalNotice('');
    try {
      const response = await fetch(`/api/runs/${run.id}/continue`, { method: 'POST' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || localeText('Could not continue.', 'No se pudo continuar.'));
      setTerminalNotice(localeText('Continuing from the same copy.', 'Sigue desde la misma copia.'));
    } catch (error) {
      setTerminalNotice(error.message);
    }
  };

  const openOsTerminal = async (mode = 'workspace') => {
    try {
      const res = await fetch(`/api/runs/${run.id}/open-terminal`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) });
      const data = await res.json();
      if (res.ok) {
        const place = openedPlace(data.method);
        setTerminalNotice(localeText(`Opened in ${place.en}.`, `Abierto en ${place.es}.`));
        setTimeout(() => setTerminalNotice(''), 4000);
      } else {
        alert(data.error || text.couldNotOpenTerminal);
      }
    } catch (err) {
      alert(err.message || text.terminalError);
    }
  };

  const approveMissingDependency = async () => {
    const dependency = run.missingDependency;
    if (!dependency || sending) return;
    setSending(true);
    setReplyNotice('Approving dependency and continuing the agent…');
    try {
      const response = await fetch(`/api/runs/${run.id}/reply`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reply: `I approve adding ${dependency} to package.json and installing it in this isolated workspace. Continue the task and verify the build.` })
      });
      const body = await response.json();
      if (!response.ok) { setReplyNotice(body.error || text.couldNotReply); return; }
      setReplyNotice(text.replySent);
    } catch (err) {
      setReplyNotice(err.message || text.couldNotReply);
    } finally { setSending(false); }
  };

  const sendFollowUp = async event => {
    if (event) event.preventDefault();
    if (!followUp.trim() || sending) return;
    const instructionToSend = followUp.trim();
    const isReply = run.status === 'awaiting_input';
    setSending(true);
    setFollowUpNotice(`${text.sending} ${selectedProvider}…`);
    try {
      const payload = isReply
        ? { reply: instructionToSend }
        : { instruction: instructionToSend, provider: selectedProvider, model: selectedModel === 'auto' ? undefined : selectedModel, executionMode: nextExecutionMode };
      const request = cloudConsent => fetch(`/api/runs/${run.id}/${isReply ? 'reply' : 'follow-up'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cloudConsent ? { ...payload, cloudConsent: true } : payload)
      });
      let response = await request(false);
      let body = await response.json().catch(() => ({}));
      if (!isReply && response.status === 409 && body.requiresCloudConsent) {
        const allowed = window.confirm(localeText('The next model is cloud-based. Orbit will send your new instruction and limited project context, not your full repository, credentials, or hidden agent reasoning. Continue?', 'El siguiente modelo está en la nube. Orbit enviará tu nueva instrucción y contexto limitado del proyecto, no el repositorio completo, credenciales ni razonamiento oculto del agente. ¿Continuar?'));
        if (!allowed) {
          setFollowUpNotice(localeText('Model change was not started.', 'El cambio de modelo no se inició.'));
          return;
        }
        response = await request(true);
        body = await response.json().catch(() => ({}));
      }
      if (!response.ok) {
        setFollowUpNotice(body.error || text.instructionError);
        return;
      }
      setFollowUp(current => current.trim() === instructionToSend ? '' : current);
      setFollowUpNotice(isReply ? text.replySent : `${text.instructionSent} ${selectedProvider}. ${text.agentContinuing}`);
      setTimeout(() => setFollowUpNotice(''), 4000);
    } catch (err) {
      setFollowUpNotice(err.message || text.instructionError);
    } finally { setSending(false); }
  };

  const review = run.review || { mode: 'off', status: 'not_requested' };
  const reviewRequired = review.mode === 'required';
  const canMerge = run.gateStatus === 'verified_ready' && Boolean(run.branch && run.worktreePath)
    && (!reviewRequired || (review.status === 'approved' && review.evidenceCoverage?.complete === true));
  const canOpenInteractiveTerminal = ['codex', 'claude'].includes(run.provider) && run.status !== 'running';
  const conversationMessages = run.messages && run.messages.length > 0
    ? run.messages
    : [{ id: 'm-0', role: 'user', content: run.prompt, createdAt: run.createdAt }];

  return (
    <div className="modal-backdrop">
      <section ref={dialogRef} className="modal run-monitor chat-enhanced" role="dialog" aria-modal="true" aria-label={run.projectName}>
        <button className="close" onClick={onClose} aria-label={text.close}><X size={18}/></button>

        <div className="run-monitor-inner-head">
          <p className="eyebrow">{text.eyebrow}</p>
          <h2 style={{ margin: '4px 0 10px' }}>{run.projectName}</h2>

          <div className="run-monitor-topbar" style={{ marginBottom: 8 }}>
            <div className="run-meta">
              <span className={`run-status ${run.status}`}/>
              <strong>{status}</strong>
              <div className="chat-model-selector" style={{ background: '#fff', marginLeft: 4 }}>
                <span className="chat-model-label">{text.model}</span>
                <strong>{providerName(run.provider)} · {run.model || 'Default model'}</strong>
              </div>
              {run.concurrent && (
                <span className="collision-badge" title={`Running concurrently with: ${(run.concurrentWith || []).join(', ')}`}>
                  ⚡ {copy.concurrentBadge || 'Concurrent'}
                </span>
              )}
              {run.skillName && (
                <span className="run-skill-badge" title={run.skillRuntime?.mode === 'native_project_skill' ? 'Native project skill package' : 'Approved skill package in model context'}>
                  <Sparkles size={12}/> {run.skillName} · {run.skillRuntime?.mode === 'native_project_skill' ? 'native' : 'context'}
                </span>
              )}
              {run.usage?.total_tokens ? (
                <span className="token-pill-badge" title={`Prompt: ${run.usage.prompt_tokens?.toLocaleString()} · ${localeText('Output', 'Salida')}: ${run.usage.completion_tokens?.toLocaleString()}`}>
                  <Coins size={12}/> {run.usage.total_tokens.toLocaleString()} tokens {run.estimatedCostUsd > 0 ? `· ~$${run.estimatedCostUsd.toFixed(4)}` : run.provider === 'local' ? '· local' : '· cost unavailable'}
                </span>
              ) : null}
            </div>

            <div className="monitor-actions-cluster">
              {run.status === 'running' && (
                <button
                  className="monitor-stop-btn"
                  type="button"
                  onClick={stopRun}
                  disabled={stopping}
                  title={text.stopConfirm}
                >
                  <Square size={12} fill="currentColor"/> {stopping ? text.stopping : text.stop}
                </button>
              )}
              <button
                className="monitor-terminal-btn"
                type="button"
                onClick={() => openOsTerminal('workspace')}
                title={localeText('Open this work in a window on this computer.', 'Abrir este trabajo en una ventana de esta computadora.')}
              >
                <Terminal size={13}/> {localeText('Open here', 'Abrir aquí')}
              </button>
              {canOpenInteractiveTerminal && <button className="monitor-terminal-btn" type="button" onClick={() => openOsTerminal('agent')} title={localeText('Open a new interactive agent chat in Terminal with this run’s context.', 'Abrir un nuevo chat interactivo del agente en Terminal con el contexto de esta ejecución.')}>
                <Bot size={13}/> {localeText('Start Terminal chat', 'Iniciar chat en Terminal')}
              </button>}
            </div>
          </div>
          {/* The console needs the height that these explanations take. */}
          {viewMode !== 'terminal' && <>
            <BeginnerPath run={run} onMove={kind => {
              if (kind === 'packages') { onOpenPackages?.(); return; }
              const target = kind === 'answer' ? 'orbit-answer' : kind === 'decide' ? 'orbit-decide' : kind === 'look' ? 'orbit-look' : '';
              if (target) document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              if (kind === 'answer') document.querySelector('#orbit-answer textarea')?.focus();
              if (kind === 'resume') continueRun();
            }}/>
            <GithubLight projectId={run.projectId} head={run.verification?.headCommit || ''} onStarted={() => setTerminalNotice(localeText('The helper is starting on a copy. Your project is not changed yet.', 'El ayudante empieza en una copia. Tu proyecto todavía no cambia.'))}/>
            <p className="helper-story">{helperStory(run)}</p>
          </>}
          {run.interrupted && <button className="new-button" type="button" onClick={continueRun}>{localeText('Continue from the same copy', 'Seguir desde la misma copia')}</button>}
          {run.pipeline && run.pipelineStages && (
            <div className="pipeline-monitor-banner">
              <div className="pipeline-monitor-title">
                <Layers size={14}/>
                <strong>{run.routeReason || 'Pipeline Relay'}</strong>
              </div>
              <div className="pipeline-stages-stepper">
                {run.pipelineStages.map((stage, idx) => (
                  <div key={stage.id || idx} className={`pipeline-step-node ${stage.status}`}>
                    <div className="step-node-header">
                      {stage.status === 'completed' ? <CheckCircle2 size={14} className="step-icon done"/> : stage.status === 'running' ? <Activity size={14} className="step-icon spin"/> : <Clock size={14} className="step-icon pending"/>}
                      <span className="step-node-name">{idx + 1}. {stage.name}</span>
                    </div>
                    <div className="step-node-meta">
                      <em>{stage.provider}</em>
                      <span className={`stage-status-tag ${stage.status}`}>{stage.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <nav className="monitor-view-tabs" style={{ margin: '8px 0 0' }}>
            <button
              type="button"
              className={viewMode === 'summary' ? 'monitor-tab active' : 'monitor-tab'}
              onClick={() => setViewMode('summary')}
            >
              💬 {text.chat}
            </button>
            <button
              type="button"
              className={viewMode === 'terminal' ? 'monitor-tab active' : 'monitor-tab'}
              onClick={() => setViewMode('terminal')}
            >
              <Terminal size={13}/> {text.terminal} {run.status === 'running' && <span className="tab-live-badge">{text.live}</span>}
            </button>
          </nav>
          {result && viewMode === 'summary' && (
            <section className="monitor-summary-preview" aria-label="Latest agent summary">
              <span>{text.summary}</span>
              <p>{result}</p>
            </section>
          )}
        </div>

        <div ref={scrollAreaRef} className="chat-scroll-area" onScroll={updateLiveFollowState}>
          {terminalNotice && <p className="run-notice" style={{ margin: '8px 0 14px' }}>{terminalNotice}</p>}

          {viewMode === 'summary' ? (
            <div className="chat-thread">
              {/* Conversation History */}
              {conversationMessages.map((msg, index) => {
                const isUser = msg.role === 'user';
                return (
                  <div key={msg.id || index} className={`chat-turn-card ${isUser ? 'user' : 'agent'}`}>
                    <div className="chat-turn-header">
                      <span className="chat-turn-author">
                        {isUser ? (
                          <>
                            <span style={{ fontSize: 13 }}>👤</span> <strong>{text.you}</strong>
                            {msg.provider && <span className="chat-provider-tag">{msg.provider}</span>}
                          </>
                        ) : (
                          <>
                            <Bot size={15} color="#6366f1"/> <strong>{text.agent} ({msg.provider || run.provider})</strong>
                          </>
                        )}
                      </span>
                      {msg.createdAt && (
                        <span className="chat-turn-time">{new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      )}
                    </div>
                    <p className="chat-turn-text">{msg.role === 'user' ? (msg.content || msg.text) : cleanAgentText(msg.content || msg.text)}</p>
                  </div>
                );
              })}

              {/* Active / Current Agent Response & Work Card */}
              <div className="chat-turn-card agent">
                <div className="chat-turn-header">
                  <span className="chat-turn-author">
                    <Bot size={15} color="#6366f1"/> <strong>{text.agent} ({run.provider})</strong>
                    {run.model && <small style={{ color: '#86868b', fontSize: 11, marginLeft: 4 }}>({run.model})</small>}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`run-status ${run.status}`} style={{ margin: 0 }}/>
                    <small style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b' }}>{status}</small>
                  </div>
                </div>

                {/* Live Step banner if running */}
                {run.status === 'running' && (
                  <div className="live-activity-stream" style={{ margin: '8px 0 12px' }}>
                    <span className="live-pulse-dot" />
                    <span className="live-activity-label">{text.currentStep}</span>
                    <span className="live-activity-text">
                      {run.currentStep?.detail || text.workingIsolated}
                    </span>
                  </div>
                )}

                {run.status === 'failed' && (
                  <div className="run-failure-summary" id="orbit-look">
                    <strong>{localeText('Nothing is waiting for approval', 'No hay nada esperando aprobación')}</strong>
                    <p>{explanation}</p>
                    {failureDetail && <details>
                      <summary>{localeText('View the technical reason', 'Ver el motivo técnico')}</summary>
                      <pre>{failureDetail}</pre>
                    </details>}
                  </div>
                )}

                {/* Activity Steps Timeline */}
                {run.steps && run.steps.length > 0 ? (
                  <div className="activity-timeline-section" style={{ margin: '10px 0 6px', paddingTop: 8 }}>
                    <div className="activity-timeline-header">
                      <span className="activity-timeline-title">{text.timeline}</span>
                      {run.status === 'running' && (
                        <span className="activity-live-tag">
                          <span className="live-pulse-dot" style={{ width: 6, height: 6 }} /> {text.live}
                        </span>
                      )}
                    </div>
                    <div className="activity-timeline">
                      {run.steps.map((st, idx) => (
                        <ActivityStepItem key={st.id || idx} step={st} isLast={idx === run.steps.length - 1} />
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="activity-timeline-empty">
                    {run.status === 'running' ? text.starting : text.noSteps}
                  </p>
                )}

                {/* Changed Files */}
                {run.changedFiles && run.changedFiles.length > 0 && (
                  <div style={{ marginTop: 12, padding: '10px 12px', background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <FileCode size={13}/> {text.changedFiles} ({run.changedFiles.length})
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {run.changedFiles.map(f => (
                        <span key={f} style={{ font: '10.5px "DM Mono", monospace', background: '#fff', border: '1px solid #cbd5e1', padding: '2px 7px', borderRadius: 5, color: '#334155' }}>
                          {f}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <section className="run-delivery-evidence" aria-label={localeText('Delivery evidence', 'Evidencia de entrega')}>
                  <div className="run-delivery-head">
                    <div><p className="eyebrow">{localeText('DELIVERY EVIDENCE', 'EVIDENCIA DE ENTREGA')}</p><strong>{localeText('What Orbit can prove for this run', 'Lo que Orbit puede comprobar de esta ejecución')}</strong></div>
                    <span className={`delivery-gate ${run.gateStatus || 'needs_attention'}`}>{run.gateStatus === 'verified_ready' ? '✓ Verified' : run.gateStatus === 'needs_attention' ? 'Human review needed' : run.gateStatus || 'Pending'}</span>
                  </div>
                  <p>{run.gateMessage || localeText('The agent is still collecting delivery evidence.', 'El agente aún está recopilando evidencia de entrega.')}</p>
                  <div className="delivery-checks">
                    {['build', 'tests', 'visualQA'].map(key => <span key={key} className={`delivery-check ${run.gateChecks?.[key] || 'none'}`}>{key === 'visualQA' ? 'Visual QA' : key[0].toUpperCase() + key.slice(1)}: {run.gateChecks?.[key] || localeText('not run', 'sin ejecutar')}</span>)}
                  </div>
                  <div className="independent-review-panel">
                    <div className="review-panel-heading"><div><strong>{localeText('Independent review', 'Revisión independiente')}</strong><small>{localeText('Optional second opinion. Required mode blocks merge until a current reviewer approves.', 'Segunda opinión opcional. El modo obligatorio bloquea la fusión hasta que un revisor actual apruebe.')}</small></div>{review.status !== 'not_requested' && <span className={`review-status ${review.status}`}>{review.status.replace('_', ' ')}</span>}</div>
                    <div className="review-controls">
                      <select value={reviewMode} onChange={event => setReviewMode(event.target.value)} aria-label="Independent review policy"><option value="off">{localeText('Off', 'Desactivada')}</option><option value="advisory">{localeText('Advisory', 'Consultiva')}</option><option value="required">{localeText('Required before merge', 'Obligatoria antes de fusionar')}</option></select>
                      {reviewMode !== 'off' && <><select value={selectedReviewer ? reviewProvider : ''} onChange={event => { setReviewProvider(event.target.value); setReviewModel('auto'); }} aria-label="Independent reviewer provider" disabled={!reviewerProviders.length}><option value="" disabled>{reviewerProviders.length ? localeText('Select reviewer…', 'Seleccionar revisor…') : localeText('No reviewer connected', 'Ningún revisor conectado')}</option>{reviewerProviders.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select><input list={`review-models-${run.id}`} value={reviewModel === 'auto' ? '' : reviewModel} onChange={event => setReviewModel(event.target.value || 'auto')} aria-label="Independent reviewer model" placeholder={selectedReviewer?.activeModel || localeText('Select a reviewer first', 'Selecciona primero un revisor')} disabled={!selectedReviewer}/><datalist id={`review-models-${run.id}`}>{(selectedReviewer?.models || []).map(model => <option key={model.id} value={model.id}>{model.label || model.id}</option>)}</datalist><button type="button" className="text-button" disabled={reviewing || !selectedReviewer} onClick={startIndependentReview}>{reviewing ? localeText('Reviewing…', 'Revisando…') : localeText('Run review', 'Revisar')}</button></>}
                    </div>
                    {reviewMode !== 'off' && !reviewerProviders.length && <p className="review-required-note">{localeText('No read-only reviewer is connected. Connect Ollama or explicitly configure a supported cloud reviewer in Settings.', 'No hay un revisor de solo lectura conectado. Conecta Ollama o configura explícitamente un revisor cloud compatible en Ajustes.')}</p>}
                    {reviewMode !== 'off' && reviewerProviders.length > 0 && !selectedReviewer && <p className="review-required-note">{localeText('Choose the visible reviewer you want to use. Cloud reviewers require a separate privacy confirmation.', 'Elige el revisor visible que quieres usar. Los revisores cloud requieren una confirmación de privacidad adicional.')}</p>}
                    {review.summary && <p className="review-summary">{review.summary}</p>}
                    {review.evidenceCoverage?.complete === false && <p className="review-required-note">{localeText('Evidence coverage is incomplete. Protected, sensitive, unsupported, oversized, or bounded content was omitted and has not been reviewed.', 'La cobertura de evidencia está incompleta. Se omitió contenido protegido, sensible, no compatible, demasiado grande o limitado, y no se ha revisado.')}</p>}
                    {review.findings?.length > 0 && <ul className="review-findings">{review.findings.map((finding, index) => <li key={`${finding.path || 'finding'}-${index}`} className={finding.severity}><b>{finding.severity}</b> {finding.path && <code>{finding.path}{finding.line ? `:${finding.line}` : ''}</code>} {finding.message}</li>)}</ul>}
                    {reviewRequired && review.status !== 'approved' && <p className="review-required-note">{localeText('Merge stays locked until this reviewer approves the current worktree evidence.', 'La fusión permanece bloqueada hasta que este revisor apruebe la evidencia actual del worktree.')}</p>}
                    {reviewNotice && <p className="review-notice" role="status">{reviewNotice}</p>}
                  </div>
                </section>

              </div>

              {/* Ready to Merge Banner */}
              {canMerge && (
                <div className="merge-approval-banner" id="orbit-decide">
                  <div>
                    <strong style={{ display: 'block', fontSize: 13, color: '#166534' }}>{reviewRequired ? localeText('Review approved · final re-check on merge', 'Revisión aprobada · comprobación final al fusionar') : copy.verifiedReady}</strong>
                    <span style={{ fontSize: 11.5, color: '#15803d' }}>{reviewRequired ? localeText('Orbit will verify the current worktree fingerprint and evidence coverage again before merging.', 'Orbit volverá a verificar la huella del worktree y la cobertura de evidencia antes de fusionar.') : copy.verifiedReadyDesc}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="new-button"
                      style={{ background: '#16a34a', padding: '7px 14px', fontSize: 12 }}
                      onClick={async () => {
                        if (!confirm(copy.confirmMergePrompt)) return;
                        const res = await fetch(`/api/runs/${run.id}/merge`, { method: 'POST' });
                        const data = await res.json();
                        if (res.ok) {
                          let openedNextRun = false;
                          const nextTask = data.nextTask;
                          if (nextTask?.title && confirm(`Merged successfully.\n\nContinue with the next project task?\n\n${nextTask.title}`)) {
                            const prompt = `Work on this specific project task: ${nextTask.title}. First inspect the relevant code and project context. Implement only what is needed, verify the result with relevant tests, and report the changed files and any remaining risks.`;
                            const nextRun = await fetch('/api/runs', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                projectId: run.projectId,
                                provider: 'auto',
                                intent: 'implementation',
                                prompt,
                                skillId: run.skillId || undefined,
                                taskIndex: nextTask.index,
                                taskTitle: nextTask.title
                              })
                            });
                            const nextRunData = await nextRun.json();
                            if (!nextRun.ok) {
                              alert(`Changes merged, but the next task could not start: ${nextRunData.error || 'Unknown error.'}`);
                            } else {
                              alert(`Changes merged. Orbit started the next task: ${nextTask.title}`);
                              if (onOpenRun) {
                                openedNextRun = true;
                                onOpenRun(nextRunData.id);
                              }
                            }
                          } else {
                            alert(copy.mergeSuccess);
                          }
                          if (!openedNextRun) onClose();
                        }
                        else {
                          if (data.hasConflicts) {
                            alert(`⚠️ ${copy.mergeConflictTitle}\n\n${copy.mergeConflictDesc}${data.conflictingFiles ? '\n\n• ' + data.conflictingFiles.join('\n• ') : ''}\n\n${copy.mergeConflictAbort}`);
                          } else {
                            alert(`Error: ${data.error}`);
                          }
                        }
                      }}
                    >
                      {copy.approveMergeBtn}
                    </button>
                    <button
                      className="text-button danger-button"
                      style={{ padding: '6px 12px', fontSize: 11 }}
                      onClick={async () => {
                        if (!confirm(copy.confirmDiscardPrompt)) return;
                        await fetch(`/api/runs/${run.id}/discard`, { method: 'POST' });
                        onClose();
                      }}
                    >
                      {copy.discardBtn}
                    </button>
                  </div>
                </div>
              )}

              {run.worktreePath && (
                <p className="safety-copy" style={{ margin: '8px 0 0', textAlign: 'center', fontSize: 11 }}>
                  🔒 {copy.worktreeIsolatedBadge ? copy.worktreeIsolatedBadge.replace('{branch}', run.branch || 'orbit-task') : `Changes isolated on branch ${run.branch || 'orbit-task'}.`}
                </p>
              )}

              <div ref={chatEndRef} />
            </div>
          ) : (
            <div className={`embedded-terminal ${termMode === 'formatted' ? 'terminal-activity-view' : ''}`} style={{ margin: '0 0 16px' }}>
              <header className="terminal-header">
                <div className="terminal-traffic-lights">
                  <span className="term-dot term-dot-red" />
                  <span className="term-dot term-dot-yellow" />
                  <span className="term-dot term-dot-green" />
                </div>
                <div className="terminal-title">
                  orbit-worktree · {run.branch || 'agent-task'} · PID {run.pid || '—'}
                </div>
                <div className="terminal-controls">
                  <div className="terminal-mode-switch">
                    <button
                      type="button"
                      className={termMode === 'formatted' ? 'term-mode-btn active' : 'term-mode-btn'}
                      onClick={() => setTermMode('formatted')}
                      title={text.formattedOutput}
                    >
                      ✨ Activity
                    </button>
                    <button
                      type="button"
                      className={termMode === 'raw' ? 'term-mode-btn active' : 'term-mode-btn'}
                      onClick={() => setTermMode('raw')}
                      title={text.rawOutput}
                    >
                      {'{ }'} Raw JSON
                    </button>
                  </div>
                  <button
                    type="button"
                    className="term-copy-btn"
                    onClick={() => {
                      navigator.clipboard.writeText(activeTerminalContent);
                      setCopiedLog(true);
                      setTimeout(() => setCopiedLog(false), 2500);
                    }}
                  >
                    {copiedLog ? <Check size={11}/> : <Copy size={11}/>}
                    {copiedLog ? text.copied : text.copy}
                  </button>
                  <button type="button" className="term-open-btn" onClick={() => openOsTerminal('workspace')}>
                    <Terminal size={11}/> {localeText('Open here', 'Abrir aquí')}
                  </button>
                  {canOpenInteractiveTerminal && <button type="button" className="term-open-btn" onClick={() => openOsTerminal('agent')}>
                    <Bot size={11}/> {localeText('Terminal chat', 'Chat en Terminal')}
                  </button>}
                </div>
              </header>
              {termMode === 'formatted' ? (
                <div className="terminal-readable" ref={terminalEndRef}>
                  <div className="terminal-readable-hero">
                    <span className={`run-status ${run.status}`} />
                    <div>
                      <strong>{run.status === 'running' ? 'Your agent is working safely in its isolated workspace.' : 'Agent activity is ready to review.'}</strong>
                      <p>{run.currentStep?.detail || (run.status === 'running' ? 'Orbit will keep this view updated as work progresses.' : 'Open Raw JSON only when you need technical diagnostics.')}</p>
                    </div>
                  </div>
                  {run.steps?.length ? (
                    <div className="activity-timeline terminal-activity-timeline">
                      {run.steps.map((step, index) => <ActivityStepItem key={step.id || index} step={step} isLast={index === run.steps.length - 1} />)}
                    </div>
                  ) : (
                    <div className="terminal-readable-empty">
                      <Activity size={16}/>
                      <span>{run.status === 'running' ? 'Preparing the first visible step…' : 'No detailed activity was recorded for this run.'}</span>
                    </div>
                  )}
                  {run.changedFiles?.length > 0 && <div className="terminal-readable-files"><strong><FileCode size={13}/> Changed files</strong><div>{run.changedFiles.map(file => <span key={file}>{file}</span>)}</div></div>}
                </div>
              ) : (
                <pre className="terminal-body" style={{ minHeight: '340px' }} ref={terminalEndRef}>
                  {technicalOutput}
                  {run.status === 'running' && <span className="terminal-cursor">_</span>}
                </pre>
              )}
            </div>
          )}
        </div>

        {/* Docked Chat Input Bar (Always accessible at bottom of modal) */}
        <form className="chat-docked-input" id="orbit-answer" onSubmit={sendFollowUp}>
          {showJumpToLatest && <button className="chat-jump-latest text-button" type="button" onClick={() => {
            followsLiveOutputRef.current = true;
            if (scrollAreaRef.current) scrollAreaRef.current.scrollTop = scrollAreaRef.current.scrollHeight;
            setShowJumpToLatest(false);
          }}>↓ {localeText('Jump to latest', 'Ir a lo más reciente')}</button>}
          {run.status === 'awaiting_input' && <div className="chat-composer-question" role="status">
            <strong>{text.agentNeedsReply}</strong>
            <p>{cleanAgentText(run.question, true) || text.confirmationNeeded}</p>
            {run.missingDependency && <button className="text-button" type="button" onClick={approveMissingDependency}>{localeText('Approve dependency & continue', 'Aprobar dependencia y continuar')}: {run.missingDependency}</button>}
            {replyNotice && <small>{replyNotice}</small>}
          </div>}
          <div className="chat-docked-row">
            <textarea
              className="chat-docked-textarea"
              value={followUp}
              onChange={e => setFollowUp(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  sendFollowUp(e);
                }
              }}
              placeholder={
                run.status === 'awaiting_input' ? text.replyPlaceholder : run.status === 'running'
                  ? text.runningPrompt
                  : localeText('Write your next instruction…', 'Escribe tu siguiente instrucción…')
              }
              rows={1}
            />
            {run.status !== 'awaiting_input' && <div className="chat-model-selector" style={{ height: 40, background: '#fff', borderRadius: 9, padding: '0 8px', border: '1px solid #d1d5db', display: 'flex', alignItems: 'center' }} title={text.changeNextModel}>
              <span className="chat-next-model-label">{localeText('Next:', 'Siguiente:')}</span>
              <select
                className="chat-model-dropdown"
                value={selectedProvider}
                onChange={e => setFollowUpProvider(e.target.value)}
                style={{ fontWeight: 600, fontSize: 12 }}
              >
                {providers.filter(item => item.available || item.id === run.provider).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
              <input className="chat-model-dropdown chat-exact-model-dropdown" list={`followup-models-${run.id}`} value={selectedModel === 'auto' ? '' : selectedModel} onChange={e => setSelectedModel(e.target.value || 'auto')} aria-label="Exact model for next instruction" placeholder={`Default · ${selectedProviderInfo?.activeModel || 'automatic'}`} style={{ fontSize: 12, maxWidth: 180 }}/>
              <datalist id={`followup-models-${run.id}`}>{followUpModels.map(model => <option key={model.id} value={model.id}>{model.label || model.id}</option>)}</datalist>
              <select aria-label="Next instruction mode" value={nextExecutionMode} onChange={event => setNextExecutionMode(event.target.value)}><option value="code">Code</option><option value="plan">Plan</option></select>
            </div>}
            <button
              type="button"
              className={`chat-docked-mic ${isListening ? 'listening' : ''}`}
              onClick={toggleListening}
              title={isListening ? text.stopDictation : text.dictate}
            >
              {isListening ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
            <button
              type="submit"
              className="chat-docked-send"
              disabled={!followUp.trim() || sending}
              title={localeText('Send (Cmd/Ctrl+Enter)', 'Enviar (Cmd/Ctrl+Enter)')}
            >
              <Send size={14}/> {sending ? localeText('Sending…', 'Enviando…') : run.status === 'awaiting_input' ? text.sendReply : text.sendInstruction}
            </button>
          </div>
          <div className="chat-docked-footer">
            <span>
              {run.status === 'running' ? (
                <span className="chat-running-pill">
                  <span className="live-pulse-dot" style={{ width: 6, height: 6 }}/> {text.activeAgent}
                </span>
              ) : (
                <span>{text.workingBranch} <code>{run.branch || 'orbit-task'}</code></span>
              )}
            </span>
            {followUpNotice && <span style={{ color: '#16a34a', fontWeight: 600 }}>{followUpNotice}</span>}
            <span style={{ fontSize: 9.5 }}>{localeText('Cmd/Ctrl+Enter to send · Enter for a new line', 'Cmd/Ctrl+Enter para enviar · Enter para nueva línea')}</span>
          </div>
        </form>
      </section>
    </div>
  );
}
