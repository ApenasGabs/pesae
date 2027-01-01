import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, FileSpreadsheet, Loader2, ShieldCheck, AlertCircle } from 'lucide-react';
import {
  buildNativeOAuthCallbackUrl,
  connectWebGoogleOAuth,
  getNativeOAuthBridgeRequestParams,
  GoogleOAuthTokenState,
  isGoogleOAuthConfigured,
  isOAuthBackendConfigured,
  loadGoogleIdentityScript
} from '../services/googleOAuth';

export interface NativeOAuthBridgeViewProps {
  search?: string;
  onRequestToken?: () => Promise<GoogleOAuthTokenState>;
  onRedirectToApp?: (callbackUrl: string) => void;
}

type BridgeUiState =
  | { kind: 'ready' }
  | { kind: 'authenticating' }
  | { kind: 'success'; callbackUrl: string }
  | { kind: 'error'; message: string };

const sanitizeBridgeErrorMessage = (err: unknown): string => {
  if (!(err instanceof Error)) {
    return 'Não foi possível conectar com sua conta Google. Tente novamente.';
  }
  const msg = err.message.trim();
  if (!msg) {
    return 'Não foi possível conectar com sua conta Google. Tente novamente.';
  }
  if (/popup|closed|fechado|bloqueado|cancel/i.test(msg)) {
    return 'A janela de login foi fechada ou cancelada antes da conclusão. Toque em "Continuar com o Google" para tentar novamente.';
  }
  if (/access_denied|recusad/i.test(msg)) {
    return 'A permissão não foi concedida. Toque em "Continuar com o Google" caso queira tentar novamente.';
  }
  return msg;
};

export const NativeOAuthBridgeView: React.FC<NativeOAuthBridgeViewProps> = ({
  search,
  onRequestToken,
  onRedirectToApp
}) => {
  const { state } = useMemo(() => getNativeOAuthBridgeRequestParams(search), [search]);
  const oauthConfigured = isGoogleOAuthConfigured();
  const hasValidRequest = Boolean(state && oauthConfigured);

  const [uiState, setUiState] = useState<BridgeUiState>(() => {
    if (!state) {
      return {
        kind: 'error',
        message: 'Não foi possível iniciar a conexão com o Google. Volte ao Pesaê e tente novamente.'
      };
    }
    if (!oauthConfigured) {
      return {
        kind: 'error',
        message: 'A conexão com o Google está temporariamente indisponível.'
      };
    }
    return { kind: 'ready' };
  });

  useEffect(() => {
    if (!hasValidRequest) return;
    void isOAuthBackendConfigured().catch(() => false);
    void loadGoogleIdentityScript().catch(() => undefined);
  }, [hasValidRequest]);

  const redirectToApp = (callbackUrl: string) => {
    if (onRedirectToApp) {
      onRedirectToApp(callbackUrl);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign(callbackUrl);
    }
  };

  const handleStartGoogleLogin = () => {
    if (!hasValidRequest || uiState.kind === 'authenticating') return;

    setUiState({ kind: 'authenticating' });
    const requestPromise = onRequestToken
      ? onRequestToken()
      : connectWebGoogleOAuth({ persistToken: false });

    void requestPromise
      .then((tokenState) => {
        const expiresInSec = Math.max(
          1,
          Math.floor((tokenState.expiresAtMs - Date.now()) / 1000)
        );
        const callbackUrl = buildNativeOAuthCallbackUrl({
          state,
          accessToken: tokenState.accessToken,
          expiresIn: expiresInSec,
          refreshToken: tokenState.refreshToken,
          refreshViaBackend: tokenState.refreshViaBackend,
          scope: tokenState.scope
        });
        setUiState({ kind: 'success', callbackUrl });
        redirectToApp(callbackUrl);
      })
      .catch((err: unknown) => {
        setUiState({
          kind: 'error',
          message: sanitizeBridgeErrorMessage(err)
        });
      });
  };

  const cancelCallbackUrl = buildNativeOAuthCallbackUrl({
    state,
    error: uiState.kind === 'error' ? 'access_denied' : 'cancelled'
  });

  return (
    <div className="min-h-screen bg-bg-app text-text-primary flex items-center justify-center p-4">
      <main className="w-full max-w-md bg-surface glass-surface border border-border rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="space-y-1.5">
          <p className="text-xs font-bold uppercase tracking-wider text-brand">
            Pesaê · Conta Google
          </p>
          <h1 className="text-xl font-bold text-text-primary">
            {uiState.kind === 'success'
              ? 'Conta Google conectada!'
              : 'Conectar ao Google Sheets'}
          </h1>
          <p className="text-sm text-text-secondary leading-relaxed">
            {uiState.kind === 'success'
              ? 'Sua autorização foi concluída. Voltando automaticamente para o aplicativo Pesaê.'
              : 'Autorize sua conta Google para criar e sincronizar a planilha Pesaê - Histórico no seu Google Drive.'}
          </p>
        </div>

        <div className="p-3.5 rounded-xl bg-bg-app border border-border flex items-start gap-2.5 text-xs text-text-secondary">
          <ShieldCheck className="w-4 h-4 text-success shrink-0 mt-0.5" />
          <span>
            <strong>Privacidade estrita:</strong> o Pesaê acessa apenas a planilha criada por ele,
            sem leitura de outros arquivos da sua conta.
          </span>
        </div>

        {uiState.kind === 'success' && (
          <div className="p-3.5 rounded-xl bg-success/10 border border-success/30 flex items-start gap-2.5 text-sm text-text-primary">
            <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
            <span>
              Se o aplicativo não abrir sozinho em alguns instantes, toque no botão abaixo para voltar.
            </span>
          </div>
        )}

        {uiState.kind === 'error' && (
          <div className="p-3.5 rounded-xl bg-danger-tint border border-danger/30 flex items-start gap-2.5 text-sm text-danger">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{uiState.message}</span>
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          {uiState.kind === 'success' ? (
            <a
              href={uiState.callbackUrl}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-3 bg-brand hover:opacity-95 text-on-brand text-sm font-semibold rounded-xl transition-opacity"
            >
              <ArrowLeft className="w-4 h-4" />
              Voltar para o Pesaê
            </a>
          ) : (
            <>
              {hasValidRequest && (
                <button
                  type="button"
                  onClick={handleStartGoogleLogin}
                  disabled={uiState.kind === 'authenticating'}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-3 bg-brand hover:opacity-95 disabled:opacity-60 text-on-brand text-sm font-semibold rounded-xl transition-opacity"
                >
                  {uiState.kind === 'authenticating' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-4 h-4" />
                  )}
                  {uiState.kind === 'authenticating'
                    ? 'Conectando...'
                    : uiState.kind === 'error'
                      ? 'Tentar novamente'
                      : 'Continuar com o Google'}
                </button>
              )}

              <a
                href={cancelCallbackUrl}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-bg-app hover:bg-brand-tint/20 text-text-primary border border-border text-sm font-semibold rounded-xl transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Voltar para o Pesaê
              </a>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
