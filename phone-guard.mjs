import { createHmac, timingSafeEqual } from 'node:crypto';

export function escapeTwiml(value) {
  return String(value || '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
}

export function validTwilioSignature(request) {
  const signature = String(request.get('x-twilio-signature') || '');
  const publicUrl = String(process.env.ORBIT_PUBLIC_URL || '').replace(/\/$/, '');
  const url = `${publicUrl}${request.originalUrl}`;
  const payload = Object.keys(request.body || {}).sort().reduce((value, key) => `${value}${key}${request.body[key]}`, url);
  const expected = createHmac('sha1', process.env.TWILIO_AUTH_TOKEN || '').update(payload).digest('base64');
  const received = Buffer.from(signature); const calculated = Buffer.from(expected);
  return received.length === calculated.length && timingSafeEqual(received, calculated);
}
