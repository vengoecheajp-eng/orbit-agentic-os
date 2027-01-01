export function calculateRealProgress(project, runs = []) {
  const tasks = project.tasks || [];
  if (!tasks.length) return project.mode === 'connected' ? 25 : 0;

  const completedTasks = tasks.filter(t => t[2]).length;
  const taskProgress = Math.round((completedTasks / tasks.length) * 100);
  return taskProgress;
}

export function createHomeCards({ readProviderSettings }) {
  function whatsappConfig() {
    const authorizedPhone = String(process.env.ORBIT_AUTHORIZED_PHONE || '').replace(/\D/g, '');
    const publicUrl = String(process.env.ORBIT_PUBLIC_URL || '').replace(/\/$/, '');
    const authToken = String(process.env.TWILIO_AUTH_TOKEN || '');
    const channelEnabled = readProviderSettings().whatsappEnabled !== false;
    return {
      enabled: Boolean(channelEnabled && authorizedPhone && authToken && /^https:\/\//i.test(publicUrl)),
      channelEnabled,
      webhookUrl: /^https:\/\//i.test(publicUrl) ? `${publicUrl}/api/webhooks/twilio-whatsapp` : null,
      authorizedPhoneConfigured: Boolean(authorizedPhone),
      publicUrlConfigured: Boolean(publicUrl),
      authTokenConfigured: Boolean(authToken)
    };
  }
  return { whatsappConfig };
}
