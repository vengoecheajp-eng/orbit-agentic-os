// Extracted from server.mjs. Shared server state is passed in explicitly.
import os from 'node:os';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export function createTextGeneration({ CLAUDE, CLAUDE_MAX_BUDGET, CLAUDE_MODEL, CODEX, CODEX_MODEL, DEEPSEEK_BASE_URL, DEEPSEEK_MODEL, LOCAL_BASE_URL, cloudPlanConfig, isCloudPlanProvider, providerCliExecutionEnv, providers, resolveLocalModel, runCommand }) {
// ---------------------------------------------------------------------------
// Text generation with whichever model the user connected. Used by features
// that need an answer rather than a code change (the Idea Foundry).
// ---------------------------------------------------------------------------
const TEXT_PROVIDER_ORDER = ['gemini', 'claude', 'deepseek', 'mistral', 'xai', 'nvidia', 'groq', 'local', 'codex'];
function textProviders() {
  const available = new Map(providers().filter(item => item.available).map(item => [item.id, item]));
  return TEXT_PROVIDER_ORDER.filter(id => available.has(id)).map(id => ({ id, label: available.get(id).label, local: id === 'local' }));
}
async function openAiCompatibleText({ baseUrl, apiKey, model, system, prompt, json, timeoutMs }) {
  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ model, temperature: 0.4, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], ...(json ? { response_format: { type: 'json_object' } } : {}) })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error?.message || body.error || `The model answered ${response.status}.`);
  return String(body.choices?.[0]?.message?.content || '');
}
async function cliText(command, args, { timeoutMs, outputFile, env }) {
  const directory = mkdtempSync(join(os.tmpdir(), 'orbit-text-'));
  try {
    const result = await runCommand(command, args(directory), { cwd: directory, timeout: timeoutMs, env });
    if (result.status !== 0) throw new Error((result.stderr || result.stdout || `${command} failed.`).trim().slice(-400));
    return outputFile ? readFileSync(join(directory, outputFile), 'utf8') : result.stdout;
  } finally { rmSync(directory, { recursive: true, force: true }); }
}
async function generateText({ provider, system, prompt, json = false, timeoutMs = 120000 }) {
  if (provider === 'gemini') {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY || '' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ parts: [{ text: prompt }] }], generationConfig: json ? { responseMimeType: 'application/json' } : {} })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error?.message || `Gemini answered ${response.status}.`);
    return { text: String(body.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('') || ''), model: 'gemini-2.5-flash' };
  }
  if (provider === 'deepseek') return { text: await openAiCompatibleText({ baseUrl: DEEPSEEK_BASE_URL, apiKey: process.env.DEEPSEEK_API_KEY, model: DEEPSEEK_MODEL, system, prompt, json, timeoutMs }), model: DEEPSEEK_MODEL };
  if (isCloudPlanProvider(provider)) {
    const config = cloudPlanConfig(provider);
    return { text: await openAiCompatibleText({ baseUrl: config.baseUrl, apiKey: process.env[config.envKey], model: config.model, system, prompt, json, timeoutMs }), model: config.model };
  }
  if (provider === 'local') {
    const model = resolveLocalModel();
    return { text: await openAiCompatibleText({ baseUrl: LOCAL_BASE_URL, model, system, prompt, json, timeoutMs: Math.max(timeoutMs, 240000) }), model };
  }
  if (provider === 'claude') {
    // Runs in an empty temporary folder; in print mode tool use is not granted.
    const output = await cliText(CLAUDE, () => ['-p', `${system}\n\n${prompt}`, '--output-format', 'json', '--model', CLAUDE_MODEL, '--max-budget-usd', CLAUDE_MAX_BUDGET], { timeoutMs: Math.max(timeoutMs, 240000), env: providerCliExecutionEnv('claude') });
    return { text: String(JSON.parse(output).result || ''), model: `claude ${CLAUDE_MODEL}` };
  }
  if (provider === 'codex') {
    const output = await cliText(CODEX, directory => ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', ...(CODEX_MODEL ? ['--model', CODEX_MODEL] : []), '--cd', directory, '--output-last-message', 'answer.txt', `${system}\n\n${prompt}`], { timeoutMs: Math.max(timeoutMs, 240000), outputFile: 'answer.txt', env: providerCliExecutionEnv('codex') });
    return { text: output, model: CODEX_MODEL || 'codex' };
  }
  throw new Error(`${provider} cannot be used for this.`);
}

return { textProviders, generateText };
}
