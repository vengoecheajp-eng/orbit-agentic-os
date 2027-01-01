import { describe, expect, it } from 'vitest';
import { allowedOrigins, configuredPublicOrigin, localAuthority, localPorts, publicRequestKind } from '../front-door.mjs';

const ports = localPorts(4173, 5173);

describe('front door', () => {
  it('only treats this computer as home', () => {
    expect(localAuthority('localhost:4173', ports)).toBe(true);
    expect(localAuthority('127.0.0.1:5173', ports)).toBe(true);
    expect(localAuthority('[::1]', new Set([80]))).toBe(true);
    expect(localAuthority('localhost:9999', ports)).toBe(false);
    expect(localAuthority('example.com', ports)).toBe(false);
    expect(allowedOrigins(new Set([5173]))).toContain('http://127.0.0.1:5173');
  });

  it('only accepts a public https address without a hidden password', () => {
    expect(configuredPublicOrigin('https://orbit.example/app')?.origin).toBe('https://orbit.example');
    expect(configuredPublicOrigin('http://orbit.example')).toBeNull();
    expect(configuredPublicOrigin('https://user:secret@orbit.example')).toBeNull();
    expect(configuredPublicOrigin('not a url')).toBeNull();
  });

  it('knows a phone hook, a shared page, a picture, and a private door', () => {
    expect(publicRequestKind({ method: 'POST', path: '/api/webhooks/twilio-whatsapp' })).toEqual({ type: 'webhook' });
    expect(publicRequestKind({ method: 'GET', path: '/share/my%20project' })).toEqual({ type: 'portal', projectId: 'my project' });
    expect(publicRequestKind({ method: 'POST', path: '/api/share/demo/infra' })).toEqual({ type: 'portal', projectId: 'demo' });
    expect(publicRequestKind({ method: 'GET', path: '/api/share/demo/infra' })).toBeNull();
    expect(publicRequestKind({ method: 'GET', path: '/assets/app.js' })).toEqual({ type: 'asset' });
    expect(publicRequestKind({ method: 'GET', path: '/' })).toBeNull();
  });
});
