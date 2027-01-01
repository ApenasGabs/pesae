import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GOOGLE_GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const GOOGLE_OAUTH_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_OAUTH_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

export const NATIVE_APP_ID = 'dev.apenasgabs.pesae';
export const NATIVE_OAUTH_CALLBACK_URL = `${NATIVE_APP_ID}://oauth-callback`;
export const DEFAULT_NATIVE_OAUTH_BRIDGE_ORIGIN = 'https://pesae.apenasgabs.dev';
export const NATIVE_OAUTH_QUERY_PARAM = 'native_oauth';
const NATIVE_OAUTH_BRIDGE_TTL_MS = 15 * 60_000;
const NATIVE_BROWSER_CLOSE_GRACE_MS = 600;

export const GOOGLE_OAUTH_STORAGE_KEYS = {
  TOKEN: 'smart_scale_google_oauth_token',
  PKCE: 'smart_scale_google_oauth_pkce',
  NATIVE_BRIDGE_STATE: 'smart_scale_google_oauth_native_state'
} as const;

export interface GoogleOAuthTokenState {
  accessToken: string;
  expiresAtMs: number;
  refreshToken?: string;
  refreshViaBackend?: boolean;
  scope: string;
  email?: string;
}

interface PkcePendingSession {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  createdAtMs: number;
}

interface NativeBridgePendingSession {
  state: string;
  createdAtMs: number;
}

interface PendingNativeOAuthWaiter {
  resolve: (token: GoogleOAuthTokenState) => void;
  reject: (error: Error) => void;
  cleanup: () => void;
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GisCodeResponse {
  code?: string;
  scope?: string;
  state?: string;
  error?: string;
  error_description?: string;
}

interface GisCodeClient {
  requestCode: () => void;
}

interface GoogleAccountsWindow extends Window {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          callback: (response: GisTokenResponse) => void;
          error_callback?: (error: { type?: string; message?: string }) => void;
        }) => GisTokenClient;
        initCodeClient?: (config: {
          client_id: string;
          scope: string;
          ux_mode?: 'popup' | 'redirect';
          redirect_uri?: string;
          access_type?: 'offline' | 'online';
          prompt?: string;
          callback: (response: GisCodeResponse) => void;
          error_callback?: (error: { type?: string; message?: string }) => void;
        }) => GisCodeClient;
      };
    };
  };
}

let gisScriptLoadPromise: Promise<void> | null = null;
let pendingNativeOAuthWaiter: PendingNativeOAuthWaiter | null = null;
let oauthBackendConfiguredCache: boolean | null = null;
let inFlightRefreshPromise: Promise<GoogleOAuthTokenState> | null = null;

const normalizeEnvValue = (val: unknown): string =>
  typeof val === 'string' ? val.trim() : '';

export const hasDedicatedAndroidClientId = (): boolean =>
  Boolean(normalizeEnvValue(import.meta.env.VITE_GOOGLE_ANDROID_CLIENT_ID));

export const getGoogleClientId = (): string => {
  if (isNativeCapacitor()) {
    // Exact static access is required so Vite injects VITE_* at build time
    const androidId = normalizeEnvValue(import.meta.env.VITE_GOOGLE_ANDROID_CLIENT_ID);
    if (androidId) return androidId;
  }
  return normalizeEnvValue(import.meta.env.VITE_GOOGLE_CLIENT_ID);
};

export const isGoogleOAuthConfigured = (): boolean => Boolean(getGoogleClientId());

export const isNativeCapacitor = (): boolean => {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

export const shouldUseNativeWebOAuthBridge = (): boolean =>
  isNativeCapacitor() && !hasDedicatedAndroidClientId();

export const getNativeOAuthBridgeOrigin = (): string => {
  const envOrigin = normalizeEnvValue(import.meta.env.VITE_NATIVE_OAUTH_BRIDGE_ORIGIN);
  if (envOrigin) {
    try {
      const parsed = new URL(envOrigin);
      if (parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fallback para o domínio oficial de produção
    }
  }
  return DEFAULT_NATIVE_OAUTH_BRIDGE_ORIGIN;
};

export const buildNativeOAuthBridgeUrl = (
  state: string,
  bridgeOrigin = getNativeOAuthBridgeOrigin()
): string => {
  const url = new URL(bridgeOrigin);
  url.pathname = '/';
  url.searchParams.set(NATIVE_OAUTH_QUERY_PARAM, '1');
  url.searchParams.set('state', state);
  return url.toString();
};

export const getNativeOAuthBridgeRequestParams = (
  search = typeof window !== 'undefined' ? window.location.search : ''
): { isBridge: boolean; state: string } => {
  if (!search) {
    return { isBridge: false, state: '' };
  }
  const params = new URLSearchParams(search);
  return {
    isBridge: params.get(NATIVE_OAUTH_QUERY_PARAM) === '1',
    state: (params.get('state') ?? '').trim()
  };
};

export const isNativeOAuthBridgeRequest = (
  search = typeof window !== 'undefined' ? window.location.search : ''
): boolean => getNativeOAuthBridgeRequestParams(search).isBridge;

export const buildNativeOAuthCallbackUrl = (options: {
  state: string;
  accessToken?: string;
  expiresIn?: number;
  refreshToken?: string;
  refreshViaBackend?: boolean;
  error?: string;
  scope?: string;
}): string => {
  const fragmentParams = new URLSearchParams();

  if (options.error) {
    fragmentParams.set('error', options.error);
    if (options.state.trim()) {
      fragmentParams.set('state', options.state.trim());
    }
    return `${NATIVE_OAUTH_CALLBACK_URL}#${fragmentParams.toString()}`;
  }

  const expiresInSec =
    typeof options.expiresIn === 'number' &&
    Number.isFinite(options.expiresIn) &&
    options.expiresIn > 0
      ? Math.floor(options.expiresIn)
      : 3600;

  fragmentParams.set('access_token', options.accessToken ?? '');
  fragmentParams.set('expires_in', String(expiresInSec));
  fragmentParams.set('state', options.state.trim());
  if (options.refreshToken?.trim()) {
    fragmentParams.set('refresh_token', options.refreshToken.trim());
    if (options.refreshViaBackend) {
      fragmentParams.set('refresh_via_backend', '1');
    }
  }
  if (options.scope?.trim()) {
    fragmentParams.set('scope', options.scope.trim());
  }

  return `${NATIVE_OAUTH_CALLBACK_URL}#${fragmentParams.toString()}`;
};

export const isNativeOAuthCallbackUrl = (callbackUrl: string): boolean => {
  try {
    const parsed = new URL(callbackUrl);
    return (
      parsed.protocol === `${NATIVE_APP_ID}:` &&
      (parsed.host === 'oauth-callback' || parsed.hostname === 'oauth-callback')
    );
  } catch {
    return false;
  }
};

export const getGoogleOAuthRedirectUri = (): string => {
  const envRedirect = normalizeEnvValue(import.meta.env.VITE_GOOGLE_OAUTH_REDIRECT_URI);
  if (envRedirect) return envRedirect;

  if (isNativeCapacitor()) {
    return `${NATIVE_APP_ID}:/oauth2redirect`;
  }

  if (typeof window !== 'undefined' && window.location) {
    return `${window.location.origin}${window.location.pathname}`;
  }

  return `${DEFAULT_NATIVE_OAUTH_BRIDGE_ORIGIN}/`;
};

export const validateGrantedScope = (grantedScope?: string): boolean => {
  if (!grantedScope || !grantedScope.trim()) {
    // Alguns fluxos não retornam `scope` explícito quando apenas o escopo solicitado foi aprovado.
    return true;
  }
  const scopes = grantedScope.trim().split(/\s+/);
  return scopes.includes(GOOGLE_DRIVE_FILE_SCOPE);
};

export const getStoredOAuthToken = (): GoogleOAuthTokenState | null => {
  try {
    const raw = localStorage.getItem(GOOGLE_OAUTH_STORAGE_KEYS.TOKEN);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GoogleOAuthTokenState>;
    if (
      typeof parsed.accessToken !== 'string' ||
      !parsed.accessToken.trim() ||
      typeof parsed.expiresAtMs !== 'number' ||
      !Number.isFinite(parsed.expiresAtMs)
    ) {
      return null;
    }

    return {
      accessToken: parsed.accessToken,
      expiresAtMs: parsed.expiresAtMs,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : undefined,
      ...(parsed.refreshViaBackend === true ? { refreshViaBackend: true } : {}),
      scope: typeof parsed.scope === 'string' ? parsed.scope : GOOGLE_DRIVE_FILE_SCOPE,
      email: typeof parsed.email === 'string' ? parsed.email : undefined
    };
  } catch {
    return null;
  }
};

export const saveOAuthToken = (token: GoogleOAuthTokenState): void => {
  localStorage.setItem(GOOGLE_OAUTH_STORAGE_KEYS.TOKEN, JSON.stringify(token));
};

export const clearOAuthToken = (): void => {
  localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.TOKEN);
};

export const isOAuthTokenValid = (
  token: GoogleOAuthTokenState | null,
  nowMs = Date.now()
): boolean => {
  if (!token || !token.accessToken) return false;
  return token.expiresAtMs - 60_000 > nowMs;
};

export const hasUsableOAuthSession = (
  token: GoogleOAuthTokenState | null = getStoredOAuthToken(),
  nowMs = Date.now()
): boolean => {
  if (!token || !token.accessToken) return false;
  return isOAuthTokenValid(token, nowMs) || Boolean(token.refreshToken?.trim());
};

export const isOAuthSessionExpiredError = (err: unknown): boolean => {
  if (!err) return false;
  const status = (err as { status?: unknown })?.status;
  if (status === 401) return true;
  const message = err instanceof Error ? err.message : String(err);
  return /sess[aã]o google expirada|conex[aã]o com o google expirou|invalid_grant|reconecte sua conta google|n[aã]o foi poss[ií]vel renovar a conex[aã]o|\b401\b/i.test(
    message
  );
};

const base64UrlEncode = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const generateRandomBase64Url = (byteLength = 32): string => {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
};

export const computePkceChallenge = async (codeVerifier: string): Promise<string> => {
  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return base64UrlEncode(new Uint8Array(digest));
};

export const createNativeOAuthBridgeSession = (
  nowMs = Date.now(),
  bridgeOrigin = getNativeOAuthBridgeOrigin()
): { state: string; bridgeUrl: string } => {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('A conexão com o Google não está disponível neste ambiente.');
  }

  const state = generateRandomBase64Url(24);
  const session: NativeBridgePendingSession = {
    state,
    createdAtMs: nowMs
  };
  localStorage.setItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE, JSON.stringify(session));

  return {
    state,
    bridgeUrl: buildNativeOAuthBridgeUrl(state, bridgeOrigin)
  };
};

export const createPkceSession = async (
  redirectUri = getGoogleOAuthRedirectUri(),
  nowMs = Date.now()
): Promise<{ authUrl: string; state: string }> => {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('A conexão com o Google não está disponível neste ambiente.');
  }

  const state = generateRandomBase64Url(24);
  const codeVerifier = generateRandomBase64Url(48);
  const codeChallenge = await computePkceChallenge(codeVerifier);

  const session: PkcePendingSession = {
    state,
    codeVerifier,
    redirectUri,
    createdAtMs: nowMs
  };
  localStorage.setItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE, JSON.stringify(session));

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_DRIVE_FILE_SCOPE,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent'
  });

  return {
    state,
    authUrl: `${GOOGLE_OAUTH_AUTH_URL}?${params.toString()}`
  };
};

export const exchangePkceCode = async (
  code: string,
  state: string,
  nowMs = Date.now()
): Promise<GoogleOAuthTokenState> => {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('A conexão com o Google não está disponível neste ambiente.');
  }

  const rawSession = localStorage.getItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE);
  if (!rawSession) {
    throw new Error('Sessão de login expirada. Tente conectar sua conta Google novamente.');
  }

  let session: PkcePendingSession;
  try {
    session = JSON.parse(rawSession) as PkcePendingSession;
  } catch {
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE);
    throw new Error('Sessão de login inválida. Tente conectar novamente.');
  }

  if (!session.state || session.state !== state) {
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE);
    throw new Error('Não foi possível validar o login com o Google. Tente conectar novamente.');
  }

  localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE);

  const response = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      client_id: clientId,
      code,
      code_verifier: session.codeVerifier,
      grant_type: 'authorization_code',
      redirect_uri: session.redirectUri
    }).toString()
  });

  if (!response.ok) {
    throw new Error(
      `Não foi possível concluir o login com o Google (${response.status}). Tente novamente.`
    );
  }

  const data = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    scope?: string;
  };

  if (!data.access_token) {
    throw new Error('Não foi possível concluir a autenticação com o Google.');
  }

  if (!validateGrantedScope(data.scope)) {
    throw new Error('A permissão para criar a planilha no Google Drive não foi concedida.');
  }

  const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
  const tokenState: GoogleOAuthTokenState = {
    accessToken: data.access_token,
    expiresAtMs: nowMs + expiresInSec * 1000,
    refreshToken: data.refresh_token,
    scope: GOOGLE_DRIVE_FILE_SCOPE
  };

  saveOAuthToken(tokenState);
  return tokenState;
};

export const resolveOAuthTokenEndpoint = (): string => {
  const envUrl = normalizeEnvValue(import.meta.env.VITE_OAUTH_TOKEN_URL);
  if (envUrl) return envUrl;

  if (typeof window !== 'undefined') {
    const origin = window.location?.origin ?? '';
    if (origin === 'https://localhost' || origin.startsWith('capacitor://')) {
      return `${getNativeOAuthBridgeOrigin()}/api/oauth-token`;
    }
  }

  return '/api/oauth-token';
};

export const resetOAuthBackendCacheForTests = (): void => {
  oauthBackendConfiguredCache = null;
  inFlightRefreshPromise = null;
};

export const isOAuthBackendConfigured = async (
  options: { forceRefresh?: boolean; timeoutMs?: number } = {}
): Promise<boolean> => {
  if (!options.forceRefresh && oauthBackendConfiguredCache !== null) {
    return oauthBackendConfiguredCache;
  }
  if (typeof fetch !== 'function') {
    return false;
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), options.timeoutMs ?? 5_000);
  try {
    const response = await fetch(resolveOAuthTokenEndpoint(), {
      method: 'GET',
      signal: controller.signal
    });
    if (!response.ok) {
      return false;
    }
    const data = (await response.json()) as { configured?: unknown };
    const configured = data.configured === true;
    oauthBackendConfiguredCache = configured;
    return configured;
  } catch {
    return false;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
};

export const exchangeCodeViaBackend = async (
  code: string,
  options?: { redirectUri?: string; persistToken?: boolean; nowMs?: number }
): Promise<GoogleOAuthTokenState> => {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('A conexão com o Google não está disponível neste ambiente.');
  }

  const response = await fetch(resolveOAuthTokenEndpoint(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8'
    },
    body: JSON.stringify({
      action: 'exchange',
      code,
      redirectUri: options?.redirectUri ?? 'postmessage',
      clientId
    })
  });

  let data: {
    ok?: boolean;
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    scope?: string;
    error?: string;
  } = {};
  try {
    data = (await response.json()) as typeof data;
  } catch {
    data = {};
  }

  if (!response.ok || data.ok === false) {
    throw new Error(
      data.error ||
        `Não foi possível concluir o login com o Google (${response.status}). Tente novamente.`
    );
  }

  if (!data.access_token) {
    throw new Error('Não foi possível concluir a autenticação com o Google.');
  }

  if (!validateGrantedScope(data.scope)) {
    throw new Error('A permissão para criar a planilha no Google Drive não foi concedida.');
  }

  const existing = getStoredOAuthToken();
  const nowMs = options?.nowMs ?? Date.now();
  const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
  const resolvedRefreshToken =
    typeof data.refresh_token === 'string' && data.refresh_token.trim()
      ? data.refresh_token.trim()
      : existing?.refreshToken;

  const tokenState: GoogleOAuthTokenState = {
    accessToken: data.access_token,
    expiresAtMs: nowMs + expiresInSec * 1000,
    ...(resolvedRefreshToken ? { refreshToken: resolvedRefreshToken } : {}),
    refreshViaBackend: true,
    scope: GOOGLE_DRIVE_FILE_SCOPE,
    ...(existing?.email ? { email: existing.email } : {})
  };

  if (options?.persistToken !== false) {
    saveOAuthToken(tokenState);
  }

  return tokenState;
};

export const refreshAccessToken = async (
  refreshToken: string,
  nowMs = Date.now()
): Promise<GoogleOAuthTokenState> => {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('A conexão com o Google não está disponível neste ambiente.');
  }

  const current = getStoredOAuthToken();
  if (current?.refreshViaBackend) {
    const response = await fetch(resolveOAuthTokenEndpoint(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify({
        action: 'refresh',
        refreshToken,
        clientId
      })
    });

    let data: {
      ok?: boolean;
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
      scope?: string;
      error?: string;
      googleError?: string;
    } = {};
    try {
      data = (await response.json()) as typeof data;
    } catch {
      data = {};
    }

    if (!response.ok || data.ok === false) {
      if (
        response.status === 400 ||
        response.status === 401 ||
        data.googleError === 'invalid_grant'
      ) {
        clearOAuthToken();
        throw new Error('Sessão Google expirada. Conecte sua conta Google novamente.');
      }
      throw new Error(
        data.error || 'Não foi possível renovar a conexão com sua conta Google.'
      );
    }

    if (!data.access_token) {
      throw new Error('Não foi possível renovar a conexão com sua conta Google.');
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
    const nextRefreshToken =
      typeof data.refresh_token === 'string' && data.refresh_token.trim()
        ? data.refresh_token.trim()
        : refreshToken;

    const updated: GoogleOAuthTokenState = {
      accessToken: data.access_token,
      expiresAtMs: nowMs + expiresInSec * 1000,
      refreshToken: nextRefreshToken,
      refreshViaBackend: true,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      ...(current?.email ? { email: current.email } : {})
    };

    saveOAuthToken(updated);
    return updated;
  }

  const response = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken
    }).toString()
  });

  if (!response.ok) {
    clearOAuthToken();
    throw new Error('Sessão Google expirada. Conecte sua conta Google novamente.');
  }

  const data = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
    scope?: string;
  };

  if (!data.access_token) {
    clearOAuthToken();
    throw new Error('Não foi possível renovar a conexão com sua conta Google.');
  }

  const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
  const nextRefreshToken =
    typeof data.refresh_token === 'string' && data.refresh_token.trim()
      ? data.refresh_token.trim()
      : refreshToken;
  const updated: GoogleOAuthTokenState = {
    accessToken: data.access_token,
    expiresAtMs: nowMs + expiresInSec * 1000,
    refreshToken: nextRefreshToken,
    scope: GOOGLE_DRIVE_FILE_SCOPE,
    email: current?.email
  };

  saveOAuthToken(updated);
  return updated;
};

export const loadGoogleIdentityScript = (timeoutMs = 10_000): Promise<void> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('O login com o Google requer um navegador compatível.'));
  }

  const win = window as GoogleAccountsWindow;
  if (win.google?.accounts?.oauth2?.initTokenClient || win.google?.accounts?.oauth2?.initCodeClient) {
    return Promise.resolve();
  }

  if (gisScriptLoadPromise) return gisScriptLoadPromise;

  gisScriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GOOGLE_GIS_SCRIPT_URL}"]`
    );
    if (existing) {
      if (win.google?.accounts?.oauth2?.initTokenClient || win.google?.accounts?.oauth2?.initCodeClient) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisScriptLoadPromise = null;
          reject(new Error('Não foi possível carregar o login do Google. Tente novamente.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GOOGLE_GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;

    const timer = window.setTimeout(() => {
      gisScriptLoadPromise = null;
      reject(new Error('Tempo limite ao carregar o login do Google. Verifique sua conexão.'));
    }, timeoutMs);

    script.onload = () => {
      window.clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      gisScriptLoadPromise = null;
      reject(new Error('Não foi possível carregar o login do Google. Verifique sua conexão.'));
    };

    document.head.appendChild(script);
  });

  return gisScriptLoadPromise;
};

export const requestAccessTokenViaGis = async (
  prompt: '' | 'consent' | 'select_account' = 'consent',
  options?: { persistToken?: boolean }
): Promise<GoogleOAuthTokenState> => {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('A conexão com o Google não está disponível neste ambiente.');
  }

  const win = (typeof window !== 'undefined' ? window : undefined) as
    | GoogleAccountsWindow
    | undefined;
  if (!win?.google?.accounts?.oauth2?.initTokenClient) {
    await loadGoogleIdentityScript();
  }

  const resolvedWin = window as GoogleAccountsWindow;
  const oauth2 = resolvedWin.google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error('O login com o Google não está disponível neste navegador.');
  }

  const shouldPersist = options?.persistToken !== false;

  return new Promise<GoogleOAuthTokenState>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      callback: (response: GisTokenResponse) => {
        if (response.error) {
          reject(
            new Error(
              response.error_description || `Autenticação Google cancelada (${response.error}).`
            )
          );
          return;
        }

        if (!response.access_token) {
          reject(new Error('Google não retornou token de acesso.'));
          return;
        }

        if (!validateGrantedScope(response.scope)) {
          reject(
            new Error(
              'A permissão para salvar a planilha no Google Drive é obrigatória para sincronizar.'
            )
          );
          return;
        }

        const expiresInSec = typeof response.expires_in === 'number' ? response.expires_in : 3600;
        const tokenState: GoogleOAuthTokenState = {
          accessToken: response.access_token,
          expiresAtMs: Date.now() + expiresInSec * 1000,
          scope: GOOGLE_DRIVE_FILE_SCOPE
        };
        if (shouldPersist) {
          saveOAuthToken(tokenState);
        }
        resolve(tokenState);
      },
      error_callback: (err) => {
        reject(new Error(err.message || 'Popup de login Google fechado ou bloqueado.'));
      }
    });

    client.requestAccessToken({ prompt });
  });
};

export const requestAccessTokenViaCodeClient = async (options?: {
  prompt?: '' | 'consent' | 'select_account';
  persistToken?: boolean;
}): Promise<GoogleOAuthTokenState> => {
  const clientId = getGoogleClientId();
  if (!clientId) {
    throw new Error('A conexão com o Google não está disponível neste ambiente.');
  }

  const win = (typeof window !== 'undefined' ? window : undefined) as
    | GoogleAccountsWindow
    | undefined;
  if (!win?.google?.accounts?.oauth2?.initCodeClient) {
    await loadGoogleIdentityScript();
  }

  const resolvedWin = window as GoogleAccountsWindow;
  const oauth2 = resolvedWin.google?.accounts?.oauth2;
  if (!oauth2?.initCodeClient) {
    throw new Error('O login com o Google não está disponível neste navegador.');
  }

  const existing = getStoredOAuthToken();
  const needsConsent = !existing?.refreshToken;
  const resolvedPrompt =
    options?.prompt !== undefined ? options.prompt : needsConsent ? 'consent' : undefined;

  return new Promise<GoogleOAuthTokenState>((resolve, reject) => {
    const client = oauth2.initCodeClient!({
      client_id: clientId,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      ux_mode: 'popup',
      redirect_uri: 'postmessage',
      access_type: 'offline',
      ...(resolvedPrompt ? { prompt: resolvedPrompt } : {}),
      callback: (response: GisCodeResponse) => {
        if (response.error) {
          reject(
            new Error(
              response.error_description || `Autenticação Google cancelada (${response.error}).`
            )
          );
          return;
        }

        if (!response.code) {
          reject(new Error('Google não retornou código de autorização.'));
          return;
        }

        if (!validateGrantedScope(response.scope)) {
          reject(
            new Error(
              'A permissão para salvar a planilha no Google Drive é obrigatória para sincronizar.'
            )
          );
          return;
        }

        void exchangeCodeViaBackend(response.code, {
          redirectUri: 'postmessage',
          persistToken: options?.persistToken
        })
          .then(resolve)
          .catch((err: unknown) => {
            reject(
              err instanceof Error
                ? err
                : new Error('Não foi possível concluir a autenticação com o Google.')
            );
          });
      },
      error_callback: (err) => {
        reject(new Error(err.message || 'Popup de login Google fechado ou bloqueado.'));
      }
    });

    client.requestCode();
  });
};

export const connectWebGoogleOAuth = async (options?: {
  persistToken?: boolean;
  preferSilent?: boolean;
}): Promise<GoogleOAuthTokenState> => {
  const backendConfigured = await isOAuthBackendConfigured();
  if (backendConfigured) {
    return requestAccessTokenViaCodeClient({
      persistToken: options?.persistToken
    });
  }

  return requestAccessTokenViaGis(options?.preferSilent ? '' : 'consent', {
    persistToken: options?.persistToken
  });
};

const clearPendingNativeOAuthWaiter = (error?: Error): void => {
  if (!pendingNativeOAuthWaiter) return;
  const active = pendingNativeOAuthWaiter;
  pendingNativeOAuthWaiter = null;
  active.cleanup();
  if (error) {
    active.reject(error);
  }
};

const openNativeBrowserAndWaitForCallback = async (
  url: string
): Promise<GoogleOAuthTokenState> => {
  clearPendingNativeOAuthWaiter(new Error('Nova tentativa de conexão com o Google iniciada.'));

  let browserFinishedListener: PluginListenerHandle | null = null;
  let cancelGraceTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (cancelGraceTimer !== null) {
      clearTimeout(cancelGraceTimer);
      cancelGraceTimer = null;
    }
    if (browserFinishedListener) {
      const listener = browserFinishedListener;
      browserFinishedListener = null;
      void listener.remove().catch(() => undefined);
    }
  };

  const callbackPromise = new Promise<GoogleOAuthTokenState>((resolve, reject) => {
    pendingNativeOAuthWaiter = {
      resolve,
      reject,
      cleanup
    };
  });

  try {
    if (typeof Browser?.addListener === 'function') {
      browserFinishedListener = await Browser.addListener('browserFinished', () => {
        if (!pendingNativeOAuthWaiter || cancelGraceTimer !== null) return;
        cancelGraceTimer = setTimeout(() => {
          localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);
          localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE);
          clearPendingNativeOAuthWaiter(new Error('Conexão com o Google cancelada.'));
        }, NATIVE_BROWSER_CLOSE_GRACE_MS);
      });
    }

    await Browser.open({ url });
  } catch (err) {
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE);
    clearPendingNativeOAuthWaiter();
    throw err instanceof Error
      ? err
      : new Error('Não foi possível abrir o navegador para conectar sua conta Google.');
  }

  return callbackPromise;
};

export const connectGoogleOAuth = async (options?: {
  preferSilent?: boolean;
}): Promise<GoogleOAuthTokenState> => {
  if (isNativeCapacitor()) {
    if (!hasDedicatedAndroidClientId()) {
      const { bridgeUrl } = createNativeOAuthBridgeSession();
      return openNativeBrowserAndWaitForCallback(bridgeUrl);
    }

    const { authUrl } = await createPkceSession();
    return openNativeBrowserAndWaitForCallback(authUrl);
  }

  return connectWebGoogleOAuth(options);
};

const parseNativeBridgeFragment = (
  parsed: URL,
  nowMs: number
): GoogleOAuthTokenState | null => {
  const rawHash = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
  if (!rawHash) return null;

  const hashParams = new URLSearchParams(rawHash);
  const rawSession = localStorage.getItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);
  const error = hashParams.get('error')?.trim();
  const state = hashParams.get('state')?.trim() ?? '';

  if (error) {
    if (rawSession && state) {
      try {
        const session = JSON.parse(rawSession) as Partial<NativeBridgePendingSession>;
        if (session.state && session.state !== state) {
          localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);
          throw new Error('Não foi possível validar o login com o Google. Tente conectar novamente.');
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('validar o login')) {
          throw err;
        }
      }
    }
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);
    if (error === 'access_denied' || error === 'cancelled') {
      throw new Error('Conexão com o Google cancelada.');
    }
    throw new Error('Não foi possível conectar com sua conta Google. Tente novamente.');
  }

  const accessToken = hashParams.get('access_token')?.trim();
  if (!accessToken && !state) {
    return null;
  }

  if (!accessToken || !state) {
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);
    throw new Error('Não foi possível concluir a autenticação com o Google.');
  }

  if (!rawSession) {
    throw new Error('Sessão de login expirada. Tente conectar sua conta Google novamente.');
  }

  let session: NativeBridgePendingSession;
  try {
    session = JSON.parse(rawSession) as NativeBridgePendingSession;
  } catch {
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);
    throw new Error('Sessão de login inválida. Tente conectar novamente.');
  }

  if (
    typeof session.createdAtMs === 'number' &&
    nowMs - session.createdAtMs > NATIVE_OAUTH_BRIDGE_TTL_MS
  ) {
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);
    throw new Error('Sessão de login expirada. Tente conectar sua conta Google novamente.');
  }

  if (!session.state || session.state !== state) {
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);
    throw new Error('Não foi possível validar o login com o Google. Tente conectar novamente.');
  }

  localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);

  const grantedScope = hashParams.get('scope') ?? undefined;
  if (!validateGrantedScope(grantedScope)) {
    throw new Error('A permissão para criar a planilha no Google Drive não foi concedida.');
  }

  const rawExpiresIn = Number(hashParams.get('expires_in'));
  const expiresInSec = Number.isFinite(rawExpiresIn) && rawExpiresIn > 0 ? rawExpiresIn : 3600;
  const refreshToken = hashParams.get('refresh_token')?.trim() || undefined;
  const refreshViaBackend = hashParams.get('refresh_via_backend') === '1';
  const tokenState: GoogleOAuthTokenState = {
    accessToken,
    expiresAtMs: nowMs + expiresInSec * 1000,
    ...(refreshToken ? { refreshToken } : {}),
    ...(refreshViaBackend ? { refreshViaBackend: true } : {}),
    scope: GOOGLE_DRIVE_FILE_SCOPE
  };

  saveOAuthToken(tokenState);
  return tokenState;
};

export const handleOAuthCallbackUrl = async (
  callbackUrl: string,
  nowMs = Date.now()
): Promise<GoogleOAuthTokenState | null> => {
  let parsed: URL;
  try {
    parsed = new URL(callbackUrl);
  } catch {
    return null;
  }

  if (isNativeOAuthCallbackUrl(callbackUrl)) {
    return parseNativeBridgeFragment(parsed, nowMs);
  }

  const error = parsed.searchParams.get('error');
  if (error) {
    localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE);
    throw new Error(`Autenticação Google recusada: ${error}`);
  }

  const code = parsed.searchParams.get('code');
  const state = parsed.searchParams.get('state');
  if (!code || !state) return null;

  return exchangePkceCode(code, state, nowMs);
};

export const resolveNativeOAuthAppUrl = async (
  callbackUrl: string,
  nowMs = Date.now()
): Promise<{
  handled: boolean;
  delegatedToPendingConnect: boolean;
  tokenState: GoogleOAuthTokenState | null;
}> => {
  const isNativeCallback = isNativeOAuthCallbackUrl(callbackUrl);
  let isPkceCallback = false;

  if (!isNativeCallback) {
    try {
      const parsed = new URL(callbackUrl);
      isPkceCallback =
        Boolean(parsed.searchParams.get('error')) ||
        (Boolean(parsed.searchParams.get('code')) && Boolean(parsed.searchParams.get('state')));
    } catch {
      return { handled: false, delegatedToPendingConnect: false, tokenState: null };
    }
  }

  if (!isNativeCallback && !isPkceCallback) {
    return { handled: false, delegatedToPendingConnect: false, tokenState: null };
  }

  if (isNativeCapacitor() && typeof Browser?.close === 'function') {
    void Browser.close().catch(() => undefined);
  }

  try {
    const tokenState = await handleOAuthCallbackUrl(callbackUrl, nowMs);
    if (!tokenState) {
      return { handled: false, delegatedToPendingConnect: false, tokenState: null };
    }

    if (pendingNativeOAuthWaiter) {
      const waiter = pendingNativeOAuthWaiter;
      pendingNativeOAuthWaiter = null;
      waiter.cleanup();
      waiter.resolve(tokenState);
      return { handled: true, delegatedToPendingConnect: true, tokenState };
    }

    return { handled: true, delegatedToPendingConnect: false, tokenState };
  } catch (err) {
    if (pendingNativeOAuthWaiter) {
      const waiter = pendingNativeOAuthWaiter;
      pendingNativeOAuthWaiter = null;
      waiter.cleanup();
      waiter.reject(
        err instanceof Error ? err : new Error('Não foi possível concluir a conexão com o Google.')
      );
      return { handled: true, delegatedToPendingConnect: true, tokenState: null };
    }
    throw err;
  }
};

export const getValidOAuthAccessToken = async (nowMs = Date.now()): Promise<string> => {
  const stored = getStoredOAuthToken();
  if (stored && isOAuthTokenValid(stored, nowMs)) {
    return stored.accessToken;
  }

  if (stored?.refreshToken) {
    if (!inFlightRefreshPromise) {
      inFlightRefreshPromise = refreshAccessToken(stored.refreshToken, nowMs).finally(() => {
        inFlightRefreshPromise = null;
      });
    }
    const refreshed = await inFlightRefreshPromise;
    return refreshed.accessToken;
  }

  throw new Error(
    'Sessão Google expirada ou desconectada. Clique em "Conectar conta Google".'
  );
};

export const disconnectGoogleOAuth = async (): Promise<void> => {
  const stored = getStoredOAuthToken();
  clearOAuthToken();
  localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.PKCE);
  localStorage.removeItem(GOOGLE_OAUTH_STORAGE_KEYS.NATIVE_BRIDGE_STATE);

  if (stored?.accessToken && typeof fetch === 'function') {
    try {
      await fetch(
        `${GOOGLE_OAUTH_REVOKE_URL}?token=${encodeURIComponent(stored.accessToken)}`,
        { method: 'POST' }
      );
    } catch {
      // Melhor esforço: token local já foi removido.
    }
  }
};
