export function createHelperPick(tools) {
  const { claudeSession, codexSession, localModels, readProviderSettings } = tools;
  function chooseCoderProvider() {
    const codexReady = codexSession();
    const claudeReady = claudeSession();
    const settings = readProviderSettings();
    if (codexReady && settings.codex !== false) return 'codex';
    if (claudeReady && settings.claude !== false) return 'claude';
    if (localModels().length > 0 && settings.local !== false) return 'local';
    if (process.env.XAI_API_KEY && settings.xai !== false) return 'xai';
    return 'codex';
  }

  function choosePlannerProvider() {
    const settings = readProviderSettings();
    if (process.env.GEMINI_API_KEY && settings.gemini !== false) return 'gemini';
    if (process.env.XAI_API_KEY && settings.xai !== false) return 'xai';
    if (process.env.DEEPSEEK_API_KEY && settings.deepseek !== false) return 'deepseek';
    const claudeReady = claudeSession();
    if (claudeReady && settings.claude !== false) return 'claude';
    if (localModels().length > 0 && settings.local !== false) return 'local';
    return 'gemini';
  }

  return { chooseCoderProvider, choosePlannerProvider };
}
