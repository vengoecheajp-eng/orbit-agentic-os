import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

export function createTelegramBook({ stateFile, conversationsFile, readProviderSettings, polling }) {
  const TELEGRAM_STATE_FILE = stateFile;
  const TELEGRAM_CONVERSATIONS_FILE = conversationsFile;
  const telegramPolling = polling;
  function telegramConfig() {
    const settings = readProviderSettings();
    const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '');
    const authorizedUserId = String(process.env.ORBIT_TELEGRAM_USER_ID || '');
    const channelEnabled = settings.telegramEnabled !== false;
    return {
      enabled: Boolean(channelEnabled && botToken && /^\d{5,20}$/.test(authorizedUserId)),
      channelEnabled,
      polling: telegramPolling.active,
      botTokenConfigured: Boolean(botToken),
      authorizedUserConfigured: /^\d{5,20}$/.test(authorizedUserId),
      botUsername: settings.telegramBotUsername || null
    };
  }
  function readTelegramState() {
    try { return existsSync(TELEGRAM_STATE_FILE) ? JSON.parse(readFileSync(TELEGRAM_STATE_FILE, 'utf8')) : { offset: 0 }; }
    catch { return { offset: 0 }; }
  }
  function writeTelegramState(state) {
    writeFileSync(TELEGRAM_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
    chmodSync(TELEGRAM_STATE_FILE, 0o600);
  }
  function readTelegramConversations() {
    try { return existsSync(TELEGRAM_CONVERSATIONS_FILE) ? JSON.parse(readFileSync(TELEGRAM_CONVERSATIONS_FILE, 'utf8')) : {}; }
    catch { return {}; }
  }
  function writeTelegramConversations(conversations) {
    writeFileSync(TELEGRAM_CONVERSATIONS_FILE, `${JSON.stringify(conversations, null, 2)}\n`, { mode: 0o600 });
    chmodSync(TELEGRAM_CONVERSATIONS_FILE, 0o600);
  }
  return { readTelegramConversations, readTelegramState, telegramConfig, writeTelegramConversations, writeTelegramState };
}
