import { Check, Coins, Cpu, Download, ExternalLink, Layers, Play, RefreshCw, Send, Sparkles, Terminal, X } from 'lucide-react';
import { OPEN_MODELS } from '../open-models.mjs';
import { computerName } from '../desk-shell.mjs';
import { conciergeCopy } from './copy.jsx';
import { localeText, useDialogFocus } from './ui-shared.jsx';
import { useEffect, useRef, useState } from 'react';

const SUGGESTED_LOCAL_MODELS = OPEN_MODELS;
export function ModelHubOnboarding({ providers, refresh, onOpenGenesis, language = 'en' }) {
  const [notice, setNotice] = useState('');
  const [ollamaStatus, setOllamaStatus] = useState(null);
  const [pullProgress, setPullProgress] = useState(null);
  const isEs = language === 'es';
  const t = (english, spanish) => isEs ? spanish : english;
  const [deepseekKey, setDeepseekKey] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [cloudDrafts, setCloudDrafts] = useState({});
  const [cloudNotice, setCloudNotice] = useState('');

  const fetchOllama = async () => {
    try {
      const res = await fetch('/api/ollama/status');
      if (res.ok) {
        const data = await res.json();
        setOllamaStatus(data);
        if (data.pullState?.pulling) setPullProgress(data.pullState);
        else if (pullProgress && !data.pullState?.pulling) {
          setPullProgress(null);
          refresh();
        }
      }
    } catch {}
  };

  useEffect(() => {
    fetchOllama();
    const interval = setInterval(fetchOllama, 3000);
    return () => clearInterval(interval);
  }, [pullProgress?.pulling]);

  const signIn = async providerId => {
    const label = providerId === 'codex' ? 'Codex (OpenAI)' : 'Claude (Anthropic)';
    if (!window.confirm(t(`Orbit will open the official Terminal window so you can sign in to ${label}. Continue?`, `Orbit abrirá una ventana de Terminal oficial para que inicies sesión en ${label}. ¿Deseas continuar?`))) return;
    const res = await fetch(`/api/connections/${providerId}/login`, { method: 'POST' });
    const body = await res.json();
    setNotice(body.message || body.error);
  };

  const startOllama = async () => {
    setNotice(t('Starting the Ollama service…', 'Iniciando servicio de Ollama…'));
    const res = await fetch('/api/ollama/start', { method: 'POST' });
    const data = await res.json();
    setNotice(data.message || data.error);
    setTimeout(() => { fetchOllama(); refresh(); }, 2000);
  };

  const installOllama = async () => {
    await fetch('/api/ollama/install', { method: 'POST' });
    setNotice(t('Ollama’s official download page is open. Install it, then return to Orbit.', 'Se abrió la página oficial de descarga de Ollama. Instálala y regresa a Orbit.'));
  };

  const pullModel = async modelId => {
    setNotice(t(`Starting download for ${modelId}…`, `Iniciando descarga de ${modelId}…`));
    const res = await fetch('/api/ollama/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelId })
    });
    const data = await res.json();
    if (res.ok) {
      setPullProgress({ pulling: true, model: modelId, progress: 0, status: t('Starting download…', 'Iniciando descarga…') });
    } else {
      setNotice(data.error);
    }
  };

  const saveDeepseekKey = async e => {
    e.preventDefault();
    setNotice(t('Connecting DeepSeek…', 'Conectando DeepSeek…'));
    const res = await fetch('/api/connections/deepseek/key', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: deepseekKey })
    });
    const data = await res.json();
    setNotice(data.message || data.error);
    if (res.ok) { setDeepseekKey(''); refresh(); }
  };

  const disconnectDeepseek = async () => {
    if (!window.confirm(t('Disconnect DeepSeek and remove the API key from this computer?', '¿Desconectar DeepSeek y eliminar la clave API de esta máquina?'))) return;
    const res = await fetch('/api/connections/deepseek', { method: 'DELETE' });
    const data = await res.json();
    setNotice(data.message || data.error);
    if (res.ok) refresh();
  };

  const saveGeminiKey = async e => {
    e.preventDefault();
    setNotice(t('Connecting Gemini…', 'Conectando Gemini…'));
    const res = await fetch('/api/connections/gemini/key', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: geminiKey })
    });
    const data = await res.json();
    setNotice(data.message || data.error);
    if (res.ok) { setGeminiKey(''); refresh(); }
  };

  const disconnectGemini = async () => {
    if (!window.confirm(t('Disconnect Gemini and remove the API key from this computer?', '¿Desconectar Gemini y eliminar la clave API de esta máquina?'))) return;
    const res = await fetch('/api/connections/gemini', { method: 'DELETE' });
    const data = await res.json();
    setNotice(data.message || data.error);
    if (res.ok) refresh();
  };
  const connectCloud = async (event, provider) => {
    event.preventDefault();
    const draft = cloudDrafts[provider.id] || {};
    setCloudNotice(t(`Verifying ${provider.label}…`, `Verificando ${provider.label}…`));
    try {
      const response = await fetch(`/api/connections/cloud/${provider.id}/key`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: draft.apiKey, model: draft.model || provider.model }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error);
      setCloudDrafts(current => ({ ...current, [provider.id]: { apiKey: '', model: body.model } })); setCloudNotice(body.message); refresh();
    } catch (error) { setCloudNotice(error.message || t(`Could not connect ${provider.label}.`, `No se pudo conectar ${provider.label}.`)); }
  };
  const disconnectCloud = async provider => {
    if (!window.confirm(t(`Disconnect ${provider.label} and remove its API key from this computer?`, `¿Desconectar ${provider.label} y eliminar su clave API de este equipo?`))) return;
    const response = await fetch(`/api/connections/cloud/${provider.id}`, { method: 'DELETE' }); const body = await response.json(); setCloudNotice(body.message || body.error); if (response.ok) refresh();
  };

  const codex = providers.find(p => p.id === 'codex') || {};
  const claude = providers.find(p => p.id === 'claude') || {};
  const deepseek = providers.find(p => p.id === 'deepseek') || {};
  const gemini = providers.find(p => p.id === 'gemini') || {};
  const local = providers.find(p => p.id === 'local') || {};
  const cloudProviders = providers.filter(p => ['groq', 'mistral', 'xai', 'nvidia'].includes(p.id));

  const isOllamaRunning = ollamaStatus?.running || local.available || local.ready;
  const isOllamaInstalled = ollamaStatus?.installed || local.installed;
  const installedModels = [...new Set((ollamaStatus?.models || local.models || [])
    .map(model => typeof model === 'string' ? model : model?.name || model?.model || model?.id)
    .filter(model => typeof model === 'string' && model.trim()))];

  return (
    <section className="panel onboarding-hub">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <p className="eyebrow">{isEs ? 'CENTRAL DE INTELIGENCIA ARTIFICIAL' : 'CENTRAL AI CONTROL HUB'}</p>
          <h2 style={{ margin: '4px 0 6px' }}>{isEs ? 'Modelos y Agentes Disponibles' : 'Available Models & Agents'}</h2>
          <p className="settings-copy" style={{ margin: 0 }}>
            {isEs
              ? 'Configuración clara y guiada para cada IA. Elige entre suscripciones oficiales, APIs de bajo costo o modelos 100% locales y gratuitos.'
              : 'Clear, guided configuration for each AI. Choose between official subscriptions, low-cost APIs, or 100% local, free models.'}
          </p>
        </div>
        {onOpenGenesis && (
          <button className="genesis-banner-btn" type="button" onClick={onOpenGenesis}>
            <Sparkles size={14}/> {isEs ? 'Abrir Agente de Instalación' : 'Open Setup Concierge'}
          </button>
        )}
      </div>

      {notice && <p className="run-notice">{notice}</p>}

      {/* 1. Codex Card */}
      <div className={`provider-setup-card ${codex.available ? 'active-ready' : codex.installed ? 'needs-setup' : 'not-installed'}`}>
        <div className="provider-card-head">
          <div className="provider-title-group">
            <span className="provider-big-icon">⚡</span>
            <div>
              <h3>Codex (OpenAI)</h3>
              <p>{t('Autonomous repository and terminal coding agent', 'Agente autónomo de programación de repositorios y terminal')}</p>
            </div>
          </div>
          <div className="provider-badge-cluster">
            <span className="cost-tag subscription">{t('ChatGPT Plus ($20/month) or Team subscription', 'Suscripción ChatGPT Plus ($20/mes) o Team')}</span>
            <span className={`provider-status-badge ${codex.available ? 'online' : codex.installed ? 'pending' : 'offline'}`}>
              {codex.available ? t('✓ Connected · Active session', '✓ Conectado · Sesión Activa') : codex.installed ? t('Sign-in required', 'Requiere Inicio de Sesión') : t('Not installed', 'No instalado')}
            </span>
          </div>
        </div>

        <div className="provider-details-body">
          <p className="provider-explanation">
            {t('Codex works directly in isolated repository branches to solve tasks, run tests, and fix errors. It does not charge per token; it is included with your ChatGPT Plus, Team, or Enterprise subscription.', 'Codex opera directamente sobre ramas aisladas de tu repositorio para resolver tareas, ejecutar tests y corregir errores. No te cobra por cada token; está completamente incluido en tu suscripción de ChatGPT Plus, Team o Enterprise.')}
          </p>
          <div className="steps-container">
            <div className="steps-title">{t('Steps to activate it:', 'Pasos para activarlo:')}</div>
            <ul className="steps-list">
              <li className="step-item">
                <span className="step-number">1</span>
                <span>{t('Have an active subscription at ', 'Ten una cuenta activa con suscripción en ')}<strong>chatgpt.com</strong>.</span>
              </li>
              <li className="step-item">
                <span className="step-number">2</span>
                <span>{t('Click ', 'Haz clic en el botón ')}<strong>{t('Sign in in Terminal', 'Iniciar Sesión en Terminal')}</strong>{t(' below to authorize this computer with OpenAI.', ' abajo para autorizar tu equipo con OpenAI.')}</span>
              </li>
              <li className="step-item">
                <span className="step-number">3</span>
                <span>{t('Return to Orbit: your session will be detected automatically.', 'Regresa a Orbit: tu sesión se detectará automáticamente.')}</span>
              </li>
            </ul>
          </div>
          <div className="provider-actions-row">
            <button className="new-button" type="button" onClick={() => signIn('codex')}>
              <Terminal size={14}/> {codex.available ? t('Reconnect in Terminal', 'Reconectar Sesión en Terminal') : t('Sign in in Terminal', 'Iniciar Sesión en Terminal')}
            </button>
            <a className="external-link-btn" href="https://chatgpt.com" target="_blank" rel="noreferrer">
              <ExternalLink size={13}/> {t('Open ChatGPT', 'Ir a ChatGPT')} (chatgpt.com)
            </a>
          </div>
        </div>
      </div>

      {/* 2. Claude Code Card */}
      <div className={`provider-setup-card ${claude.available ? 'active-ready' : claude.installed ? 'needs-setup' : 'not-installed'}`}>
        <div className="provider-card-head">
          <div className="provider-title-group">
            <span className="provider-big-icon">🟣</span>
            <div>
              <h3>Claude Code (Anthropic)</h3>
              <p>{t('Anthropic’s official agent for complex refactors and audits', 'Agente oficial de Anthropic para refactorizaciones complejas y auditorías')}</p>
            </div>
          </div>
          <div className="provider-badge-cluster">
            <span className="cost-tag subscription">{t('Claude Pro ($20/month) or Console subscription', 'Suscripción Claude Pro ($20/mes) o Consola')}</span>
            <span className={`provider-status-badge ${claude.available ? 'online' : claude.installed ? 'pending' : 'offline'}`}>
              {claude.available ? t('✓ Connected · Active session', '✓ Conectado · Sesión Activa') : claude.installed ? t('Sign-in required', 'Requiere Inicio de Sesión') : t('Not installed', 'No instalado')}
            </span>
          </div>
        </div>

        <div className="provider-details-body">
          <p className="provider-explanation">
            {t('Claude Code excels at deep architecture analysis, critical security reviews, and large code refactors. It requires an active Claude Pro subscription at claude.ai or Anthropic Console credits.', 'Claude Code destaca en análisis arquitectónico profundo, revisiones críticas de seguridad y grandes refactorizaciones de código. Requiere una suscripción activa a Claude Pro en claude.ai o créditos en Anthropic Console.')}
          </p>
          <div className="steps-container">
            <div className="steps-title">{t('Steps to activate it:', 'Pasos para activarlo:')}</div>
            <ul className="steps-list">
              <li className="step-item">
                <span className="step-number">1</span>
                <span>{t('Create your account at ', 'Crea tu cuenta en ')}<strong>claude.ai</strong>{t(' (Pro subscription) or ', ' (suscripción Pro) o en ')}<strong>console.anthropic.com</strong>.</span>
              </li>
              <li className="step-item">
                <span className="step-number">2</span>
                <span>{t('Click ', 'Haz clic en ')}<strong>{t('Sign in in Terminal', 'Iniciar Sesión en Terminal')}</strong>{t(' below to link your browser.', ' abajo para vincular tu navegador.')}</span>
              </li>
              <li className="step-item">
                <span className="step-number">3</span>
                <span>{t('Done: Claude Code will be active in Orbit.', 'Listo: Claude Code quedará activo para trabajar en Orbit.')}</span>
              </li>
            </ul>
          </div>
          <div className="provider-actions-row">
            <button className="new-button" type="button" onClick={() => signIn('claude')}>
              <Terminal size={14}/> {claude.available ? t('Reconnect in Terminal', 'Reconectar Sesión en Terminal') : t('Sign in in Terminal', 'Iniciar Sesión en Terminal')}
            </button>
            <a className="external-link-btn" href="https://claude.ai" target="_blank" rel="noreferrer">
              <ExternalLink size={13}/> {t('Open Claude.ai', 'Ir a Claude.ai')}
            </a>
          </div>
        </div>
      </div>

      {/* 3. DeepSeek Card */}
      <div className={`provider-setup-card ${deepseek.available ? 'active-ready' : 'needs-setup'}`}>
        <div className="provider-card-head">
          <div className="provider-title-group">
            <span className="provider-big-icon">🐳</span>
            <div>
              <h3>DeepSeek (V3 &amp; R1 Cloud API)</h3>
              <p>{t('Massive mathematical reasoning and code strategy at very low cost', 'Razonamiento matemático masivo y estrategia de código al costo más bajo del mundo')}</p>
            </div>
          </div>
          <div className="provider-badge-cluster">
            <span className="cost-tag payg">{t('No monthly fee · ultra-low pay-as-you-go', 'Sin mensualidad · Pay-as-you-go ultra barato')}</span>
            <span className={`provider-status-badge ${deepseek.available ? 'online' : 'pending'}`}>
              {deepseek.available ? t('✓ Connected · API key active', '✓ Conectado · API Key activa') : t('Not configured', 'Sin configurar')}
            </span>
          </div>
        </div>

        <div className="provider-details-body">
          <p className="provider-explanation">
            {t('It does not require a fixed monthly subscription. New accounts may receive free welcome tokens. Typical tasks can cost fractions of a cent.', 'No requiere suscripción mensual fija. Al registrarte te otorgan millones de tokens de bienvenida gratuitos. Las tareas típicamente cuestan menos de $0.002 USD (fracciones de centavo).')}
          </p>
          <div className="steps-container">
            <div className="steps-title">{t('Steps to activate it:', 'Pasos para activarlo:')}</div>
            <ul className="steps-list">
              <li className="step-item">
                <span className="step-number">1</span>
                <span>{t('Register at ', 'Regístrate gratis en ')}<strong>platform.deepseek.com</strong>.</span>
              </li>
              <li className="step-item">
                <span className="step-number">2</span>
                <span>{t('In the side menu, open ', 'En el menú lateral, abre ')}<strong>API Keys</strong>{t(' and select ', ' y presiona ')}<strong>Create API Key</strong>.</span>
              </li>
              <li className="step-item">
                <span className="step-number">3</span>
                <span>{t('Paste your key (it starts with ', 'Pega tu clave (empieza con ')}<code>sk-</code>{t(') below and save it.', ') aquí abajo y guarda.')}</span>
              </li>
            </ul>
          </div>
          {deepseek.available ? (
            <div className="provider-actions-row">
              <span style={{ fontSize: 12, color: '#16a34a', fontWeight: 600 }}>{t('✓ API key saved securely on this computer.', '✓ Clave API guardada de forma segura en tu equipo local.')}</span>
              <button className="text-button danger-button" type="button" onClick={disconnectDeepseek}>{t('Disconnect DeepSeek', 'Desconectar DeepSeek')}</button>
              <a className="external-link-btn" href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">
                <ExternalLink size={13}/> {t('Manage keys in DeepSeek', 'Gestionar Keys en DeepSeek')}
              </a>
            </div>
          ) : (
            <form onSubmit={saveDeepseekKey} className="api-key-form" style={{ marginTop: 12 }}>
              <label>
                DeepSeek API Key
                <input
                  type="password"
                  value={deepseekKey}
                  onChange={e => setDeepseekKey(e.target.value)}
                  placeholder={t('Paste your key here (sk-...)', 'Pega tu clave aquí (sk-...)')}
                  required
                />
              </label>
              <button className="new-button" type="submit">{t('Save and connect', 'Guardar y Conectar')} <Check size={14}/></button>
              <a className="external-link-btn" href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">
                <ExternalLink size={13}/> {t('Get API key', 'Obtener API Key')}
              </a>
            </form>
          )}
        </div>
      </div>

      {/* 4. Gemini Card */}
      <div className={`provider-setup-card ${gemini.available ? 'active-ready' : 'needs-setup'}`}>
        <div className="provider-card-head">
          <div className="provider-title-group">
            <span className="provider-big-icon">✨</span>
            <div>
              <h3>Gemini Pro (Google AI Studio)</h3>
              <p>{t('Multimodal planning and whole-repository analysis with 1M+ tokens', 'Planificación multimodal y análisis de repositorios enteros con 1M+ tokens')}</p>
            </div>
          </div>
          <div className="provider-badge-cluster">
            <span className="cost-tag free">{t('Official free tier · no monthly cost', 'Tier Gratuito Oficial · Sin costo mensual')}</span>
            <span className={`provider-status-badge ${gemini.available ? 'online' : 'pending'}`}>
              {gemini.available ? t('✓ Connected · API key active', '✓ Conectado · API Key activa') : t('Not configured', 'Sin configurar')}
            </span>
          </div>
        </div>

        <div className="provider-details-body">
          <p className="provider-explanation">
            {t('Google AI Studio offers a generous developer free tier, with no fixed cost or card required for standard use.', 'Google AI Studio ofrece un nivel gratuito muy generoso para desarrolladores sin costo fijo ni necesidad de ingresar tarjeta para uso estándar.')}
          </p>
          <div className="steps-container">
            <div className="steps-title">{t('Steps to activate it:', 'Pasos para activarlo:')}</div>
            <ul className="steps-list">
              <li className="step-item">
                <span className="step-number">1</span>
                <span>{t('Open ', 'Entra a ')}<strong>aistudio.google.com/app/apikey</strong>{t(' with your Google account.', ' con tu cuenta de Google.')}</span>
              </li>
              <li className="step-item">
                <span className="step-number">2</span>
                <span>{t('Click ', 'Haz clic en ')}<strong>Create API Key</strong>.</span>
              </li>
              <li className="step-item">
                <span className="step-number">3</span>
                <span>{t('Copy the key and paste it below.', 'Copia la clave y pégala aquí abajo.')}</span>
              </li>
            </ul>
          </div>
          {gemini.available ? (
            <div className="provider-actions-row">
              <span style={{ fontSize: 12, color: '#16a34a', fontWeight: 600 }}>{t('✓ API key connected locally.', '✓ Clave API conectada localmente.')}</span>
              <button className="text-button danger-button" type="button" onClick={disconnectGemini}>{t('Disconnect Gemini', 'Desconectar Gemini')}</button>
              <a className="external-link-btn" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">
                <ExternalLink size={13}/> Google AI Studio
              </a>
            </div>
          ) : (
            <form onSubmit={saveGeminiKey} className="api-key-form" style={{ marginTop: 12 }}>
              <label>
                Gemini API Key
                <input
                  type="password"
                  value={geminiKey}
                  onChange={e => setGeminiKey(e.target.value)}
                  placeholder={t('Paste your Google AI Studio key', 'Pega tu clave de Google AI Studio')}
                  required
                />
              </label>
              <button className="new-button" type="submit">{t('Save and connect', 'Guardar y Conectar')} <Check size={14}/></button>
              <a className="external-link-btn" href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer">
                <ExternalLink size={13}/> {t('Get free key', 'Obtener Key Gratis')}
              </a>
            </form>
          )}
        </div>
      </div>

      <div className="cloud-provider-grid">
        {cloudProviders.map(provider => {
          const draft = cloudDrafts[provider.id] || { apiKey: '', model: provider.model || '' };
          const links = { groq: 'https://console.groq.com/keys', mistral: 'https://console.mistral.ai/api-keys/', xai: 'https://console.x.ai/', nvidia: 'https://build.nvidia.com' };
          const descriptions = {
            groq: t('Fast cloud inference for summaries, triage, and rapid second opinions.', 'Inferencia cloud rápida para resúmenes, clasificación y segundas opiniones.'),
            mistral: t('Planning and review with an independent cloud model family.', 'Planificación y revisión con una familia de modelos cloud independiente.'),
            xai: t('Works on a copy, and also makes plans, through xAI.', 'Trabaja en una copia, y también hace planes, por xAI.'),
            nvidia: t('Open models on NVIDIA’s cloud. The key stays on this computer. The work still happens on a copy until you say yes.', 'Modelos abiertos en la nube de NVIDIA. La llave se queda en esta computadora. El trabajo sigue en una copia hasta que tú digas que sí.')
          };
          return <div className={`provider-setup-card cloud-provider-card ${provider.available ? 'active-ready' : 'needs-setup'}`} key={provider.id}>
            <div className="provider-card-head"><div className="provider-title-group"><span className="provider-big-icon">{provider.id === 'groq' ? '⚡' : provider.id === 'mistral' ? '🌬️' : provider.id === 'xai' ? '𝕏' : 'NV'}</span><div><h3>{provider.label}</h3><p>{descriptions[provider.id]}</p></div></div><span className={`provider-status-badge ${provider.available ? 'online' : 'pending'}`}>{provider.available ? t('✓ Connected', '✓ Conectado') : t('Optional', 'Opcional')}</span></div>
            <div className="provider-details-body"><p className="provider-explanation">{t('Can code, plan, and review. Coding runs send relevant project context to this cloud provider and apply changes in an isolated workspace for review.', 'Puede programar, planificar y revisar. Las ejecuciones envían contexto relevante a este proveedor cloud y aplican cambios en un espacio aislado para revisión.')}</p>{provider.ready ? <div className="provider-actions-row"><span style={{ fontSize: 11, color: '#16a34a', fontWeight: 600 }}>✓ {provider.model || t('Configured model', 'Modelo configurado')} · {t('key stays private on this Mac.', 'la clave permanece privada en esta Mac.')}</span><button className="text-button danger-button" type="button" onClick={() => disconnectCloud(provider)}>{t('Disconnect', 'Desconectar')}</button></div> : <form onSubmit={event => connectCloud(event, provider)} className="cloud-connect-form"><label>API Key<input type="password" autoComplete="off" value={draft.apiKey || ''} onChange={event => setCloudDrafts(current => ({ ...current, [provider.id]: { ...draft, apiKey: event.target.value } }))} placeholder={t('Paste your API key', 'Pega tu clave API')} required/></label><label>{t('Model', 'Modelo')}<input value={draft.model || ''} onChange={event => setCloudDrafts(current => ({ ...current, [provider.id]: { ...draft, model: event.target.value } }))} placeholder={t('Default model', 'Modelo predeterminado')} required/></label><button className="new-button" type="submit">{t('Verify & connect', 'Verificar y conectar')} <Check size={14}/></button><a className="external-link-btn" href={links[provider.id]} target="_blank" rel="noreferrer"><ExternalLink size={13}/>{t('Get API key', 'Obtener clave API')}</a></form>}</div>
          </div>;
        })}
      </div>
      {cloudNotice && <p className="run-notice">{cloudNotice}</p>}

      {/* 5. Ollama & Local Model Store Card */}
      <div className={`provider-setup-card ${isOllamaRunning && installedModels.length > 0 ? 'active-ready' : isOllamaInstalled ? 'needs-setup' : 'not-installed'}`}>
        <div className="provider-card-head">
          <div className="provider-title-group">
            <span className="provider-big-icon">🦙</span>
            <div>
              <h3>Ollama ({t('Local AI on your computer', 'IA Local en tu Computador')})</h3>
              <p>{t('Open-source models running 100% privately on your hardware', 'Modelos de código abierto ejecutándose 100% privados en tu hardware')}</p>
            </div>
          </div>
          <div className="provider-badge-cluster">
            <span className="cost-tag free">{t('100% FREE & PRIVATE · no subscription', '100% GRATIS & PRIVADO · Sin suscripción')}</span>
            <span className={`provider-status-badge ${isOllamaRunning && installedModels.length > 0 ? 'online' : isOllamaInstalled ? 'pending' : 'offline'}`}>
              {isOllamaRunning && installedModels.length > 0
                ? t(`✓ Running · ${installedModels.length} model(s)`, `✓ En ejecución · ${installedModels.length} modelo(s)`)
                : isOllamaInstalled
                ? t('Installed but stopped', 'Instalado pero detenido')
                : t('Not installed', 'No instalado')}
            </span>
          </div>
        </div>

        <div className="provider-details-body">
          <p className="provider-explanation">
            {t('Runs models directly on your computer’s processor and graphics hardware. Zero per-token cost, complete privacy (no data leaves your computer), and works offline.', 'Ejecuta modelos directamente en el procesador y tarjeta gráfica de tu máquina. Cero costo por token, privacidad absoluta (ningún dato sale de tu equipo) y funciona incluso sin conexión a internet.')}
          </p>

          {/* Service Controls */}
          <div className="provider-actions-row" style={{ margin: '8px 0 16px' }}>
            {!isOllamaInstalled ? (
              <button className="new-button" type="button" onClick={installOllama}>
                <Download size={14}/> {t('Download and install Ollama', 'Descargar e Instalar Ollama')}
              </button>
            ) : !isOllamaRunning ? (
              <button className="new-button" type="button" onClick={startOllama}>
                <Play size={14}/> {t('Start Ollama on this computer', 'Iniciar Servicio Ollama en mi equipo')}
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#166534' }}>{t('Active models:', 'Modelos activos:')}</span>
                {installedModels.map(m => (
                  <span key={m} style={{ fontSize: 10.5, fontWeight: 700, background: '#f0fdf4', color: '#15803d', border: '1px solid #bbf7d0', padding: '2px 8px', borderRadius: 6 }}>
                    {m} {m === (ollamaStatus?.activeModel || local.activeModel) ? `· ${t('active', 'activo')}` : ''}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Download Progress Bar */}
          {pullProgress?.pulling && (
            <div className="pull-progress-box">
              <div className="pull-progress-meta">
                <span>{t('Downloading', 'Descargando')} {pullProgress.model}: {pullProgress.status}</span>
                <span>{pullProgress.progress}%</span>
              </div>
              <div className="pull-progress-track">
                <div className="pull-progress-fill" style={{ width: `${pullProgress.progress}%` }}/>
              </div>
            </div>
          )}

          {/* Suggested Models Catalog */}
          <div className="ollama-catalog-head">
            <strong style={{ fontSize: 12, color: '#1e293b' }}>{t('Open models. They stay on this computer.', 'Modelos abiertos. Se quedan en esta computadora.')}</strong>
            <small style={{ fontSize: 11, color: '#64748b' }}>{t('Nothing here is sent to the internet while the model works.', 'Mientras trabajan, no mandan tu proyecto a internet.')}</small>
          </div>
          <div className="ollama-models-grid">
            {SUGGESTED_LOCAL_MODELS.map(item => {
              const isInstalled = installedModels.some(m => m.startsWith(item.id));
              const isPullingThis = pullProgress?.pulling && pullProgress.model === item.id;
              return (
                <div className="model-store-card" key={item.id}>
                  <div>
                    <div className="model-store-card-head">
                      <span className="model-store-name">{item.name}</span>
                      <span className="model-ram-badge">{item.ram}</span>
                    </div>
                    <p className="model-store-desc">{isEs ? item.desc : item.descEn}</p>
                  </div>
                  {isInstalled ? (
                    <button className="model-download-btn installed" type="button" disabled>
                      ✓ {t('Installed', 'Instalado')}
                    </button>
                  ) : isPullingThis ? (
                    <button className="model-download-btn" type="button" disabled>
                      {t('Downloading', 'Descargando')} ({pullProgress.progress}%)
                    </button>
                  ) : (
                    <button
                      className="model-download-btn"
                      type="button"
                      onClick={() => pullModel(item.id)}
                      disabled={pullProgress?.pulling}
                    >
                      <Download size={12}/> {t('One-click download', 'Descargar 1-Clic')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
export function GenesisOnboardingModal({ onClose, refresh, language = 'en' }) {
  const dialogRef = useDialogFocus(onClose);
  const [specs, setSpecs] = useState(null);
  const [loadingSpecs, setLoadingSpecs] = useState(true);
  const [chatMessages, setChatMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [pullProgress, setPullProgress] = useState(null);
  const chatBottomRef = useRef(null);
  const chatStreamRef = useRef(null);
  const followChatRef = useRef(true);
  const downloadingRef = useRef(false);
  const [notice, setNotice] = useState('');
  const text = conciergeCopy[language] || conciergeCopy.en;
  const fill = (template, values) => Object.entries(values).reduce((message, [key, value]) => message.replaceAll(`{${key}}`, value), template);

  const fetchSpecs = async () => {
    try {
      const res = await fetch('/api/system/specs');
      if (res.ok) {
        const data = await res.json();
        setSpecs(data);
        const downloading = Boolean(data.ollama?.pullState?.pulling);
        setPullProgress(downloading ? data.ollama.pullState : null);
        if (downloadingRef.current && !downloading) refresh();
        downloadingRef.current = downloading;
        if (data.ollama?.pullState?.error) setNotice(data.ollama.pullState.error);
      }
    } catch {} finally {
      setLoadingSpecs(false);
    }
  };

  useEffect(() => {
    fetchSpecs();
    const interval = setInterval(fetchSpecs, 3000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => { setChatMessages([]); }, [language]);

  useEffect(() => {
    if (specs && chatMessages.length === 0) {
      const computer = computerName(specs.platform);
      const hasLocalModel = specs.ollama?.models?.length > 0;
      const initialGreeting = hasLocalModel
        ? fill(text.readyGreeting, { device: localeText(computer.en, computer.es), model: specs.ollama.activeModel })
        : fill(text.noModelGreeting, { platform: localeText(computer.en, computer.es), ram: specs.ramGb, model: specs.recommendedModelLabel });

      setChatMessages([{ role: 'assistant', content: initialGreeting }]);
    }
  }, [specs, language, chatMessages.length]);

  useEffect(() => {
    if (followChatRef.current && chatStreamRef.current) {
      chatStreamRef.current.scrollTop = chatStreamRef.current.scrollHeight;
    }
  }, [chatMessages, sending]);

  const bootstrapLocalAgent = async () => {
    setBootstrapping(true);
    setNotice('');
    try {
      const res = await fetch('/api/onboarding/bootstrap-ollama', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: specs?.recommendedModel })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || text.offlineError);
      if (data.status === 'pulling') {
        setPullProgress({ pulling: true, model: specs?.recommendedModel, progress: 0, status: text.downloading });
      } else if (data.status === 'ready') {
        setChatMessages(prev => [
          ...prev,
          { role: 'assistant', content: fill(text.readyMessage, { model: specs.recommendedModel }) }
        ]);
      }
      fetchSpecs();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBootstrapping(false);
    }
  };

  const sendMessage = async textToSend => {
    const messageText = (textToSend || inputMessage).trim();
    if (!messageText || sending) return;
    setInputMessage('');
    followChatRef.current = true;
    const newHistory = [...chatMessages, { role: 'user', content: messageText }];
    setChatMessages(newHistory);
    setSending(true);

    try {
      const res = await fetch('/api/onboarding/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: newHistory, lang: language })
      });
      const data = await res.json();
      if (!res.ok || !data.content) throw new Error(data.error || text.offlineError);
      setChatMessages(prev => [...prev, { role: 'assistant', content: data.content }]);
    } catch (error) {
      setChatMessages(prev => [
        ...prev,
        { role: 'assistant', content: error.message || text.offlineError }
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <section ref={dialogRef} className="modal genesis-modal" role="dialog" aria-modal="true" aria-label={text.title}>
        <button className="close" onClick={onClose} aria-label={text.close}><X size={18}/></button>

        <div className="genesis-head">
          <p className="eyebrow">{text.eyebrow}</p>
          <h2><Sparkles size={20} color="#6366f1"/> {text.title}</h2>
          <p>{text.intro}</p>
          <button className="text-button concierge-close-button" type="button" onClick={onClose}><X size={14}/> {text.close}</button>

          {specs && (
            <div className="specs-bar">
              <span className="specs-chip"><Cpu size={12}/> {localeText(computerName(specs.platform).en, computerName(specs.platform).es)}</span>
              <span className="specs-chip"><Layers size={12}/> {specs.ramGb} GB RAM ({specs.cpus} CPUs)</span>
              <span className="specs-chip highlight">{text.suggested}: {specs.recommendedModel}</span>
              {specs.ollama?.running && (
                <span className="specs-chip" style={{ background: '#ecfdf5', color: '#059669', borderColor: '#a7f3d0' }}>
                  ✓ {text.ollamaActive} ({specs.ollama.models.length} {text.models})
                </span>
              )}
            </div>
          )}
        </div>

        <div className="genesis-body">
          {(!specs?.ollama?.running || specs?.ollama?.models?.length === 0) && (
            <div style={{ padding: '16px 28px', background: '#fdf4ff', borderBottom: '1px solid #fae8ff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong style={{ display: 'block', fontSize: 13, color: '#86198f' }}>{text.wakeTitle}</strong>
                <span style={{ fontSize: 11.5, color: '#a21caf' }}>{fill(text.wakeBody, { model: specs?.recommendedModelLabel || (language === 'es' ? 'ligero' : 'lightweight') })}</span>
              </div>
              <button
                className="genesis-banner-btn"
                type="button"
                onClick={bootstrapLocalAgent}
                disabled={bootstrapping || pullProgress?.pulling}
              >
                <Play size={13}/> {pullProgress?.pulling ? `${text.downloading} (${pullProgress.progress}%)` : text.wakeButton}
              </button>
            </div>
          )}

          {pullProgress?.pulling && (
            <div style={{ padding: '10px 28px', background: '#f0fdf4', borderBottom: '1px solid #bbf7d0' }}>
              <div className="pull-progress-meta" style={{ margin: '0 0 4px', fontSize: 11.5 }}>
                <span>{text.downloading} {pullProgress.model}: {pullProgress.status}</span>
                <span>{pullProgress.progress}%</span>
              </div>
              <div className="pull-progress-track" style={{ height: 6 }}>
                <div className="pull-progress-fill" style={{ width: `${pullProgress.progress}%` }}/>
              </div>
            </div>
          )}

          {notice && <p className="run-notice" role="alert">{notice}</p>}
          <div className="genesis-chat-stream" ref={chatStreamRef} onScroll={event => { const node = event.currentTarget; followChatRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80; }}>
            {chatMessages.map((msg, idx) => (
              <div key={idx} className={`concierge-bubble ${msg.role}`}>
                <div style={{ fontSize: 11, fontWeight: 800, marginBottom: 4, opacity: 0.8, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  {msg.role === 'assistant' ? `🤖 ${text.assistant}` : `👤 ${text.you}`}
                </div>
                <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
              </div>
            ))}
            {sending && (
              <div className="concierge-bubble agent" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="live-pulse-dot"/> {text.typing}
              </div>
            )}
            <div ref={chatBottomRef}/>
          </div>

          <div className="genesis-suggestions">
            <button className="suggestion-pill" onClick={() => sendMessage(text.codexQuestion)}>
              ⚡ {text.codexQuestion}
            </button>
            <button className="suggestion-pill" onClick={() => sendMessage(text.claudeQuestion)}>
              🟣 {text.claudeQuestion}
            </button>
            <button className="suggestion-pill" onClick={() => sendMessage(text.geminiQuestion)}>
              ✨ {text.geminiQuestion}
            </button>
            <button className="suggestion-pill" onClick={() => sendMessage(text.localQuestion)}>
              🦙 {text.localQuestion}
            </button>
          </div>

          <form className="genesis-input-box" onSubmit={e => { e.preventDefault(); sendMessage(); }}>
            <input
              className="genesis-input-field"
              value={inputMessage}
              onChange={e => setInputMessage(e.target.value)}
              placeholder={text.placeholder}
            />
            <button className="genesis-send-btn" type="submit" disabled={!inputMessage.trim() || sending}>
              <Send size={14}/> {text.send}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
export function CreditsUsageModal({ onClose, onOpenSettings, language = 'en' }) {
  const dialogRef = useDialogFocus(onClose);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const isEs = language === 'es';

  const loadBalances = async () => {
    try {
      setRefreshing(true);
      const res = await fetch('/api/providers/balances');
      if (res.ok) {
        setData(await res.json());
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadBalances();
  }, []);

  const balances = data?.balances || {};
  const metrics = data?.metrics || { totalTokens: 0, totalCostUsd: 0, totalRuns: 0, byProvider: {} };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section ref={dialogRef} className="modal credits-modal" role="dialog" aria-modal="true" aria-label={isEs ? 'Tokens y saldos disponibles' : 'Tokens and available balances'} onClick={e => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label={isEs ? 'Cerrar saldos' : 'Close balances'}><X size={18}/></button>

        <div className="credits-head">
          <p className="eyebrow">{isEs ? 'MONITOR DE RECURSOS & FACTURACIÓN LOCAL' : 'RESOURCE MONITOR & LOCAL BILLING'}</p>
          <h2><Coins size={22} color="#b45309"/> {isEs ? 'Tokens & Saldos Disponibles' : 'Tokens & Available Balances'}</h2>
          <p>{isEs ? 'Supervisa el saldo en tiempo real de tus APIs, tu consumo total de tokens y la cuota de cada proveedor.' : 'Monitor real-time API balances, total token usage, and quotas for each provider.'}</p>
        </div>

        <div className="credits-body">
          <div className="credits-summary-row">
            <div className="credits-summary-card">
              <span className="credits-summary-label">{isEs ? 'Tokens Consumidos' : 'Consumed Tokens'}</span>
              <span className="credits-summary-value">{metrics.totalTokens.toLocaleString()}</span>
              <span className="credits-summary-sub">{isEs ? 'En todas las ejecuciones locales' : 'Across all local executions'}</span>
            </div>
            <div className="credits-summary-card">
              <span className="credits-summary-label">{isEs ? 'Costo Total Estimado' : 'Estimated Total Cost'}</span>
              <span className="credits-summary-value">${metrics.totalCostUsd.toFixed(4)} USD</span>
              <span className="credits-summary-sub">{isEs ? 'APIs en la nube (V3/R1)' : 'Cloud APIs (V3/R1)'}</span>
            </div>
            <div className="credits-summary-card">
              <span className="credits-summary-label">{isEs ? 'Tareas Ejecutadas' : 'Executed Tasks'}</span>
              <span className="credits-summary-value">{metrics.totalRuns}</span>
              <span className="credits-summary-sub">{isEs ? 'Auditadas por Orbit' : 'Audited by Orbit'}</span>
            </div>
            <div className="credits-summary-card" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
              <button
                className="new-button"
                type="button"
                style={{ width: '100%', height: '100%', justifyContent: 'center' }}
                onClick={loadBalances}
                disabled={refreshing}
              >
                <RefreshCw size={14} className={refreshing ? 'spinning' : ''}/> {refreshing ? (isEs ? 'Consultando…' : 'Checking…') : (isEs ? 'Actualizar Saldos' : 'Refresh Balances')}
              </button>
            </div>
          </div>

          <div>
            <div className="credits-section-title">
              <span>{isEs ? 'Saldos y Cuotas de Modelos' : 'Model Balances & Quotas'}</span>
              <small style={{ fontWeight: 400, textTransform: 'none', color: '#64748b' }}>{isEs ? 'Conexión cifrada a los proveedores oficiales' : 'Encrypted connection to official providers'}</small>
            </div>

            <div className="credits-cards-grid">
              {/* DeepSeek */}
              <div className="credit-provider-card">
                <div>
                  <div className="credit-card-top">
                    <span className="credit-provider-name">🐳 DeepSeek Cloud</span>
                    <span className="credit-type-tag payg">{isEs ? 'Pago por Uso' : 'Pay As You Go'}</span>
                  </div>
                  <div className="credit-balance-hero highlight">
                    {balances.deepseek?.balanceDisplay || (isEs ? 'Consultando…' : 'Checking…')}
                  </div>
                  <div className="credit-meta-list">
                    {balances.deepseek?.details && (
                      <>
                        <div><span>{isEs ? 'Saldo recargado:' : 'Topped-up balance:'}</span><strong>{balances.deepseek.details.toppedUp}</strong></div>
                        <div><span>{isEs ? 'Saldo promocional:' : 'Granted balance:'}</span><strong>{balances.deepseek.details.granted}</strong></div>
                      </>
                    )}
                    <div><span>{isEs ? 'Tarifa V3:' : 'V3 rate:'}</span><strong>$0.14 / $0.28 {isEs ? 'por 1M' : 'per 1M'}</strong></div>
                    <div><span>{isEs ? 'Tarifa R1:' : 'R1 rate:'}</span><strong>$0.55 / $2.19 {isEs ? 'por 1M' : 'per 1M'}</strong></div>
                  </div>
                </div>
                <div className="credit-card-footer">
                  <span style={{ color: '#64748b' }}>{balances.deepseek?.configured ? (isEs ? '✓ Clave activa' : '✓ Active key') : (isEs ? 'Sin clave API' : 'No API key')}</span>
                  <a href="https://platform.deepseek.com/top_up" target="_blank" rel="noreferrer" className="credit-link-btn">
                    {isEs ? 'Recargar saldo' : 'Top up balance'} <ExternalLink size={11}/>
                  </a>
                </div>
              </div>

              {/* Gemini */}
              <div className="credit-provider-card">
                <div>
                  <div className="credit-card-top">
                    <span className="credit-provider-name">✨ Google Gemini Pro</span>
                    <span className="credit-type-tag free">{isEs ? '100% Gratis' : '100% Free'}</span>
                  </div>
                  <div className="credit-balance-hero free">
                    {isEs ? 'Tier Gratuito Activo' : 'Active Free Tier'}
                  </div>
                  <div className="credit-meta-list">
                    <div><span>{isEs ? 'Cuota por minuto:' : 'Rate per minute:'}</span><strong>15 RPM / 1M TPM</strong></div>
                    <div><span>{isEs ? 'Cuota diaria:' : 'Daily quota:'}</span><strong>{isEs ? '1,500 peticiones / día' : '1,500 req / day'}</strong></div>
                    <div><span>{isEs ? 'Costo mensual:' : 'Monthly cost:'}</span><strong>$0.00 USD</strong></div>
                    <div><span>{isEs ? 'Ventana contexto:' : 'Context window:'}</span><strong>1M+ tokens</strong></div>
                  </div>
                </div>
                <div className="credit-card-footer">
                  <span style={{ color: '#64748b' }}>Google AI Studio</span>
                  <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" className="credit-link-btn">
                    {isEs ? 'Ver cuota oficial' : 'View official quota'} <ExternalLink size={11}/>
                  </a>
                </div>
              </div>

              {/* Ollama */}
              <div className="credit-provider-card">
                <div>
                  <div className="credit-card-top">
                    <span className="credit-provider-name">🦙 Ollama Local</span>
                    <span className="credit-type-tag free">{isEs ? 'Ilimitado' : 'Unlimited'}</span>
                  </div>
                  <div className="credit-balance-hero free">
                    {isEs ? 'Ilimitado (Hardware Local)' : 'Unlimited (Local Hardware)'}
                  </div>
                  <div className="credit-meta-list">
                    <div><span>{isEs ? 'Costo por token:' : 'Cost per token:'}</span><strong>$0.00 USD</strong></div>
                    <div><span>{isEs ? 'Límite de uso:' : 'Usage limit:'}</span><strong>{isEs ? 'Sin límite' : 'No limit'}</strong></div>
                    <div><span>{isEs ? 'Consumo:' : 'Hardware:'}</span><strong>{isEs ? 'Memoria RAM & Chip local' : 'RAM & Local Chip'}</strong></div>
                    <div><span>{isEs ? 'Privacidad:' : 'Privacy:'}</span><strong>100% Offline</strong></div>
                  </div>
                </div>
                <div className="credit-card-footer">
                  <span style={{ color: '#64748b' }}>{isEs ? 'Privado en tu equipo' : 'Private on your machine'}</span>
                  <button type="button" className="credit-link-btn" onClick={onOpenSettings} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                    {isEs ? 'Administrar modelos' : 'Manage models'}
                  </button>
                </div>
              </div>

              {/* Codex */}
              <div className="credit-provider-card">
                <div>
                  <div className="credit-card-top">
                    <span className="credit-provider-name">⚡ Codex (OpenAI)</span>
                    <span className="credit-type-tag sub">{isEs ? 'Suscripción' : 'Subscription'}</span>
                  </div>
                  <div className="credit-balance-hero">
                    ChatGPT Plus / Team
                  </div>
                  <div className="credit-meta-list">
                    <div><span>{isEs ? 'Modalidad:' : 'Billing:'}</span><strong>{isEs ? 'Tarifa plana ($20/mes)' : 'Flat rate ($20/mo)'}</strong></div>
                    <div><span>{isEs ? 'Costo en Orbit:' : 'Cost in Orbit:'}</span><strong>{isEs ? '$0.00 por token' : '$0.00 per token'}</strong></div>
                    <div><span>{isEs ? 'Sesión:' : 'Session:'}</span><strong>{isEs ? 'CLI Oficial local' : 'Official local CLI'}</strong></div>
                    <div><span>{isEs ? 'Edición de código:' : 'Code editing:'}</span><strong>{isEs ? 'Agente directo' : 'Direct agent'}</strong></div>
                  </div>
                </div>
                <div className="credit-card-footer">
                  <span style={{ color: '#64748b' }}>{isEs ? 'Sesión local vinculada' : 'Local session linked'}</span>
                  <a href="https://chatgpt.com/#pricing" target="_blank" rel="noreferrer" className="credit-link-btn">
                    {isEs ? 'Ver suscripción' : 'View subscription'} <ExternalLink size={11}/>
                  </a>
                </div>
              </div>

              {/* Claude */}
              <div className="credit-provider-card">
                <div>
                  <div className="credit-card-top">
                    <span className="credit-provider-name">🟣 Claude Code</span>
                    <span className="credit-type-tag sub">{isEs ? 'Suscripción / Prepago' : 'Subscription / Prepaid'}</span>
                  </div>
                  <div className="credit-balance-hero">
                    Claude Pro ($20/mes)
                  </div>
                  <div className="credit-meta-list">
                    <div><span>{isEs ? 'Modalidad:' : 'Billing:'}</span><strong>Claude Pro / Console</strong></div>
                    <div><span>{isEs ? 'Guardarraíl Orbit:' : 'Orbit guardrail:'}</span><strong>{isEs ? 'Máx $2.00 por tarea' : 'Max $2.00 per task'}</strong></div>
                    <div><span>{isEs ? 'Modelo:' : 'Model:'}</span><strong>Sonnet (ORBIT_CLAUDE_MODEL)</strong></div>
                    <div><span>{isEs ? 'Seguridad:' : 'Security:'}</span><strong>{isEs ? 'Aprobación local' : 'Local approval'}</strong></div>
                  </div>
                </div>
                <div className="credit-card-footer">
                  <span style={{ color: '#64748b' }}>{isEs ? 'Guardarraíl activo' : 'Guardrail active'}</span>
                  <a href="https://console.anthropic.com/settings/plans" target="_blank" rel="noreferrer" className="credit-link-btn">
                    {isEs ? 'Ver saldo Anthropic' : 'View Anthropic balance'} <ExternalLink size={11}/>
                  </a>
                </div>
              </div>
            </div>
          </div>

          {metrics.byProvider && Object.keys(metrics.byProvider).length > 0 && (
            <div>
              <div className="credits-section-title">
                <span>{isEs ? 'Historial de Consumo por Proveedor' : 'Consumption History by Provider'}</span>
              </div>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                      <th style={{ padding: '8px 14px' }}>{isEs ? 'Proveedor' : 'Provider'}</th>
                      <th style={{ padding: '8px 14px' }}>{isEs ? 'Tareas' : 'Tasks'}</th>
                      <th style={{ padding: '8px 14px' }}>{isEs ? 'Tokens Usados' : 'Tokens Used'}</th>
                      <th style={{ padding: '8px 14px' }}>{isEs ? 'Costo Estimado' : 'Estimated Cost'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(metrics.byProvider).map(([p, item]) => (
                      <tr key={p} style={{ borderBottom: '1px solid #e2e8f0' }}>
                        <td style={{ padding: '8px 14px', fontWeight: 600, textTransform: 'capitalize' }}>{p}</td>
                        <td style={{ padding: '8px 14px' }}>{item.runs}</td>
                        <td style={{ padding: '8px 14px' }}>{item.tokens.toLocaleString()}</td>
                        <td style={{ padding: '8px 14px', color: item.cost > 0 ? '#b45309' : '#16a34a', fontWeight: 600 }}>
                          {item.cost > 0 ? `$${item.cost.toFixed(4)} USD` : (isEs ? '$0.00 (Plan/Gratis)' : '$0.00 (Plan/Free)')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
