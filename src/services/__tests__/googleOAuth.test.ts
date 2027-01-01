import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const {
  isNativePlatformMock,
  browserOpenMock,
  browserCloseMock,
  browserAddListenerMock,
  triggerBrowserFinished,
  resetBrowserListeners
} = vi.hoisted(() => {
  const listeners = new Map<string, Array<() => void>>();
  return {
    isNativePlatformMock: vi.fn(() => false),
    browserOpenMock: vi.fn(async () => undefined),
    browserCloseMock: vi.fn(async () => undefined),
    browserAddListenerMock: vi.fn(async (eventName: string, cb: () => void) => {
      const list = listeners.get(eventName) ?? [];
      list.push(cb);
      listeners.set(eventName, list);
      return {
        remove: async () => {
          const current = listeners.get(eventName) ?? [];
          listeners.set(
            eventName,
            current.filter((item) => item !== cb)
          );
        }
      };
    }),
    triggerBrowserFinished: () => {
      for (const cb of listeners.get('browserFinished') ?? []) {
        cb();
      }
    },
    resetBrowserListeners: () => {
      listeners.clear();
    }
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: isNativePlatformMock
  }
}));

vi.mock('@capacitor/browser', () => ({
  Browser: {
    open: browserOpenMock,
    close: browserCloseMock,
    addListener: browserAddListenerMock
  }
}));

import {
  GOOGLE_DRIVE_FILE_SCOPE,
  GOOGLE_OAUTH_STORAGE_KEYS,
  NATIVE_OAUTH_CALLBACK_URL,
  buildNativeOAuthBridgeUrl,
  buildNativeOAuthCallbackUrl,
  clearOAuthToken,
  computePkceChallenge,
  connectGoogleOAuth,
  createNativeOAuthBridgeSession,
  createPkceSession,
  disconnectGoogleOAuth,
  exchangePkceCode,
  getGoogleOAuthRedirectUri,
  getNativeOAuthBridgeRequestParams,
  getStoredOAuthToken,
  getValidOAuthAccessToken,
  handleOAuthCallbackUrl,
  hasUsableOAuthSession,
  isNativeOAuthBridgeRequest,
  isNativeOAuthCallbackUrl,
  isOAuthSessionExpiredError,
  isOAuthTokenValid,
  resetOAuthBackendCacheForTests,
  resolveNativeOAuthAppUrl,
  saveOAuthToken,
  shouldUseNativeWebOAuthBridge,
  validateGrantedScope
} from '../googleOAuth';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

describe('googleOAuth', () => {
  let storage: MemoryStorage;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true
    });
    originalFetch = globalThis.fetch;
    isNativePlatformMock.mockReturnValue(false);
    browserOpenMock.mockClear();
    browserCloseMock.mockClear();
    browserAddListenerMock.mockClear();
    resetBrowserListeners();
    resetOAuthBackendCacheForTests();
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
    vi.stubEnv('VITE_GOOGLE_ANDROID_CLIENT_ID', '');
    vi.stubEnv('VITE_NATIVE_OAUTH_BRIDGE_ORIGIN', '');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete (globalThis as { window?: unknown }).window;
    resetOAuthBackendCacheForTests();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('valida exclusivamente o escopo drive.file', () => {
    expect(GOOGLE_DRIVE_FILE_SCOPE).toBe('https://www.googleapis.com/auth/drive.file');
    expect(validateGrantedScope('https://www.googleapis.com/auth/drive.file')).toBe(true);
    expect(validateGrantedScope('https://www.googleapis.com/auth/drive')).toBe(false);
    expect(validateGrantedScope('https://www.googleapis.com/auth/spreadsheets')).toBe(false);
  });

  it('gera PKCE code_challenge S256 determinístico e cria sessão com escopo drive.file', async () => {
    const challenge = await computePkceChallenge('verifier-exemplo-123');
    expect(challenge).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(challenge.length).toBeGreaterThan(20);

    const { authUrl, state } = await createPkceSession('https://pesae.apenasgabs.dev/');
    const url = new URL(authUrl);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('scope')).toBe(GOOGLE_DRIVE_FILE_SCOPE);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe(state);
    expect(storage.getItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE)).toBeTruthy();
  });

  it('troca authorization code via PKCE validando state (CSRF) e salva token', async () => {
    const { state } = await createPkceSession('https://pesae.apenasgabs.dev/');

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: 'oauth-access-123',
          expires_in: 3600,
          refresh_token: 'oauth-refresh-456',
          scope: GOOGLE_DRIVE_FILE_SCOPE
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await expect(exchangePkceCode('auth-code', 'state-invalido')).rejects.toThrow(
      /Não foi possível validar o login com o Google/
    );

    await createPkceSession('https://pesae.apenasgabs.dev/');
    const session = JSON.parse(storage.getItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE) || '{}') as {
      state: string;
    };

    const token = await exchangePkceCode('auth-code-ok', session.state, 1_000_000);
    expect(token.accessToken).toBe('oauth-access-123');
    expect(token.refreshToken).toBe('oauth-refresh-456');
    expect(token.scope).toBe(GOOGLE_DRIVE_FILE_SCOPE);
    expect(getStoredOAuthToken()?.accessToken).toBe('oauth-access-123');
    expect(state).toBeTruthy();
  });

  it('processa callback URL OAuth e trata erro de consentimento', async () => {
    await expect(
      handleOAuthCallbackUrl('https://pesae.apenasgabs.dev/?error=access_denied')
    ).rejects.toThrow(/access_denied/);

    expect(await handleOAuthCallbackUrl('https://pesae.apenasgabs.dev/')).toBeNull();
  });

  it('renova access_token expirado automaticamente quando há refresh_token', async () => {
    saveOAuthToken({
      accessToken: 'expired-token',
      expiresAtMs: 1_000,
      refreshToken: 'refresh-xyz',
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });

    expect(isOAuthTokenValid(getStoredOAuthToken(), 10_000)).toBe(false);

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: 'fresh-token-999',
          expires_in: 3600,
          scope: GOOGLE_DRIVE_FILE_SCOPE
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const token = await getValidOAuthAccessToken(10_000);
    expect(token).toBe('fresh-token-999');
    expect(getStoredOAuthToken()?.accessToken).toBe('fresh-token-999');
  });

  it('revoga token e limpa armazenamento local ao desconectar', async () => {
    saveOAuthToken({
      accessToken: 'token-to-revoke',
      expiresAtMs: Date.now() + 3600_000,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });

    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    globalThis.fetch = fetchMock;

    await disconnectGoogleOAuth();
    expect(getStoredOAuthToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('https://oauth2.googleapis.com/revoke?token=token-to-revoke'),
      { method: 'POST' }
    );

    clearOAuthToken();
    expect(getStoredOAuthToken()).toBeNull();
  });

  it('padroniza appId e gera URL da ponte web nativa com state salvo localmente', () => {
    isNativePlatformMock.mockReturnValue(true);
    expect(shouldUseNativeWebOAuthBridge()).toBe(true);
    expect(getGoogleOAuthRedirectUri()).toBe('dev.apenasgabs.pesae:/oauth2redirect');

    const { state, bridgeUrl } = createNativeOAuthBridgeSession(123_456);
    const parsed = new URL(bridgeUrl);
    expect(parsed.origin).toBe('https://pesae.apenasgabs.dev');
    expect(parsed.searchParams.get('native_oauth')).toBe('1');
    expect(parsed.searchParams.get('state')).toBe(state);
    expect(buildNativeOAuthBridgeUrl(state)).toBe(bridgeUrl);

    expect(isNativeOAuthBridgeRequest(parsed.search)).toBe(true);
    expect(getNativeOAuthBridgeRequestParams(parsed.search)).toEqual({
      isBridge: true,
      state
    });

    const saved = JSON.parse(
      storage.getItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE) || '{}'
    ) as { state: string; createdAtMs: number };
    expect(saved.state).toBe(state);
    expect(saved.createdAtMs).toBe(123_456);
  });

  it('gera e faz parsing do fragmento dev.apenasgabs.pesae://oauth-callback#... validando state', async () => {
    const { state } = createNativeOAuthBridgeSession(1_000_000);
    const callbackUrl = buildNativeOAuthCallbackUrl({
      state,
      accessToken: 'native-access-token-xyz',
      expiresIn: 3599,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });

    expect(callbackUrl.startsWith(`${NATIVE_OAUTH_CALLBACK_URL}#`)).toBe(true);
    expect(isNativeOAuthCallbackUrl(callbackUrl)).toBe(true);
    const parsed = new URL(callbackUrl);
    expect(parsed.search).toBe('');
    const hashParams = new URLSearchParams(parsed.hash.slice(1));
    expect(hashParams.get('access_token')).toBe('native-access-token-xyz');
    expect(hashParams.get('expires_in')).toBe('3599');
    expect(hashParams.get('state')).toBe(state);

    const tokenState = await handleOAuthCallbackUrl(callbackUrl, 1_005_000);
    expect(tokenState).not.toBeNull();
    expect(tokenState?.accessToken).toBe('native-access-token-xyz');
    expect(tokenState?.expiresAtMs).toBe(1_005_000 + 3599 * 1000);
    expect(tokenState?.scope).toBe(GOOGLE_DRIVE_FILE_SCOPE);
    expect(getStoredOAuthToken()?.accessToken).toBe('native-access-token-xyz');
    expect(storage.getItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE)).toBeNull();
  });

  it('rejeita callback nativo com state inválido, sessão expirada ou erro/cancelamento', async () => {
    createNativeOAuthBridgeSession(1_000_000);
    const wrongStateUrl = buildNativeOAuthCallbackUrl({
      state: 'wrong-state',
      accessToken: 'token-123',
      expiresIn: 3600
    });
    await expect(handleOAuthCallbackUrl(wrongStateUrl, 1_001_000)).rejects.toThrow(
      /Não foi possível validar o login com o Google/
    );
    expect(getStoredOAuthToken()).toBeNull();

    const { state: expiredState } = createNativeOAuthBridgeSession(1_000);
    const expiredCallback = buildNativeOAuthCallbackUrl({
      state: expiredState,
      accessToken: 'token-expired',
      expiresIn: 3600
    });
    await expect(handleOAuthCallbackUrl(expiredCallback, 1_000 + 20 * 60_000)).rejects.toThrow(
      /Sessão de login expirada/
    );

    const { state: cancelledState } = createNativeOAuthBridgeSession(2_000_000);
    const cancelUrl = buildNativeOAuthCallbackUrl({
      state: cancelledState,
      error: 'access_denied'
    });
    await expect(handleOAuthCallbackUrl(cancelUrl, 2_001_000)).rejects.toThrow(
      /Conexão com o Google cancelada/
    );
    expect(storage.getItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE)).toBeNull();
  });

  it('abre Chrome Custom Tab no APK e resolve ao receber appUrlOpen com dev.apenasgabs.pesae://oauth-callback#...', async () => {
    isNativePlatformMock.mockReturnValue(true);

    const connectPromise = connectGoogleOAuth();

    await vi.waitFor(() => {
      expect(browserOpenMock).toHaveBeenCalledTimes(1);
    });

    const openedArg = (browserOpenMock.mock.calls[0] as unknown as [{ url: string }])[0];
    const openedUrl = new URL(openedArg.url);
    expect(openedUrl.origin).toBe('https://pesae.apenasgabs.dev');
    expect(openedUrl.searchParams.get('native_oauth')).toBe('1');
    const state = openedUrl.searchParams.get('state') || '';
    expect(state.length).toBeGreaterThan(10);

    const callbackUrl = buildNativeOAuthCallbackUrl({
      state,
      accessToken: 'bridge-token-ok',
      expiresIn: 3600
    });

    const resolution = await resolveNativeOAuthAppUrl(callbackUrl);
    expect(resolution.handled).toBe(true);
    expect(resolution.delegatedToPendingConnect).toBe(true);
    expect(browserCloseMock).toHaveBeenCalledTimes(1);

    const tokenState = await connectPromise;
    expect(tokenState.accessToken).toBe('bridge-token-ok');
    expect(getStoredOAuthToken()?.accessToken).toBe('bridge-token-ok');
  });

  it('rejeita conexão nativa de forma limpa quando o usuário fecha o Custom Tab sem concluir', async () => {
    vi.useFakeTimers();
    isNativePlatformMock.mockReturnValue(true);

    const connectPromise = connectGoogleOAuth();
    const caughtPromise = connectPromise.catch((err: unknown) => err);

    await vi.waitFor(() => {
      expect(browserOpenMock).toHaveBeenCalledTimes(1);
    });

    triggerBrowserFinished();
    await vi.advanceTimersByTimeAsync(700);

    const error = await caughtPromise;
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Conexão com o Google cancelada.');
    expect(storage.getItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE)).toBeNull();
  });

  it('usa GIS Code Client + /api/oauth-token quando backend está configurado, persistindo refreshToken e omitindo prompt=consent se já houver refreshToken', async () => {
    const codeClientConfigs: Array<Record<string, unknown>> = [];
    const initCodeClientMock = vi.fn((config: Record<string, unknown>) => {
      codeClientConfigs.push(config);
      return {
        requestCode: () => {
          const cb = config.callback as (res: { code: string; scope: string }) => void;
          cb({ code: 'gis-code-123', scope: GOOGLE_DRIVE_FILE_SCOPE });
        }
      };
    });

    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { origin: 'https://pesae.apenasgabs.dev', pathname: '/' },
        google: {
          accounts: {
            oauth2: {
              initCodeClient: initCodeClientMock,
              initTokenClient: vi.fn()
            }
          }
        }
      },
      configurable: true
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/oauth-token' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ ok: true, configured: true }), { status: 200 });
      }
      if (url === '/api/oauth-token' && init?.method === 'POST') {
        const payload = JSON.parse(String(init.body)) as { action: string; code?: string };
        if (payload.action === 'exchange') {
          return new Response(
            JSON.stringify({
              ok: true,
              access_token: 'code-flow-access-1',
              expires_in: 3600,
              refresh_token: '1//durable-refresh-1',
              scope: GOOGLE_DRIVE_FILE_SCOPE
            }),
            { status: 200 }
          );
        }
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const firstToken = await connectGoogleOAuth();
    expect(firstToken.accessToken).toBe('code-flow-access-1');
    expect(firstToken.refreshToken).toBe('1//durable-refresh-1');
    expect(firstToken.refreshViaBackend).toBe(true);
    expect(codeClientConfigs[0].ux_mode).toBe('popup');
    expect(codeClientConfigs[0].redirect_uri).toBe('postmessage');
    expect(codeClientConfigs[0].access_type).toBe('offline');
    expect(codeClientConfigs[0].prompt).toBe('consent');

    // Segunda conexão quando já existe refreshToken não força prompt=consent e preserva refreshToken
    fetchMock.mockImplementationOnce(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/oauth-token' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            ok: true,
            access_token: 'code-flow-access-2',
            expires_in: 3600,
            scope: GOOGLE_DRIVE_FILE_SCOPE
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const secondToken = await connectGoogleOAuth();
    expect(secondToken.accessToken).toBe('code-flow-access-2');
    expect(secondToken.refreshToken).toBe('1//durable-refresh-1');
    expect(codeClientConfigs[1].prompt).toBeUndefined();
  });

  it('faz fallback transparente para GIS Token Model quando /api/oauth-token não está configurado', async () => {
    const requestedPrompts: Array<string | undefined> = [];
    const initTokenClientMock = vi.fn((config: Record<string, unknown>) => ({
      requestAccessToken: (override?: { prompt?: string }) => {
        requestedPrompts.push(override?.prompt);
        const cb = config.callback as (res: {
          access_token: string;
          expires_in: number;
          scope: string;
        }) => void;
        cb({
          access_token: 'gis-fallback-token',
          expires_in: 3600,
          scope: GOOGLE_DRIVE_FILE_SCOPE
        });
      }
    }));

    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { origin: 'https://pesae.apenasgabs.dev', pathname: '/' },
        google: {
          accounts: {
            oauth2: {
              initTokenClient: initTokenClientMock
            }
          }
        }
      },
      configurable: true
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, configured: false }), { status: 200 })
    ) as unknown as typeof fetch;

    const token = await connectGoogleOAuth({ preferSilent: true });
    expect(token.accessToken).toBe('gis-fallback-token');
    expect(token.refreshToken).toBeUndefined();
    expect(requestedPrompts).toEqual(['']);
  });

  it('renova access_token via /api/oauth-token quando refreshViaBackend=true, deduplica chamadas e trata invalid_grant', async () => {
    saveOAuthToken({
      accessToken: 'expired-web-token',
      expiresAtMs: 1_000,
      refreshToken: '1//web-refresh-token',
      refreshViaBackend: true,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });

    expect(hasUsableOAuthSession(getStoredOAuthToken(), 10_000)).toBe(true);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('/api/oauth-token');
      const body = JSON.parse(String(init?.body)) as { action: string; refreshToken: string };
      expect(body.action).toBe('refresh');
      expect(body.refreshToken).toBe('1//web-refresh-token');
      return new Response(
        JSON.stringify({
          ok: true,
          access_token: 'fresh-backend-token',
          expires_in: 3600,
          scope: GOOGLE_DRIVE_FILE_SCOPE
        }),
        { status: 200 }
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // Chamadas concorrentes devem disparar apenas 1 requisição de refresh
    const [t1, t2] = await Promise.all([
      getValidOAuthAccessToken(10_000),
      getValidOAuthAccessToken(10_000)
    ]);
    expect(t1).toBe('fresh-backend-token');
    expect(t2).toBe('fresh-backend-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getStoredOAuthToken()?.refreshToken).toBe('1//web-refresh-token');
    expect(getStoredOAuthToken()?.refreshViaBackend).toBe(true);

    // Erro transiente (503) NÃO apaga refreshToken local
    saveOAuthToken({
      accessToken: 'expired-web-token-2',
      expiresAtMs: 1_000,
      refreshToken: '1//web-refresh-token',
      refreshViaBackend: true,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, error: 'Temporariamente indisponível' }), {
        status: 503
      })
    );
    await expect(getValidOAuthAccessToken(10_000)).rejects.toThrow(/indisponível/);
    expect(getStoredOAuthToken()?.refreshToken).toBe('1//web-refresh-token');

    // invalid_grant (401) limpa token local
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: false,
          error: 'Sessão Google revogada ou expirada. Reconecte sua conta Google.',
          googleError: 'invalid_grant'
        }),
        { status: 401 }
      )
    );
    await expect(getValidOAuthAccessToken(10_000)).rejects.toThrow(/Sessão Google expirada/);
    expect(getStoredOAuthToken()).toBeNull();
  });

  it('hasUsableOAuthSession e isOAuthSessionExpiredError classificam sessão corretamente', () => {
    expect(hasUsableOAuthSession(null)).toBe(false);
    expect(
      hasUsableOAuthSession(
        {
          accessToken: 'expired',
          expiresAtMs: 1_000,
          scope: GOOGLE_DRIVE_FILE_SCOPE
        },
        10_000
      )
    ).toBe(false);
    expect(
      hasUsableOAuthSession(
        {
          accessToken: 'expired',
          expiresAtMs: 1_000,
          refreshToken: '1//refresh',
          scope: GOOGLE_DRIVE_FILE_SCOPE
        },
        10_000
      )
    ).toBe(true);

    expect(isOAuthSessionExpiredError(new Error('Sua conexão com o Google expirou.'))).toBe(true);
    expect(isOAuthSessionExpiredError(Object.assign(new Error('Unauthorized'), { status: 401 }))).toBe(
      true
    );
    expect(isOAuthSessionExpiredError(new Error('Network down'))).toBe(false);
  });

  it('preserva refresh_token e refresh_via_backend no fragmento da ponte nativa quando presentes', async () => {
    const { state } = createNativeOAuthBridgeSession(1_000_000);
    const callbackUrl = buildNativeOAuthCallbackUrl({
      state,
      accessToken: 'native-access-with-refresh',
      expiresIn: 3600,
      refreshToken: '1//native-bridge-refresh',
      refreshViaBackend: true,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });

    const token = await handleOAuthCallbackUrl(callbackUrl, 1_001_000);
    expect(token?.refreshToken).toBe('1//native-bridge-refresh');
    expect(token?.refreshViaBackend).toBe(true);
    expect(getStoredOAuthToken()?.refreshToken).toBe('1//native-bridge-refresh');
  });
});
