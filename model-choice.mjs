import { validModelId } from './model-policy.mjs';

export function createModelChoice(tools) {
  const {
    CLAUDE_MODEL,
    CLOUD_PLAN_PROVIDERS,
    DEFAULT_CODEX_MODEL,
    catalogDefault,
    cloudPlanConfig,
    readProviderSettings,
    resolveLocalModel
  } = tools;
  function providerRunModel(provider) {
    const settings = readProviderSettings();
    if (CLOUD_PLAN_PROVIDERS[provider]) return cloudPlanConfig(provider).model;
    if (provider === 'claude') return settings.claudeModel || process.env.ORBIT_CLAUDE_MODEL || CLAUDE_MODEL;
    if (provider === 'codex') return settings.codexModel || process.env.ORBIT_CODEX_MODEL || DEFAULT_CODEX_MODEL;
    if (provider === 'deepseek') return settings.deepseekModel || process.env.ORBIT_DEEPSEEK_MODEL || catalogDefault(provider, 'deepseek-chat');
    if (provider === 'local') return settings.localModel || resolveLocalModel();
    if (provider === 'gemini') return settings.geminiModel || process.env.ORBIT_GEMINI_MODEL || catalogDefault(provider, 'gemini-2.5-flash');
    return 'Automatic';
  }

  // A run can choose a model without changing the user's saved provider default.
  // Accept new model IDs without requiring an Orbit release. IDs are passed as
  // individual arguments, never commands; provider entitlement is checked upstream.
  function requestedRunModel(provider, requestedModel) {
    const requested = String(requestedModel || '').trim();
    if (!requested || requested === 'auto') return providerRunModel(provider);
    if (!validModelId(requested)) throw new Error('Enter a valid model ID, without spaces or command options.');
    return requested;
  }
  function isCloudPlanProvider(provider) { return Boolean(CLOUD_PLAN_PROVIDERS[provider]); }
  return { isCloudPlanProvider, providerRunModel, requestedRunModel };
}
