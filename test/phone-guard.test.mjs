import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { escapeTwiml, validTwilioSignature } from '../phone-guard.mjs';

const request = signature => ({
  get: () => signature,
  originalUrl: '/api/webhooks/twilio-whatsapp',
  body: { Body: 'hola', From: 'whatsapp:+15550001111' }
});

describe('phone guard', () => {
  afterEach(() => {
    delete process.env.ORBIT_PUBLIC_URL;
    delete process.env.TWILIO_AUTH_TOKEN;
  });

  it('cleans a reply so a message cannot break the answer', () => {
    expect(escapeTwiml('Tom & Jerry <say> "hi"')).toBe('Tom &amp; Jerry &lt;say&gt; &quot;hi&quot;');
  });

  it('accepts the real stamp and rejects a fake one', () => {
    process.env.ORBIT_PUBLIC_URL = 'https://orbit.example/';
    process.env.TWILIO_AUTH_TOKEN = 'test-token';
    const sample = request('');
    const payload = `https://orbit.example${sample.originalUrl}Body${sample.body.Body}From${sample.body.From}`;
    const stamp = createHmac('sha1', 'test-token').update(payload).digest('base64');
    expect(validTwilioSignature(request(stamp))).toBe(true);
    expect(validTwilioSignature(request('not-the-stamp'))).toBe(false);
  });
});
