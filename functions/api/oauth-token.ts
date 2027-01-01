export interface Env {
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
}

export interface PagesContext {
  request: Request;
  env: Env;
}

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

interface GoogleTokenEndpointResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

const isAllowedCorsOrigin = (origin: string): boolean => {
  if (!origin) return false;
  if (
    origin === 'https://scale.apenasgabs.dev' ||
    origin === 'https://pesae.apenasgabs.dev' ||
    origin === 'https://smart-scale-pwa.pages.dev' ||
    origin === 'https://localhost' ||
    origin === 'capacitor://localhost'
  ) {
    return true;
  }
  if (/^https:\/\/[a-z0-9-]+\.smart-scale-pwa\.pages\.dev$/i.test(origin)) {
    return true;
  }
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return true;
  }
  return false;
};

const buildCorsHeaders = (request: Request): Record<string, string> => {
  const origin = request.headers.get('Origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
  if (isAllowedCorsOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
};

const jsonResponse = (
  request: Request,
  body: Record<string, unknown>,
  status = 200
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...buildCorsHeaders(request)
    }
  });

const isValidRedirectUri = (uri: string): boolean =>
  uri === 'postmessage' || /^https:\/\/[^\s]+$/i.test(uri);

const resolveClientId = (env: Env, bodyClientId?: unknown): string => {
  const envClientId =
    env.GOOGLE_OAUTH_CLIENT_ID?.trim() || env.VITE_GOOGLE_CLIENT_ID?.trim() || '';
  if (envClientId) return envClientId;
  return typeof bodyClientId === 'string' ? bodyClientId.trim() : '';
};

const postGoogleTokenRequest = async (
  params: URLSearchParams
): Promise<{ ok: boolean; status: number; data: GoogleTokenEndpointResponse }> => {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params.toString()
  });

  let data: GoogleTokenEndpointResponse = {};
  try {
    data = (await response.json()) as GoogleTokenEndpointResponse;
  } catch {
    data = {};
  }

  return { ok: response.ok, status: response.status, data };
};

export const onRequest = async ({ request, env }: PagesContext): Promise<Response> => {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(request)
    });
  }

  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ?? '';

  if (request.method === 'GET') {
    return jsonResponse(request, {
      ok: true,
      configured: Boolean(clientSecret)
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse(request, { ok: false, error: 'Método não suportado.' }, 405);
  }

  if (!clientSecret) {
    return jsonResponse(
      request,
      {
        ok: false,
        error: 'Renovação automática OAuth não configurada no servidor.'
      },
      503
    );
  }

  let body: {
    action?: unknown;
    code?: unknown;
    redirectUri?: unknown;
    codeVerifier?: unknown;
    refreshToken?: unknown;
    refresh_token?: unknown;
    clientId?: unknown;
  };

  try {
    const parsed = (await request.json()) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse(request, { ok: false, error: 'Corpo JSON inválido.' }, 400);
    }
    body = parsed as typeof body;
  } catch {
    return jsonResponse(request, { ok: false, error: 'Corpo JSON inválido.' }, 400);
  }

  const clientId = resolveClientId(env, body.clientId);
  if (!clientId) {
    return jsonResponse(
      request,
      { ok: false, error: 'Client ID do Google OAuth não configurado.' },
      400
    );
  }

  if (body.action === 'exchange') {
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code) {
      return jsonResponse(
        request,
        { ok: false, error: 'Código de autorização ausente.' },
        400
      );
    }

    const redirectUri =
      typeof body.redirectUri === 'string' && body.redirectUri.trim()
        ? body.redirectUri.trim()
        : 'postmessage';

    if (!isValidRedirectUri(redirectUri)) {
      return jsonResponse(request, { ok: false, error: 'redirectUri inválido.' }, 400);
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri
    });

    if (typeof body.codeVerifier === 'string' && body.codeVerifier.trim()) {
      params.set('code_verifier', body.codeVerifier.trim());
    }

    try {
      const { ok, status, data } = await postGoogleTokenRequest(params);
      if (!ok) {
        const mappedStatus = status >= 400 && status < 500 ? status : 502;
        return jsonResponse(
          request,
          {
            ok: false,
            error:
              data.error_description ||
              data.error ||
              'Falha ao concluir login OAuth com o Google.',
            ...(data.error ? { googleError: data.error } : {})
          },
          mappedStatus
        );
      }

      if (!data.access_token) {
        return jsonResponse(
          request,
          { ok: false, error: 'Google OAuth2 não retornou access_token.' },
          502
        );
      }

      return jsonResponse(request, {
        ok: true,
        access_token: data.access_token,
        expires_in: typeof data.expires_in === 'number' ? data.expires_in : 3600,
        ...(data.refresh_token ? { refresh_token: data.refresh_token } : {}),
        ...(data.scope ? { scope: data.scope } : {}),
        ...(data.token_type ? { token_type: data.token_type } : {})
      });
    } catch {
      return jsonResponse(
        request,
        { ok: false, error: 'Falha ao comunicar com o servidor de autenticação Google.' },
        502
      );
    }
  }

  if (body.action === 'refresh') {
    const refreshToken =
      typeof body.refreshToken === 'string' && body.refreshToken.trim()
        ? body.refreshToken.trim()
        : typeof body.refresh_token === 'string' && body.refresh_token.trim()
          ? body.refresh_token.trim()
          : '';

    if (!refreshToken) {
      return jsonResponse(request, { ok: false, error: 'refresh_token ausente.' }, 400);
    }

    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken
    });

    try {
      const { ok, status, data } = await postGoogleTokenRequest(params);
      if (!ok) {
        const isInvalidGrant = data.error === 'invalid_grant';
        const mappedStatus = isInvalidGrant
          ? 401
          : status >= 400 && status < 500
            ? status
            : 502;
        return jsonResponse(
          request,
          {
            ok: false,
            error: isInvalidGrant
              ? 'Sessão Google revogada ou expirada. Reconecte sua conta Google.'
              : data.error_description ||
                data.error ||
                'Falha ao renovar a sessão com o Google.',
            ...(data.error ? { googleError: data.error } : {})
          },
          mappedStatus
        );
      }

      if (!data.access_token) {
        return jsonResponse(
          request,
          { ok: false, error: 'Google OAuth2 não retornou access_token.' },
          502
        );
      }

      return jsonResponse(request, {
        ok: true,
        access_token: data.access_token,
        expires_in: typeof data.expires_in === 'number' ? data.expires_in : 3600,
        ...(data.refresh_token ? { refresh_token: data.refresh_token } : {}),
        ...(data.scope ? { scope: data.scope } : {}),
        ...(data.token_type ? { token_type: data.token_type } : {})
      });
    } catch {
      return jsonResponse(
        request,
        { ok: false, error: 'Falha ao comunicar com o servidor de autenticação Google.' },
        502
      );
    }
  }

  return jsonResponse(request, { ok: false, error: 'Ação desconhecida.' }, 400);
};
