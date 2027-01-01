import { Check, RefreshCw } from 'lucide-react';
import { ModelHubOnboarding } from './model-hub.jsx';
import { localeText } from './ui-shared.jsx';
import { useEffect, useRef, useState } from 'react';

export function LocalProfile({ profile, onChange, copy }) {
  const defaults = { name: '', role: copy.projectProfileDefaultRole, workspace: copy.projectProfileDefaultWorkspace };
  const storedDraft = useRef(null);
  const initialized = useRef(false);
  if (!initialized.current) {
    initialized.current = true;
    try { storedDraft.current = JSON.parse(sessionStorage.getItem('orbit-profile-draft') || 'null'); } catch {}
  }
  const dirtyRef = useRef(Boolean(storedDraft.current));
  const [draft, setDraft] = useState(() => storedDraft.current || defaults);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  useEffect(() => {
    if (!dirtyRef.current) setDraft({ name: profile?.name || '', role: profile?.role || copy.projectProfileDefaultRole, workspace: profile?.workspace || copy.projectProfileDefaultWorkspace });
  }, [profile?.name, profile?.role, profile?.workspace, copy.projectProfileDefaultRole, copy.projectProfileDefaultWorkspace]);
  const updateDraft = next => {
    dirtyRef.current = true; setDraft(next); setNotice('');
    try { sessionStorage.setItem('orbit-profile-draft', JSON.stringify(next)); } catch {}
  };
  const save = async event => {
    event.preventDefault();
    if (savingRef.current) return;
    savingRef.current = true; setSaving(true);
    try {
      const response = await fetch('/api/profile', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || localeText('Could not save profile.', 'No se pudo guardar el perfil.'));
      dirtyRef.current = false;
      try { sessionStorage.removeItem('orbit-profile-draft'); } catch {}
      onChange(body); setNotice(localeText('Local profile saved.', 'Perfil local guardado.'));
    } catch (error) { setNotice(error.message); } finally { savingRef.current = false; setSaving(false); }
  };
  const clear = async () => {
    if (savingRef.current || !window.confirm(localeText('Sign out of this local profile?', '¿Cerrar sesión de este perfil local?'))) return;
    try {
      const response = await fetch('/api/profile', { method: 'DELETE' });
      if (!response.ok) throw new Error(localeText('Could not sign out. Please try again.', 'No se pudo cerrar sesión. Inténtalo de nuevo.'));
      dirtyRef.current = false;
      try { sessionStorage.removeItem('orbit-profile-draft'); } catch {}
      onChange(null); setDraft(defaults);
    } catch (error) { setNotice(error.message); }
  };
  return <section className="panel api-connection"><p className="eyebrow">{copy.localProfile}</p><h2>{profile?.name || copy.createProfile}</h2><p className="secret-copy">{copy.profileHint}</p><form className="profile-form" onSubmit={save} onKeyDown={event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); event.stopPropagation(); event.currentTarget.requestSubmit(); } }}><label>{copy.name}<input name="name" value={draft.name} disabled={saving} onChange={event => updateDraft({ ...draft, name: event.target.value })} placeholder={copy.name} required/></label><label>{copy.role}<input name="role" value={draft.role} disabled={saving} onChange={event => updateDraft({ ...draft, role: event.target.value })} placeholder={copy.role}/></label><label>{copy.workspaceName}<input name="workspace" value={draft.workspace} disabled={saving} onChange={event => updateDraft({ ...draft, workspace: event.target.value })} placeholder={copy.workspaceName}/></label><div className="profile-actions"><button className="new-button" disabled={saving} title="⌘/Ctrl+S">{copy.saveProfile}</button>{profile && <button type="button" className="text-button danger-button" disabled={saving} onClick={clear}>{copy.signOut}</button>}</div></form>{notice && <p className="run-notice" role="status">{notice}</p>}</section>;
}
function TwilioSettings({ refresh, language = 'en' }) {
  const isEs = language === 'es';
  const t = (english, spanish) => isEs ? spanish : english;
  const [accountSid, setAccountSid] = useState('');
  const [authToken, setAuthToken] = useState('');
  const [phone, setPhone] = useState('');
  const [publicUrl, setPublicUrl] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [status, setStatus] = useState(null);
  const [notice, setNotice] = useState('');
  const load = async () => { const response = await fetch('/api/connections/whatsapp'); if (response.ok) { const body = await response.json(); setStatus(body); setEnabled(body.channelEnabled); } };
  useEffect(() => { load(); }, []);
  const save = async event => { event.preventDefault(); setNotice(t('Saving local configuration…', 'Guardando configuración local…')); try { const response = await fetch('/api/connections/twilio', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountSid, authToken, phone, publicUrl, enabled }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error); setAuthToken(''); setNotice(body.message); setStatus(body); refresh(); } catch (error) { setNotice(error.message); } };
  const disconnect = async () => {
    if (!window.confirm(t('Disconnect WhatsApp and remove local credentials?', '¿Desconectar WhatsApp y eliminar las credenciales locales?'))) return;
    try {
      const response = await fetch('/api/connections/whatsapp', { method: 'DELETE' }); const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || t('Could not disconnect WhatsApp.', 'No se pudo desconectar WhatsApp.'));
      setNotice(body.message || t('WhatsApp disconnected.', 'WhatsApp desconectado.')); setStatus(null); setAccountSid(''); setAuthToken(''); setPhone(''); setPublicUrl(''); refresh();
    } catch (error) { setNotice(error.message); }
  };
  return <section className="panel api-connection twilio-settings"><p className="eyebrow">{t('MOBILE REMOTE CONTROL · TWILIO WHATSAPP', 'CONTROL REMOTO MÓVIL · TWILIO WHATSAPP')}</p><div className="api-heading"><div><h2>WhatsApp {t('to', 'a')} Orbit</h2><p>{t('Only your phone can start work. Every change stays on a copy until you say yes.', 'Solo tu teléfono puede empezar el trabajo. Cada cambio se queda en una copia hasta que tú digas que sí.')}</p></div><span className={status?.enabled ? 'setup-state ready' : 'setup-state'}>{status?.enabled ? t('Protected and active', 'Protegido y activo') : t('Not configured', 'Sin configurar')}</span></div>{status?.enabled ? <><p className="secret-copy">{t('Twilio signature verification and your whitelisted phone are configured only on this Mac.', 'La verificación de firma de Twilio y tu teléfono autorizado se configuran solo en esta Mac.')}</p><code className="webhook-url">{status.webhookUrl}</code><button className="text-button danger-button" onClick={disconnect}>{t('Disconnect WhatsApp', 'Desconectar WhatsApp')}</button></> : <form className="api-key-form twilio-form" onSubmit={save}><label>{t('Authorized phone number', 'Número de teléfono autorizado')}<input value={phone} onChange={event => setPhone(event.target.value)} placeholder="+15551234567" required/></label><label>{t('Public HTTPS URL', 'URL HTTPS pública')}<input value={publicUrl} onChange={event => setPublicUrl(event.target.value)} placeholder="https://your-tunnel.example.com" required/></label><label>Twilio Account SID ({t('optional', 'opcional')})<input value={accountSid} onChange={event => setAccountSid(event.target.value)} autoComplete="off" placeholder="AC…"/></label><label>Twilio Auth Token<input type="password" value={authToken} onChange={event => setAuthToken(event.target.value)} autoComplete="off" placeholder={t('Paste your token', 'Pega tu token')} required/></label><label className="whatsapp-enabled"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)}/>{t('Enable WhatsApp channel', 'Activar canal de WhatsApp')}</label><button className="new-button" type="submit">{t('Save connection', 'Guardar conexión')} <Check size={15}/></button></form>}<small className="webhook-help">{t('In Twilio, configure the webhook URL as ', 'En Twilio, configura la URL de webhook como ')}<code>https://your-public-url/api/webhooks/twilio-whatsapp</code>. {t('Voice notes require transcription before processing as tasks.', 'Las notas de voz requieren transcripción antes de procesarse como tareas.')}</small>{notice && <p className="run-notice">{notice}</p>}</section>;
}
function TelegramMediaModes({ language = 'en' }) {
  const isEs = language === 'es';
  const t = (english, spanish) => isEs ? spanish : english;
  const [capabilities, setCapabilities] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const load = async () => { const response = await fetch('/api/capabilities/media'); if (response.ok) setCapabilities(await response.json()); };
  useEffect(() => { load(); }, []);
  const install = async mode => {
    const vision = mode === 'vision';
    const message = vision
      ? t('Download the optional local image-analysis model (about 7.8 GB) to this computer? Images remain local and Orbit will not enable it automatically.', '¿Descargar el modelo opcional de análisis visual local (unos 7,8 GB) en este equipo? Las imágenes permanecen locales y Orbit no lo activará automáticamente.')
      : t('Install the optional local voice-transcription engine on this computer? Voice notes remain local and Orbit will not enable it automatically.', '¿Instalar el motor opcional de transcripción local en este equipo? Las notas de voz permanecen locales y Orbit no lo activará automáticamente.');
    if (!window.confirm(message)) return;
    setBusy(mode); setNotice(vision ? t('Downloading the local vision model. This can take several minutes…', 'Descargando el modelo visual local. Puede tardar varios minutos…') : t('Installing local voice transcription…', 'Instalando transcripción de voz local…'));
    try { const response = await fetch(`/api/capabilities/${mode}/install`, { method: 'POST' }); const body = await response.json(); if (!response.ok) throw new Error(body.error); setNotice(body.message); setCapabilities(body); }
    catch (error) { setNotice(error.message || t('Installation could not complete.', 'No se pudo completar la instalación.')); }
    finally { setBusy(''); load(); }
  };
  const toggle = async mode => {
    const enabled = !capabilities?.[mode]?.enabled;
    setBusy(mode);
    try { const response = await fetch('/api/capabilities/media', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [mode === 'voice' ? 'voiceEnabled' : 'visionEnabled']: enabled }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error); setCapabilities(body); setNotice(`${mode === 'voice' ? t('Voice notes', 'Notas de voz') : t('Image analysis', 'Análisis visual')} ${enabled ? t('enabled', 'activado') : t('disabled', 'desactivado')}.`); }
    catch (error) { setNotice(error.message || t('Could not update this mode.', 'No se pudo actualizar este modo.')); }
    finally { setBusy(''); }
  };
  const card = (mode, title, icon, detail) => {
    const config = capabilities?.[mode]; const installing = busy === mode || capabilities?.installing?.[mode];
    return <article className="telegram-media-card" key={mode}><div className="telegram-media-head"><span className="telegram-media-icon">{icon}</span><div><strong>{title}</strong><small>{config?.engine || t('Checking local capability…', 'Comprobando capacidad local…')}{config?.model ? ` · ${config.model}` : ''}</small></div><span className={config?.enabled ? 'setup-state ready' : config?.ready ? 'setup-state' : 'setup-state'}>{config?.enabled ? t('Enabled', 'Activado') : config?.ready ? t('Installed', 'Instalado') : t('Optional', 'Opcional')}</span></div><p>{detail}</p><small className="telegram-media-privacy">{config?.description || t('Private local processing. Nothing is sent to a cloud AI provider.', 'Procesamiento privado local. No se envía nada a un proveedor de IA en la nube.')}</small><div className="telegram-media-actions">{config?.ready ? <button className="text-button" type="button" onClick={() => toggle(mode)} disabled={installing}>{config.enabled ? t('Disable', 'Desactivar') : t('Enable', 'Activar')}</button> : <button className="new-button" type="button" onClick={() => install(mode)} disabled={installing}>{installing ? (mode === 'vision' ? t('Downloading…', 'Descargando…') : t('Installing…', 'Instalando…')) : `${t('Install', 'Instalar')} ${mode === 'vision' ? t('local vision', 'visión local') : t('voice support', 'soporte de voz')}`}</button>}</div></article>;
  };
  return <section className="panel api-connection telegram-media-settings"><p className="eyebrow">{t('OPTIONAL PRIVATE MEDIA · TELEGRAM', 'MEDIOS PRIVADOS OPCIONALES · TELEGRAM')}</p><div className="api-heading"><div><h2>{t('Voice notes and screenshots', 'Notas de voz y capturas')}</h2><p>{t('Give your client guided, opt-in media controls. The engines run on this computer, and raw audio or images are deleted after use.', 'Ofrece controles guiados y opcionales de medios. Los motores funcionan en este equipo y el audio o imágenes sin procesar se eliminan después de usarse.')}</p></div></div><div className="telegram-media-grid">{card('voice', t('Voice notes to agent', 'Notas de voz al agente'), '🎙️', t('Speak a task. Orbit transcribes it locally, then treats the transcript like a normal Telegram instruction.', 'Dicta una tarea. Orbit la transcribe localmente y trata el texto como una instrucción normal de Telegram.'))}{card('vision', t('Screenshot to agent', 'Captura al agente'), '🖼️', t('Send an image with a caption such as “my-app: match this layout”. Orbit analyses the visual reference locally.', 'Envía una imagen con un texto como “my-app: iguala este diseño”. Orbit analiza la referencia visual localmente.'))}</div>{notice && <p className="run-notice">{notice}</p>}<small className="webhook-help">{t('A client must explicitly install and then enable each mode. Voice notes work as instructions; images require a caption to prevent accidental tasks.', 'El cliente debe instalar y luego activar cada modo explícitamente. Las notas de voz funcionan como instrucciones; las imágenes necesitan un texto para evitar tareas accidentales.')}</small></section>;
}
function TelegramSettings({ refresh, language = 'en' }) {
  const isEs = language === 'es';
  const t = (english, spanish) => isEs ? spanish : english;
  const [botToken, setBotToken] = useState('');
  const [authorizedUserId, setAuthorizedUserId] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [status, setStatus] = useState(null);
  const [notice, setNotice] = useState('');
  const [detecting, setDetecting] = useState(false);
  const load = async () => { const response = await fetch('/api/connections/telegram'); if (response.ok) { const body = await response.json(); setStatus(body); setEnabled(body.channelEnabled); } };
  useEffect(() => { load(); }, []);
  const save = async event => {
    event.preventDefault(); setNotice(t('Verifying your Telegram bot…', 'Verificando tu bot de Telegram…'));
    try {
      const response = await fetch('/api/connections/telegram', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ botToken, authorizedUserId, enabled }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error);
      setBotToken(''); setNotice(body.message); setStatus(body); refresh();
    } catch (error) { setNotice(error.message || t('Could not connect Telegram.', 'No se pudo conectar Telegram.')); }
  };
  const disconnect = async () => {
    if (!window.confirm(t('Disconnect Telegram and remove the bot token from this Mac?', '¿Desconectar Telegram y eliminar el token del bot de esta Mac?'))) return;
    try {
      const response = await fetch('/api/connections/telegram', { method: 'DELETE' }); const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || t('Could not disconnect Telegram.', 'No se pudo desconectar Telegram.'));
      setNotice(body.message || t('Telegram disconnected.', 'Telegram desconectado.')); setStatus(null); setBotToken(''); setAuthorizedUserId(''); refresh();
    } catch (error) { setNotice(error.message); }
  };
  const detectUser = async () => {
    if (!botToken.trim()) { setNotice(t('Paste your bot token first, then click Detect my ID.', 'Primero pega el token del bot y luego haz clic en Detectar mi ID.')); return; }
    setDetecting(true); setNotice(t('Looking for the latest private message to your bot…', 'Buscando el último mensaje privado enviado a tu bot…'));
    try {
      const response = await fetch('/api/connections/telegram/detect-user', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ botToken }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error);
      setAuthorizedUserId(body.authorizedUserId); setNotice(t(`Found your Telegram ID${body.displayName ? ` for ${body.displayName}` : ''}.`, `Se encontró tu ID de Telegram${body.displayName ? ` para ${body.displayName}` : ''}.`));
    } catch (error) { setNotice(error.message || t('Could not find a Telegram user ID.', 'No se pudo encontrar un ID de usuario de Telegram.')); } finally { setDetecting(false); }
  };
  return <><section className="panel api-connection telegram-settings"><p className="eyebrow">{t('FREE REMOTE CONTROL · TELEGRAM', 'CONTROL REMOTO GRATIS · TELEGRAM')}</p><div className="api-heading"><div><h2>Telegram {t('to', 'a')} Orbit</h2><p>{t('Free private control with no public webhook or tunnel. Orbit polls Telegram securely from this computer; only your approved Telegram account can start work.', 'Control privado gratuito sin webhook público ni túnel. Orbit consulta Telegram de forma segura desde este equipo; solo tu cuenta aprobada puede iniciar trabajo.')}</p></div><span className={status?.enabled ? 'setup-state ready' : 'setup-state'}>{status?.enabled ? t('Private and active', 'Privado y activo') : t('Not configured', 'Sin configurar')}</span></div>{status?.enabled ? <><p className="secret-copy">{status.botUsername ? `${t('Connected as', 'Conectado como')} @${status.botUsername}. ` : ''}{t('Your bot token and approved Telegram user ID are stored only in this computer’s private configuration.', 'El token del bot y tu ID de usuario autorizado se guardan solo en la configuración privada de este equipo.')}</p><button className="text-button danger-button" onClick={disconnect}>{t('Disconnect Telegram', 'Desconectar Telegram')}</button></> : <form className="api-key-form telegram-form" onSubmit={save}><label>{t('Bot token from', 'Token del bot de')} @BotFather<input type="password" autoComplete="off" value={botToken} onChange={event => setBotToken(event.target.value)} placeholder="123456:ABC…" required/></label><label>{t('Your Telegram numeric user ID', 'Tu ID numérico de usuario de Telegram')}<div className="telegram-id-field"><input inputMode="numeric" autoComplete="off" value={authorizedUserId} onChange={event => setAuthorizedUserId(event.target.value.replace(/\D/g, ''))} placeholder={t('e.g. 123456789', 'p. ej. 123456789')} required/><button type="button" className="text-button" onClick={detectUser} disabled={detecting}>{detecting ? t('Detecting…', 'Detectando…') : t('Detect my ID', 'Detectar mi ID')}</button></div></label><label className="whatsapp-enabled"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)}/>{t('Enable Telegram channel', 'Activar canal de Telegram')}</label><button className="new-button" type="submit">{t('Save private connection', 'Guardar conexión privada')} <Check size={15}/></button></form>}<small className="webhook-help">{t('Setup: create a bot in ', 'Configuración: crea un bot en ')}<code>@BotFather</code>, {t('open a private chat with it and send ', 'abre un chat privado con él y envía ')}<code>/start</code>. {t('Paste its token, then use ', 'Pega su token y usa ')}<strong>{t('Detect my ID', 'Detectar mi ID')}</strong>. {t('Unlike WhatsApp, Telegram does not bill per message and does not require a public URL.', 'A diferencia de WhatsApp, Telegram no cobra por mensaje ni requiere una URL pública.')}</small>{notice && <p className="run-notice">{notice}</p>}</section><TelegramMediaModes language={language}/></>;
}
export function SettingsPanel({ projects, providers, refresh, onOpenGenesis, language = 'en' }) {
  const [reviews, setReviews] = useState({});
  const [notice, setNotice] = useState('');
  const isEs = language === 'es';
  const review = async project => {
    setNotice(isEs ? `Verificando ${project.name}…` : `Checking ${project.name}…`);
    const response = await fetch(`/api/github/${project.id}`); const body = await response.json();
    if (!response.ok) { setNotice(body.error || (isEs ? 'No se pudo conectar a GitHub.' : 'Could not connect to GitHub.')); return; }
    setReviews(current => ({ ...current, [project.id]: body })); setNotice(isEs ? `GitHub conectado: ${project.name}.` : `GitHub connected: ${project.name}.`);
  };
  return <section className="settings-page">
    <div className="settings-intro">
      <p className="eyebrow">{isEs ? 'CONEXIONES LOCALES & PROVEEDORES' : 'LOCAL CONNECTIONS & PROVIDERS'}</p>
      <h2>{isEs ? 'Hub Central de Modelos e Inteligencia Artificial' : 'Central Model & AI Hub'}</h2>
      <p>{isEs ? 'Configura tus modelos locales y en la nube. Todas las llaves se guardan en tu archivo privado .env sin exponerse a Git.' : 'Configure your local and cloud models. All keys are stored in your private .env file without being exposed to Git.'}</p>
    </div>
    <ModelHubOnboarding providers={providers} refresh={refresh} onOpenGenesis={onOpenGenesis} language={language}/>
    <TelegramSettings refresh={refresh} language={language}/>
    <TwilioSettings refresh={refresh} language={language}/>
    <div className="settings-grid">
      <section className="panel">
        <p className="eyebrow">LOCAL & CLOUD CODING</p>
        <h2>{isEs ? 'Elige el modelo para cada tarea' : 'Choose a model for each task'}</h2>
        <p className="settings-copy">{isEs ? 'En Agentes puedes elegir programar o solo planificar. Todos los proveedores de texto pueden intentar cambios de código. Las recomendaciones son opcionales; los cambios pasan por verificación antes de fusionarse.' : 'In Agents, choose coding or planning for each task. Every connected text provider can attempt code changes. Recommendations are optional; changes go through verification before merge.'}</p>
      </section>
      <section className="panel">
        <p className="eyebrow">GITHUB</p>
        <h2>{isEs ? 'Repositorios privados' : 'Private repositories'}</h2>
        <p className="settings-copy">{isEs ? 'Tu token vive exclusivamente en tu archivo .env. Usa estos botones para verificar conectividad con GitHub.' : 'Your token lives exclusively in your .env file. Use these buttons to verify connectivity with GitHub.'}</p>
        {projects.map(project => <div className="github-setting" key={project.id}><div><strong>{project.name}</strong><small>{project.githubRepo || (isEs ? 'Sin repositorio configurado' : 'No repository configured')}</small></div><button className="text-button" disabled={!project.githubRepo} onClick={() => review(project)}>{isEs ? 'Verificar GitHub' : 'Check GitHub'} <RefreshCw size={14}/></button>{reviews[project.id] && <span className="github-ok">{isEs ? `Conectado · ${reviews[project.id].openPullRequests.length} PRs abiertas` : `Connected · ${reviews[project.id].openPullRequests.length} open PRs`}</span>}</div>)}
        {notice && <p className="run-notice">{notice}</p>}
      </section>
    </div>
  </section>;
}
