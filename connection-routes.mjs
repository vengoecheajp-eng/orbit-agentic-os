// Extracted from server.mjs. Shared server state is passed in explicitly.
import os from 'node:os';
import { existsSync, writeFileSync, chmodSync, unlinkSync } from 'node:fs';
import { basename } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { isSimpleLocalTask } from './provider-route.mjs';
import { pageOpenPlan } from './desk-shell.mjs';
import { OPEN_MODELS, pickOpenModel, safeOpenModelName } from './open-models.mjs';
import { generateFallbackConciergeReply } from './concierge-card.mjs';
import { commandExists, isGitRepo } from './tool-check.mjs';
import { escapeTwiml, validTwilioSignature } from './phone-guard.mjs';

export function registerConnectionRoutes({ addTriggerCard, CLAUDE, CODEX, LOCAL_BASE_URL, PROVIDER_SETTINGS_FILE, TELEGRAM_STATE_FILE, VISION_MODEL, VOICE_PYTHON, app, chooseProvider, clearLocalSecret, cloudPlanConfig, launchProviderRun, localModels, mediaInstallation, mediaModesConfig, providerRunModel, providers, readProjects, readProviderSettings, resolveLocalModel, runLocalCommand, saveRun, setLocalSecret, setProviderEnabled, setTelegramBotUsername, startTelegramPolling, stopTelegramPolling, telegramConfig, telegramRequestWithToken, verifyTelegramBotToken, whatsappConfig }) {
app.post('/api/connections/:provider/login', (req, res) => {
  const commands = { codex: [CODEX, 'login'], claude: [CLAUDE, 'auth', 'login'] };
  const selected = commands[req.params.provider];
  if (!selected) return res.status(404).json({ error: 'This provider does not use terminal login.' });
  if (!commandExists(selected[0])) return res.status(422).json({ error: 'First install this provider on your machine.' });
  if (process.platform !== 'darwin') return res.status(422).json({ error: `Run \`${selected.slice(1).join(' ')}\` with ${basename(selected[0])} in a terminal on this computer, then return to Orbit. It is detected automatically.` });
  const command = selected.map(part => `'${String(part).replace(/'/g, "'\\\"'\\\"'")}'`).join(' ');
  const script = `tell application "Terminal" to activate\ntell application "Terminal" to do script ${JSON.stringify(command)}`;
  const child = spawn('osascript', ['-e', script], { detached: true, stdio: 'ignore' });
  child.unref();
  res.status(202).json({ ok: true, message: 'Opened official terminal. Complete the login and return to Orbit.' });
});
app.put('/api/connections/gemini/key', (req, res) => {
  const apiKey = String(req.body.apiKey || '').trim();
  if (apiKey.length < 12 || /\s/.test(apiKey)) return res.status(400).json({ error: 'API key appears invalid. Paste the full key without spaces.' });
  setLocalSecret('GEMINI_API_KEY', apiKey);
  res.json({ ok: true, message: 'Gemini connected successfully. Key is stored only on this computer.' });
});
app.delete('/api/connections/gemini', (_req, res) => {
  clearLocalSecret('GEMINI_API_KEY');
  res.json({ ok: true, message: 'Gemini disconnected from Orbit. Key was removed from this machine.' });
});
app.put('/api/connections/deepseek/key', (req, res) => {
  const apiKey = String(req.body.apiKey || '').trim();
  if (apiKey.length < 10 || /\s/.test(apiKey)) return res.status(400).json({ error: 'DeepSeek API key appears invalid. Paste the full key without spaces.' });
  setLocalSecret('DEEPSEEK_API_KEY', apiKey);
  res.json({ ok: true, message: 'DeepSeek connected successfully. Key is stored only on this computer.' });
});
app.delete('/api/connections/deepseek', (_req, res) => {
  clearLocalSecret('DEEPSEEK_API_KEY');
  res.json({ ok: true, message: 'DeepSeek disconnected from Orbit. Key was removed from this machine.' });
});
app.put('/api/connections/cloud/:provider/key', async (req, res) => {
  const provider = req.params.provider;
  const config = cloudPlanConfig(provider);
  if (!config) return res.status(404).json({ error: 'Unknown cloud provider.' });
  const apiKey = String(req.body.apiKey || '').trim();
  const model = String(req.body.model || config.model).trim();
  if (apiKey.length < 10 || /\s/.test(apiKey)) return res.status(400).json({ error: 'API key appears invalid. Paste the full key without spaces.' });
  if (!/^[a-zA-Z0-9._:/-]{2,120}$/.test(model)) return res.status(400).json({ error: 'Model name contains unsupported characters.' });
  try {
    const response = await fetch(`${config.baseUrl}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) return res.status(422).json({ error: `${config.label} could not verify this API key.` });
    setLocalSecret(config.envKey, apiKey);
    const settings = readProviderSettings(); settings[config.settingKey] = model;
    writeFileSync(PROVIDER_SETTINGS_FILE, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 }); chmodSync(PROVIDER_SETTINGS_FILE, 0o600);
    res.json({ ok: true, message: `${config.label} connected in safe planning mode.`, provider, model });
  } catch { res.status(422).json({ error: `${config.label} could not verify this API key. Check your connection and try again.` }); }
});
app.delete('/api/connections/cloud/:provider', (req, res) => {
  const config = cloudPlanConfig(req.params.provider);
  if (!config) return res.status(404).json({ error: 'Unknown cloud provider.' });
  clearLocalSecret(config.envKey);
  res.json({ ok: true, message: `${config.label} was disconnected and its local API key was removed.` });
});
let ollamaPullState = { pulling: false, model: null, progress: 0, status: '', error: null };
async function triggerOllamaPull(model) {
  if (ollamaPullState.pulling) return false;
  ollamaPullState = { pulling: true, model, progress: 0, status: `Iniciando descarga de ${model}…`, error: null };
  try {
    const response = await fetch('http://127.0.0.1:11434/api/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: model, stream: true })
    });
    if (!response.ok) throw new Error(`Ollama devolvió código ${response.statusText}`);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const item = JSON.parse(line);
          let progress = ollamaPullState.progress;
          if (item.total && item.completed) {
            progress = Math.round((item.completed / item.total) * 100);
          }
          ollamaPullState = {
            pulling: true,
            model,
            progress,
            status: item.status || 'Descargando capas…',
            error: null
          };
        } catch {}
      }
    }
    ollamaPullState = { pulling: false, model, progress: 100, status: `✓ ${model} instalado exitosamente.`, error: null };
    return true;
  } catch (err) {
    ollamaPullState = { pulling: false, model, progress: 0, status: '', error: err.message };
    return false;
  }
}
app.get('/api/ollama/status', (_req, res) => {
  const installed = commandExists('ollama') || existsSync('/Applications/Ollama.app') || existsSync('/usr/local/bin/ollama');
  const models = localModels();
  const running = models.length > 0 || (spawnSync('curl', ['-fsS', '--max-time', '1', 'http://127.0.0.1:11434/api/tags'], { encoding: 'utf8' }).status === 0);
  res.json({
    installed,
    running,
    models,
    activeModel: resolveLocalModel(),
    pullState: ollamaPullState
  });
});
app.post('/api/ollama/start', (_req, res) => {
  try {
    if (process.platform === 'darwin' && existsSync('/Applications/Ollama.app')) {
      spawn('open', ['-a', 'Ollama']);
      return res.json({ ok: true, message: 'Ollama is starting on this Mac.' });
    }
    const proc = spawn('ollama', ['serve'], { detached: true, stdio: 'ignore' });
    proc.unref();
    res.json({ ok: true, message: 'Ollama is starting on this computer.' });
  } catch (err) {
    res.status(500).json({ error: `No se pudo iniciar Ollama: ${err.message}` });
  }
});
app.post('/api/ollama/install', (_req, res) => {
  try {
    const url = process.platform === 'win32'
      ? 'https://ollama.com/download/OllamaSetup.exe'
      : process.platform === 'darwin'
        ? 'https://ollama.com/download/Ollama-darwin.zip'
        : 'https://ollama.com/download';
    const plan = pageOpenPlan(process.platform, url);
    if (!plan) return res.status(422).json({ error: 'Open https://ollama.com/download in your browser.' });
    const child = spawn(plan.command, plan.args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    res.json({ ok: true, message: 'Se abrió la página oficial de descarga de Ollama.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.get('/api/ollama/pull-status', (_req, res) => {
  res.json(ollamaPullState);
});
app.post('/api/ollama/pull', async (req, res) => {
  const model = safeOpenModelName(req.body.model);
  if (!model) return res.status(400).json({ error: 'Especifica el modelo a descargar.' });
  if (ollamaPullState.pulling) return res.status(409).json({ error: `Ya hay una descarga activa (${ollamaPullState.model}).` });

  res.status(202).json({ ok: true, message: `Descargando ${model}…` });
  triggerOllamaPull(model);
});
// System specs & Onboarding Bootstrap endpoints
app.get('/api/system/specs', (_req, res) => {
  const ramGb = Math.round(os.totalmem() / (1024 ** 3));
  const freeGb = Math.round(os.freemem() / (1024 ** 3));
  const cpus = os.cpus().length;
  const platform = process.platform;
  const arch = process.arch;

  const installedLocalModels = localModels();
  const ollamaInstalled = commandExists('ollama') || existsSync('/Applications/Ollama.app') || existsSync('/usr/local/bin/ollama');
  const ollamaRunning = installedLocalModels.length > 0 || (spawnSync('curl', ['-fsS', '--max-time', '1', 'http://127.0.0.1:11434/api/tags'], { encoding: 'utf8' }).status === 0);

  const picked = pickOpenModel(ramGb);
  const recommendedModel = picked.id;
  const recommendedModelLabel = `${picked.name} · ${picked.ram}`;

  res.json({
    platform,
    arch,
    ramGb,
    freeGb,
    cpus,
    recommendedModel,
    recommendedModelLabel,
    ollama: {
      installed: ollamaInstalled,
      running: ollamaRunning,
      models: installedLocalModels,
      activeModel: resolveLocalModel(),
      pullState: ollamaPullState,
      shelf: OPEN_MODELS
    },
    providers: providers(),
    needsOnboarding: !providers().some(p => p.ready && p.id !== 'local') && installedLocalModels.length === 0
  });
});
app.post('/api/onboarding/bootstrap-ollama', async (req, res) => {
  const platform = process.platform;
  const installed = commandExists('ollama') || existsSync('/Applications/Ollama.app') || existsSync('/usr/local/bin/ollama');
  const models = localModels();
  const running = models.length > 0 || (spawnSync('curl', ['-fsS', '--max-time', '1', 'http://127.0.0.1:11434/api/tags'], { encoding: 'utf8' }).status === 0);

  if (!installed) {
    const plan = pageOpenPlan(platform, platform === 'win32' ? 'https://ollama.com/download/OllamaSetup.exe' : platform === 'darwin' ? 'https://ollama.com/download/Ollama-darwin.zip' : 'https://ollama.com/download');
    if (plan) {
      const child = spawn(plan.command, plan.args, { detached: true, stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
    }
    return res.json({ ok: true, status: 'installer_opened', message: 'Descarga de Ollama iniciada en tu navegador.' });
  }

  if (!running) {
    if (platform === 'darwin' && existsSync('/Applications/Ollama.app')) {
      spawn('open', ['-a', 'Ollama']);
    } else {
      const proc = spawn('ollama', ['serve'], { detached: true, stdio: 'ignore' });
      proc.unref();
    }
  }

  const ramGb = Math.round(os.totalmem() / (1024 ** 3));
  const requested = safeOpenModelName(req.body.model);
  const modelToPull = requested || pickOpenModel(ramGb).id;

  if (!models.includes(modelToPull)) {
    triggerOllamaPull(modelToPull);
    return res.json({ ok: true, status: 'pulling', model: modelToPull, message: `Descargando modelo starter: ${modelToPull}` });
  }

  res.json({ ok: true, status: 'ready', model: modelToPull, message: `Ollama y ${modelToPull} listos.` });
});
app.post('/api/onboarding/chat', async (req, res) => {
  let userMessages = req.body.messages || [];
  if (!userMessages.length && req.body.message) {
    userMessages = [{ role: 'user', content: req.body.message }];
  }
  const lang = req.body.lang || req.body.language || 'es';
  const isEn = lang === 'en';
  const localModel = resolveLocalModel();

  const systemPrompt = isEn
    ? `You are the "Orbit Setup & Onboarding Concierge Agent".
You are running 100% locally and privately on the user's computer via Ollama.
CRITICAL: The user has selected English. You MUST reply EXCLUSIVELY in English.
Your mission is to guide the user warmly, clearly, and concisely to configure their AI models:

1. Codex (OpenAI): Requires ChatGPT Plus ($20/mo) or Team. Connects via 1-click terminal CLI.
2. Claude Code: Requires Claude Pro ($20/mo) or Anthropic Console credits. Connects via terminal CLI.
3. DeepSeek (Cloud): No fixed monthly subscription; ultra-cheap pay-as-you-go (<$0.002 per task) with free welcome credits at platform.deepseek.com.
4. Gemini Pro: Google AI Studio offers a generous OFFICIAL FREE TIER at aistudio.google.com/app/apikey.
5. Local Models (Ollama): 100% free and offline by downloading models like DeepSeek-R1 or Qwen 2.5 Coder directly on their Mac/PC.

Always respond in English. Be clear, concise, and motivating.`
    : `Eres el "Agente Concierge de Instalación y Bienvenida de Orbit".
Estás ejecutándote 100% de manera local y privada en la computadora del usuario usando Ollama.
CRÍTICO: El usuario ha seleccionado Español. Debes responder EXCLUSIVAMENTE en español.
Tu misión es guiar al usuario de forma amigable, cálida y clara para que configure las IAs que desee:

1. Codex (OpenAI): Explica que requiere suscripción a ChatGPT Plus ($20/mes) o Team. Se vincula con un clic mediante terminal oficial.
2. Claude Code: Explica que requiere suscripción a Claude Pro ($20/mes) o créditos en Anthropic Console. Se vincula mediante terminal oficial.
3. DeepSeek (Nube): Explica que NO tiene suscripción mensual fija, es por consumo ultra barato (menos de $0.002 por tarea) y dan créditos gratis al registrarse en platform.deepseek.com.
4. Gemini Pro: Explica que Google AI Studio ofrece un TIER GRATUITO sin costo mensual en aistudio.google.com/app/apikey.
5. Modelos Locales (Ollama): Explica que pueden trabajar 100% gratis y offline descargando modelos como DeepSeek-R1 o Qwen 2.5 Coder directamente en su Mac/PC.

Siempre responde en español. Sé claro, conciso y motivador.`;

  try {
    const response = await fetch(`${LOCAL_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: localModel,
        messages: [
          { role: 'system', content: systemPrompt },
          ...userMessages
        ],
        max_tokens: 1200
      })
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'Error en modelo local');
    let content = data.choices?.[0]?.message?.content || '';
    content = content.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').trim();
    if (!content) {
      content = generateFallbackConciergeReply(userMessages, lang);
    }

    res.json({ role: 'assistant', content });
  } catch (err) {
    const fallbackAnswer = generateFallbackConciergeReply(userMessages, lang);
    res.json({ role: 'assistant', content: fallbackAnswer });
  }
});
app.get('/api/connections/whatsapp', (_req, res) => res.json(whatsappConfig()));
app.put('/api/connections/whatsapp', (req, res) => {
  const authorizedPhone = String(req.body.authorizedPhone || '').replace(/\D/g, '');
  const publicUrl = String(req.body.publicUrl || '').trim().replace(/\/$/, '');
  const authToken = String(req.body.authToken || '').trim();
  if (authorizedPhone.length < 8 || authorizedPhone.length > 15) return res.status(400).json({ error: 'Use your full authorized phone number including country code.' });
  if (!/^https:\/\//i.test(publicUrl)) return res.status(400).json({ error: 'Public URL must start with https://.' });
  if (authToken.length < 16 || /\s/.test(authToken)) return res.status(400).json({ error: 'Twilio Auth Token appears invalid.' });
  setLocalSecret('ORBIT_AUTHORIZED_PHONE', `+${authorizedPhone}`);
  setLocalSecret('ORBIT_PUBLIC_URL', publicUrl);
  setLocalSecret('TWILIO_AUTH_TOKEN', authToken);
  if (req.body.accountSid) setLocalSecret('TWILIO_ACCOUNT_SID', String(req.body.accountSid).trim());
  if (typeof req.body.enabled === 'boolean') setProviderEnabled('whatsappEnabled', req.body.enabled);
  res.json({ ok: true, message: 'WhatsApp ready. Copy the webhook URL into your Twilio console.', webhookUrl: `${publicUrl}/api/webhooks/whatsapp`, ...whatsappConfig() });
});
app.put('/api/connections/twilio', (req, res) => {
  const body = { ...req.body, authorizedPhone: req.body.phone || req.body.authorizedPhone };
  req.body = body;
  const authorizedPhone = String(body.authorizedPhone || '').replace(/\D/g, '');
  const publicUrl = String(body.publicUrl || process.env.ORBIT_PUBLIC_URL || '').trim().replace(/\/$/, '');
  const authToken = String(body.authToken || '').trim();
  if (authorizedPhone.length < 8 || authorizedPhone.length > 15) return res.status(400).json({ error: 'Use your full authorized phone number including country code.' });
  if (!/^https:\/\//i.test(publicUrl)) return res.status(400).json({ error: 'Add a public HTTPS URL (e.g. your tunnel) to validate Twilio signatures.' });
  if (authToken.length < 16 || /\s/.test(authToken)) return res.status(400).json({ error: 'Twilio Auth Token appears invalid.' });
  setLocalSecret('ORBIT_AUTHORIZED_PHONE', `+${authorizedPhone}`); setLocalSecret('ORBIT_PUBLIC_URL', publicUrl); setLocalSecret('TWILIO_AUTH_TOKEN', authToken);
  if (body.accountSid) setLocalSecret('TWILIO_ACCOUNT_SID', String(body.accountSid).trim());
  if (typeof body.enabled === 'boolean') setProviderEnabled('whatsappEnabled', body.enabled);
  res.json({ ok: true, message: 'Twilio WhatsApp configuration saved on this computer.', webhookUrl: `${publicUrl}/api/webhooks/twilio-whatsapp`, ...whatsappConfig() });
});
app.delete('/api/connections/whatsapp', (_req, res) => {
  clearLocalSecret('ORBIT_AUTHORIZED_PHONE'); clearLocalSecret('ORBIT_PUBLIC_URL'); clearLocalSecret('TWILIO_AUTH_TOKEN'); clearLocalSecret('TWILIO_ACCOUNT_SID');
  res.json({ ok: true, message: 'WhatsApp was disconnected from Orbit and local credentials were removed.' });
});
app.get('/api/connections/telegram', (_req, res) => res.json(telegramConfig()));
app.get('/api/capabilities/media', (_req, res) => res.json({ ok: true, ...mediaModesConfig(), installing: { ...mediaInstallation } }));
app.put('/api/capabilities/media', (req, res) => {
  const capabilities = mediaModesConfig();
  if (typeof req.body.voiceEnabled === 'boolean') {
    if (req.body.voiceEnabled && !capabilities.voice.ready) return res.status(422).json({ error: 'Install local voice transcription before enabling it.' });
    setProviderEnabled('telegramVoiceEnabled', req.body.voiceEnabled);
  }
  if (typeof req.body.visionEnabled === 'boolean') {
    if (req.body.visionEnabled && !capabilities.vision.ready) return res.status(422).json({ error: 'Install the local vision model before enabling it.' });
    setProviderEnabled('telegramVisionEnabled', req.body.visionEnabled);
  }
  res.json({ ok: true, ...mediaModesConfig(), installing: { ...mediaInstallation } });
});
app.post('/api/capabilities/voice/install', async (_req, res) => {
  if (process.arch !== 'arm64') return res.status(422).json({ error: 'Private MLX Whisper installation is currently available on Apple Silicon Macs only.' });
  if (mediaInstallation.voice) return res.status(409).json({ error: 'Voice installation is already running.' });
  mediaInstallation.voice = true;
  try {
    await runLocalCommand('uv', ['venv', '--python', '3.12', VOICE_PYTHON.replace(/\/bin\/python$/, '')], { timeout: 120000 });
    await runLocalCommand('uv', ['pip', 'install', '--python', VOICE_PYTHON, 'mlx-whisper'], { timeout: 300000 });
    res.json({ ok: true, message: 'Private local voice transcription is installed. Enable it when you are ready.', ...mediaModesConfig(), installing: { ...mediaInstallation } });
  } catch (error) { res.status(500).json({ error: `Could not install local voice transcription: ${error.message}` }); }
  finally { mediaInstallation.voice = false; }
});
app.post('/api/capabilities/vision/install', async (_req, res) => {
  if (mediaInstallation.vision) return res.status(409).json({ error: 'Vision model download is already running.' });
  mediaInstallation.vision = true;
  try {
    await runLocalCommand('ollama', ['pull', VISION_MODEL], { timeout: 30 * 60 * 1000 });
    res.json({ ok: true, message: 'Private local image analysis is installed. Enable it when you are ready.', ...mediaModesConfig(), installing: { ...mediaInstallation } });
  } catch (error) { res.status(500).json({ error: `Could not download the local vision model: ${error.message}` }); }
  finally { mediaInstallation.vision = false; }
});
app.post('/api/connections/telegram/detect-user', async (req, res) => {
  const botToken = String(req.body.botToken || '').trim();
  if (botToken.length < 20 || /\s/.test(botToken)) return res.status(400).json({ error: 'Paste a valid bot token first.' });
  try {
    await verifyTelegramBotToken(botToken);
    const updates = await telegramRequestWithToken(botToken, 'getUpdates', { limit: 20, allowed_updates: ['message'] }, AbortSignal.timeout(10000));
    const message = [...updates].reverse().map(update => update.message).find(item => item?.chat?.type === 'private' && item?.from?.id && !item.from.is_bot);
    if (!message) return res.status(404).json({ error: 'No private message found yet. Open your new bot in Telegram, send /start, then try again.' });
    res.json({ ok: true, authorizedUserId: String(message.from.id), displayName: [message.from.first_name, message.from.last_name].filter(Boolean).join(' ') || 'Telegram user' });
  } catch (error) { res.status(422).json({ error: error.message }); }
});
app.put('/api/connections/telegram', async (req, res) => {
  const botToken = String(req.body.botToken || '').trim();
  const authorizedUserId = String(req.body.authorizedUserId || '').trim();
  if (botToken.length < 20 || /\s/.test(botToken)) return res.status(400).json({ error: 'Telegram bot token appears invalid.' });
  if (!/^\d{5,20}$/.test(authorizedUserId)) return res.status(400).json({ error: 'Telegram user ID must contain only digits.' });
  try {
    const bot = await verifyTelegramBotToken(botToken);
    setLocalSecret('TELEGRAM_BOT_TOKEN', botToken);
    setLocalSecret('ORBIT_TELEGRAM_USER_ID', authorizedUserId);
    if (typeof req.body.enabled === 'boolean') setProviderEnabled('telegramEnabled', req.body.enabled);
    setTelegramBotUsername(bot.username || bot.first_name || null);
    startTelegramPolling();
    res.json({ ok: true, message: 'Telegram is connected and listening privately on this computer.', ...telegramConfig() });
  } catch (error) { res.status(422).json({ error: error.message }); }
});
app.delete('/api/connections/telegram', (_req, res) => {
  stopTelegramPolling();
  clearLocalSecret('TELEGRAM_BOT_TOKEN'); clearLocalSecret('ORBIT_TELEGRAM_USER_ID');
  setTelegramBotUsername(null);
  if (existsSync(TELEGRAM_STATE_FILE)) unlinkSync(TELEGRAM_STATE_FILE);
  res.json({ ok: true, message: 'Telegram was disconnected and local credentials were removed.' });
});
app.put('/api/connections/:provider/enabled', (req, res) => {
  const provider = req.params.provider;
  if (!['codex', 'claude', 'local', 'gemini', 'deepseek'].includes(provider)) return res.status(404).json({ error: 'Unrecognized provider.' });
  if (typeof req.body.enabled !== 'boolean') return res.status(400).json({ error: 'Specify whether to enable or disable the provider.' });
  setProviderEnabled(provider, req.body.enabled);
  res.json({ ok: true, message: req.body.enabled ? `${provider} is enabled in Orbit.` : `${provider} is disabled in Orbit. Your external session was not modified.` });
});
const whatsappWebhook = (req, res) => {
  const config = whatsappConfig();
  if (!config.enabled) return res.status(503).type('text/xml').send('<Response><Message>Orbit WhatsApp is not configured.</Message></Response>');
  if (!validTwilioSignature(req)) return res.status(403).type('text/xml').send('<Response><Message>Unauthorized request.</Message></Response>');
  const fromNumber = String(req.body.From || req.body.from || '').replace(/^whatsapp:/i, '').replace(/\D/g, '');
  const authorizedPhone = String(process.env.ORBIT_AUTHORIZED_PHONE || '').replace(/\D/g, '');
  if (!fromNumber || fromNumber !== authorizedPhone) return res.status(403).type('text/xml').send('<Response><Message>Unauthorized phone number.</Message></Response>');
  const messageBody = String(req.body.Body || req.body.text || '').trim();
  if (!messageBody) return res.status(400).type('text/xml').send('<Response><Message>Type an instruction for Orbit.</Message></Response>');
  const projects = readProjects();
  if (!projects.length) return res.status(422).type('text/xml').send('<Response><Message>No projects configured in Orbit.</Message></Response>');
  let project = projects[0]; let prompt = messageBody;
  const separator = messageBody.indexOf(':');
  if (separator > 0) {
    const candidate = messageBody.slice(0, separator).trim().toLowerCase();
    const matched = projects.find(item => item.id.toLowerCase() === candidate || item.name.toLowerCase() === candidate);
    if (matched) { project = matched; prompt = messageBody.slice(separator + 1).trim(); }
  }
  if (!prompt) return res.status(400).type('text/xml').send('<Response><Message>Type an instruction after the project name.</Message></Response>');
  const route = chooseProvider(prompt, 'auto');
  if (!providers().find(item => item.id === route.provider)?.available) return res.status(422).type('text/xml').send(`<Response><Message>${escapeTwiml(`${route.provider} is not available in Orbit.`)}</Message></Response>`);
  if (!['gemini', 'deepseek', 'local'].includes(route.provider) && !isGitRepo(project.repoPath)) return res.status(422).type('text/xml').send('<Response><Message>That project requires a connected local Git repository.</Message></Response>');
  const localMode = route.provider === 'local' && isSimpleLocalTask(prompt) ? 'write' : 'plan';
  const run = { id: randomUUID(), projectId: project.id, projectName: project.name, provider: route.provider, routeReason: 'Started via authorized WhatsApp.', model: providerRunModel(route.provider), localMode, prompt, status: 'queued', createdAt: new Date().toISOString(), source: 'whatsapp' };
  addTriggerCard(run, { source: 'WhatsApp' });
  saveRun(run);
  launchProviderRun(run, project);
  res.type('text/xml').send(`<Response><Message>${escapeTwiml(`🚀 Orbit started ${project.name} with ${route.provider}. Check Orbit to view progress and approve changes.`)}</Message></Response>`);
};

return { whatsappWebhook };
}
