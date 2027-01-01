export const WHATSAPP_WEBHOOK_PATHS = ['/api/webhooks/whatsapp', '/api/webhooks/twilio-whatsapp'];

export function localPorts(primaryPort, devPort = 5173) {
  return new Set([primaryPort, Number(devPort)]);
}

export function allowedOrigins(ports) {
  return new Set([...ports].flatMap(port => ['localhost', '127.0.0.1', '[::1]'].map(host => new URL(`http://${host}:${port}`).origin)));
}

export function localAuthority(host, ports) {
  const matched = typeof host === 'string' && host.toLowerCase().match(/^(?:localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$/);
  return Boolean(matched && ports.has(Number(matched[1] || 80)));
}

export function configuredPublicOrigin(value = process.env.ORBIT_PUBLIC_URL || '') {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch { return null; }
}

export function publicRequestKind(req, webhookPaths = WHATSAPP_WEBHOOK_PATHS) {
  const read = req.method === 'GET' || req.method === 'HEAD';
  if (req.method === 'POST' && webhookPaths.includes(req.path)) return { type: 'webhook' };
  const api = req.path.match(/^\/api\/share\/([^/]+)(\/infra)?\/?$/);
  const page = read && req.path.match(/^\/share\/([^/]+)\/?$/);
  if ((api && ((!api[2] && read) || (api[2] && req.method === 'POST'))) || page) {
    try { return { type: 'portal', projectId: decodeURIComponent((api || page)[1]) }; }
    catch { return null; }
  }
  if (read && /^\/assets\/[a-zA-Z0-9_.-]+\.(?:js|css|svg|png|jpe?g|webp|woff2?)$/.test(req.path)) return { type: 'asset' };
  return null;
}
