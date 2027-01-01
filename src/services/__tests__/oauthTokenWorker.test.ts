import { describe, it, expect, afterEach, vi } from 'vitest';
import { Env, onRequest } from '../../../functions/api/oauth-token';

describe('Cloudflare Pages Function /api/oauth-token', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  const makeEnv = (overrides?: Partial<Env>): Env => ({
    GOOGLE_OAUTH_CLIENT_SECRET: 'super-secret-value',
    VITE_GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
    ...overrides
  });

  it('responde OPTIONS com headers CORS apenas para origens permitidas', async () => {
    const allowedRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'OPTIONS',
        headers: { Origin: 'https://pesae.apenasgabs.dev' }
      }),
      env: makeEnv()
    });
    expect(allowedRes.status).toBe(204);
    expect(allowedRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://pesae.apenasgabs.dev'
    );

    const scaleRes = await onRequest({
      request: new Request('https://scale.apenasgabs.dev/api/oauth-token', {
        method: 'OPTIONS',
        headers: { Origin: 'https://scale.apenasgabs.dev' }
      }),
      env: makeEnv()
    });
    expect(scaleRes.status).toBe(204);
    expect(scaleRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://scale.apenasgabs.dev'
    );

    const deniedRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example.com' }
      }),
      env: makeEnv()
    });
    expect(deniedRes.status).toBe(204);
    expect(deniedRes.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('GET /api/oauth-token informa configured conforme GOOGLE_OAUTH_CLIENT_SECRET sem vazar segredos', async () => {
    const configuredRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'GET',
        headers: { Origin: 'https://pesae.apenasgabs.dev' }
      }),
      env: makeEnv()
    });
    expect(configuredRes.status).toBe(200);
    const configuredBody = (await configuredRes.json()) as Record<string, unknown>;
    expect(configuredBody).toEqual({ ok: true, configured: true });
    expect(JSON.stringify(configuredBody)).not.toContain('super-secret-value');

    const unconfiguredRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'GET'
      }),
      env: makeEnv({ GOOGLE_OAUTH_CLIENT_SECRET: '' })
    });
    expect(unconfiguredRes.status).toBe(200);
    expect(await unconfiguredRes.json()).toEqual({ ok: true, configured: false });
  });

  it('POST retorna 503 quando GOOGLE_OAUTH_CLIENT_SECRET não está configurado', async () => {
    const res = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'exchange', code: 'abc' })
      }),
      env: makeEnv({ GOOGLE_OAUTH_CLIENT_SECRET: undefined })
    });
    expect(res.status).toBe(503);
    const body = (await res.json()) as { ok: boolean; error: string };
    expect(body.ok).toBe(false);
  });

  it('POST action=exchange troca authorization code por access_token e refresh_token com redirect_uri=postmessage', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://oauth2.googleapis.com/token');
      expect(init?.method).toBe('POST');
      const params = new URLSearchParams(String(init?.body));
      expect(params.get('client_id')).toBe('test-client-id.apps.googleusercontent.com');
      expect(params.get('client_secret')).toBe('super-secret-value');
      expect(params.get('code')).toBe('auth-code-xyz');
      expect(params.get('grant_type')).toBe('authorization_code');
      expect(params.get('redirect_uri')).toBe('postmessage');

      return new Response(
        JSON.stringify({
          access_token: 'ya29.access-123',
          expires_in: 3599,
          refresh_token: '1//refresh-token-abc',
          scope: 'https://www.googleapis.com/auth/drive.file',
          token_type: 'Bearer'
        }),
        { status: 200 }
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'exchange',
          code: 'auth-code-xyz',
          redirectUri: 'postmessage'
        })
      }),
      env: makeEnv()
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({
      ok: true,
      access_token: 'ya29.access-123',
      expires_in: 3599,
      refresh_token: '1//refresh-token-abc',
      scope: 'https://www.googleapis.com/auth/drive.file',
      token_type: 'Bearer'
    });
    expect(JSON.stringify(body)).not.toContain('super-secret-value');
  });

  it('POST action=refresh renova access_token e mapeia invalid_grant para 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'ya29.refreshed-999',
            expires_in: 3600,
            scope: 'https://www.googleapis.com/auth/drive.file'
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Token has been expired or revoked.'
          }),
          { status: 400 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const okRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'refresh',
          refreshToken: '1//refresh-token-abc'
        })
      }),
      env: makeEnv()
    });
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      ok: true,
      access_token: 'ya29.refreshed-999',
      expires_in: 3600,
      scope: 'https://www.googleapis.com/auth/drive.file'
    });

    const revokedRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'refresh',
          refreshToken: '1//revoked-token'
        })
      }),
      env: makeEnv()
    });
    expect(revokedRes.status).toBe(401);
    const revokedBody = (await revokedRes.json()) as {
      ok: boolean;
      googleError?: string;
      error: string;
    };
    expect(revokedBody.ok).toBe(false);
    expect(revokedBody.googleError).toBe('invalid_grant');
    expect(revokedBody.error).toContain('Reconecte');
  });

  it('valida método, JSON e parâmetros obrigatórios', async () => {
    const putRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'PUT'
      }),
      env: makeEnv()
    });
    expect(putRes.status).toBe(405);

    const badJsonRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'POST',
        body: '{bad-json'
      }),
      env: makeEnv()
    });
    expect(badJsonRes.status).toBe(400);

    const missingCodeRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'exchange', code: '' })
      }),
      env: makeEnv()
    });
    expect(missingCodeRes.status).toBe(400);

    const unknownActionRes = await onRequest({
      request: new Request('https://pesae.apenasgabs.dev/api/oauth-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unknown' })
      }),
      env: makeEnv()
    });
    expect(unknownActionRes.status).toBe(400);
  });
});
