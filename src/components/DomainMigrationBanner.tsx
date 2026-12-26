import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, AlertTriangle, ExternalLink, X, RefreshCw } from 'lucide-react';
import {
  LEGACY_APP_ORIGIN,
  NEW_APP_ORIGIN,
  MIGRATION_HANDSHAKE_PARAM,
  MIGRATION_HANDSHAKE_VALUE,
  MIGRATION_HASH_PREFIX,
  MIGRATION_MESSAGE_TYPES,
  MigrationApplySummary,
  MigrationPayload,
  applyMigrationPayload,
  clearMigrationHash,
  collectLocalMigrationPayload,
  decodeMigrationHash,
  detectMigrationConflict,
  encodeMigrationHash,
  isAllowedMigrationOrigin,
  isNewDomain,
  shouldShowLegacyMigrationBanner,
  validateMigrationPayload
} from '../services/domainMigration';

type BannerState =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'sent_success'; photosOmitted?: boolean }
  | { kind: 'fallback_ready'; url: string; photosOmitted: boolean }
  | { kind: 'confirm_conflict'; payload: MigrationPayload; replyOrigin?: string; replyWindow?: Window | null }
  | { kind: 'importing' }
  | { kind: 'import_success'; summary: MigrationApplySummary }
  | { kind: 'error'; message: string };

interface DomainMigrationBannerProps {
  onDataImported?: () => void;
}

const formatSummaryMessage = (summary: MigrationApplySummary): string => {
  const parts: string[] = [];
  if (summary.usersAdded > 0) {
    parts.push(`${summary.usersAdded} ${summary.usersAdded === 1 ? 'perfil' : 'perfis'}`);
  }
  if (summary.measurementsAdded > 0) {
    parts.push(`${summary.measurementsAdded} ${summary.measurementsAdded === 1 ? 'pesagem' : 'pesagens'}`);
  }
  if (summary.petsAdded > 0) {
    parts.push(`${summary.petsAdded} ${summary.petsAdded === 1 ? 'pet' : 'pets'}`);
  }
  if (summary.photosImported > 0) {
    parts.push(`${summary.photosImported} ${summary.photosImported === 1 ? 'foto' : 'fotos'}`);
  }
  if (parts.length === 0) {
    return summary.duplicatesSkipped > 0
      ? 'Seus dados já estavam atualizados no Pesaê (nenhum registro duplicado).'
      : 'Transferência concluída com sucesso.';
  }
  const skippedNote =
    summary.duplicatesSkipped > 0
      ? ` (${summary.duplicatesSkipped} ${summary.duplicatesSkipped === 1 ? 'duplicata ignorada' : 'duplicatas ignoradas'})`
      : '';
  return `Importados ${parts.join(', ')}${skippedNote}.`;
};

export const DomainMigrationBanner: React.FC<DomainMigrationBannerProps> = ({
  onDataImported
}) => {
  const [dismissed, setDismissed] = useState(false);
  const [state, setState] = useState<BannerState>({ kind: 'idle' });
  const pendingPopupRef = useRef<Window | null>(null);
  const sendingPayloadRef = useRef<MigrationPayload | null>(null);
  const readyReceivedRef = useRef<boolean>(false);
  const handshakeTimeoutRef = useRef<number | null>(null);

  const clearHandshakeTimeout = useCallback(() => {
    if (handshakeTimeoutRef.current !== null) {
      window.clearTimeout(handshakeTimeoutRef.current);
      handshakeTimeoutRef.current = null;
    }
  }, []);

  const showLegacyPrompt = shouldShowLegacyMigrationBanner();

  const finalizeImport = useCallback(
    async (
      payload: MigrationPayload,
      mode: 'merge' | 'overwrite',
      replyWindow?: Window | null,
      replyOrigin?: string
    ) => {
      setState({ kind: 'importing' });
      try {
        const summary = await applyMigrationPayload(payload, mode);
        if (replyWindow && replyOrigin && isAllowedMigrationOrigin(replyOrigin, LEGACY_APP_ORIGIN)) {
          replyWindow.postMessage(
            { type: MIGRATION_MESSAGE_TYPES.ACK, ok: true, summary },
            replyOrigin
          );
        }
        setState({ kind: 'import_success', summary });
        onDataImported?.();
      } catch (err) {
        if (replyWindow && replyOrigin && isAllowedMigrationOrigin(replyOrigin, LEGACY_APP_ORIGIN)) {
          replyWindow.postMessage(
            { type: MIGRATION_MESSAGE_TYPES.ACK, ok: false },
            replyOrigin
          );
        }
        setState({
          kind: 'error',
          message: err instanceof Error ? err.message : 'Não foi possível importar os dados.'
        });
      }
    },
    [onDataImported]
  );

  // Listener no domínio novo (pesae.apenasgabs.dev): recebe postMessage ou hash #migrate=
  useEffect(() => {
    if (!isNewDomain()) return;

    const handleMessage = (event: MessageEvent) => {
      if (!isAllowedMigrationOrigin(event.origin, LEGACY_APP_ORIGIN)) return;
      const data = event.data as { type?: string; payload?: unknown } | null;
      if (!data || data.type !== MIGRATION_MESSAGE_TYPES.DATA) return;

      const validated = validateMigrationPayload(data.payload);
      if (!validated) {
        setState({ kind: 'error', message: 'Os dados recebidos estão em formato inválido.' });
        return;
      }

      const sourceWin = event.source as Window | null;
      if (detectMigrationConflict(validated)) {
        setState({
          kind: 'confirm_conflict',
          payload: validated,
          replyOrigin: event.origin,
          replyWindow: sourceWin
        });
      } else {
        void finalizeImport(validated, 'merge', sourceWin, event.origin);
      }
    };

    window.addEventListener('message', handleMessage);

    // Notifica a janela de origem caso tenha sido aberto via handshake
    const params = new URLSearchParams(window.location.search);
    if (
      params.get(MIGRATION_HANDSHAKE_PARAM) === MIGRATION_HANDSHAKE_VALUE &&
      window.opener &&
      !window.opener.closed
    ) {
      window.opener.postMessage({ type: MIGRATION_MESSAGE_TYPES.READY }, LEGACY_APP_ORIGIN);
    }

    // Fallback via hash #migrate=... com limpeza imediata da URL
    if (window.location.hash.startsWith(MIGRATION_HASH_PREFIX)) {
      const rawHash = window.location.hash;
      clearMigrationHash();
      void decodeMigrationHash(rawHash).then((decoded) => {
        if (!decoded) {
          setState({
            kind: 'error',
            message: 'O link de migração está incompleto ou inválido. Tente novamente pelo endereço antigo.'
          });
          return;
        }
        if (detectMigrationConflict(decoded)) {
          setState({ kind: 'confirm_conflict', payload: decoded });
        } else {
          void finalizeImport(decoded, 'merge');
        }
      });
    }

    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [finalizeImport]);

  useEffect(() => {
    return () => {
      clearHandshakeTimeout();
    };
  }, [clearHandshakeTimeout]);

  // Listener no domínio legado (scale.apenasgabs.dev): responde READY e recebe ACK
  useEffect(() => {
    if (!showLegacyPrompt) return;

    const handleLegacyMessage = (event: MessageEvent) => {
      if (!isAllowedMigrationOrigin(event.origin, NEW_APP_ORIGIN)) return;
      const data = event.data as { type?: string; ok?: boolean } | null;
      if (!data) return;

      if (data.type === MIGRATION_MESSAGE_TYPES.READY) {
        readyReceivedRef.current = true;
        const target = pendingPopupRef.current;
        const payload = sendingPayloadRef.current;
        if (target && !target.closed && payload) {
          target.postMessage(
            { type: MIGRATION_MESSAGE_TYPES.DATA, payload },
            NEW_APP_ORIGIN
          );
        }
      } else if (data.type === MIGRATION_MESSAGE_TYPES.ACK) {
        clearHandshakeTimeout();
        if (data.ok) {
          setState({ kind: 'sent_success' });
        } else {
          setState({ kind: 'error', message: 'O novo endereço não conseguiu concluir a importação.' });
        }
        pendingPopupRef.current = null;
        sendingPayloadRef.current = null;
        readyReceivedRef.current = false;
      }
    };

    window.addEventListener('message', handleLegacyMessage);
    return () => {
      window.removeEventListener('message', handleLegacyMessage);
    };
  }, [clearHandshakeTimeout, showLegacyPrompt]);

  const handleStartMigration = async () => {
    clearHandshakeTimeout();
    setState({ kind: 'sending' });
    readyReceivedRef.current = false;
    sendingPayloadRef.current = null;

    // Abre a janela sincronamente no gesto de clique para evitar bloqueio de pop-up
    const popupUrl = `${NEW_APP_ORIGIN}/?${MIGRATION_HANDSHAKE_PARAM}=${MIGRATION_HANDSHAKE_VALUE}`;
    const popup = window.open(popupUrl, '_blank');
    pendingPopupRef.current = popup;

    try {
      const payload = await collectLocalMigrationPayload();
      sendingPayloadRef.current = payload;

      if (!popup) {
        const { hash, photosOmitted } = await encodeMigrationHash(payload);
        setState({
          kind: 'fallback_ready',
          url: `${NEW_APP_ORIGIN}/${hash}`,
          photosOmitted
        });
        return;
      }

      if (readyReceivedRef.current && !popup.closed) {
        popup.postMessage(
          { type: MIGRATION_MESSAGE_TYPES.DATA, payload },
          NEW_APP_ORIGIN
        );
      }

      // Fallback automático caso o canal window.opener seja isolado pelo navegador/PWA
      handshakeTimeoutRef.current = window.setTimeout(() => {
        void (async () => {
          const latestPayload = sendingPayloadRef.current;
          if (!latestPayload) return;
          const { hash, photosOmitted } = await encodeMigrationHash(latestPayload);
          pendingPopupRef.current = null;
          setState((prev) =>
            prev.kind === 'sending'
              ? { kind: 'fallback_ready', url: `${NEW_APP_ORIGIN}/${hash}`, photosOmitted }
              : prev
          );
        })();
      }, 6000);
    } catch (err) {
      clearHandshakeTimeout();
      pendingPopupRef.current = null;
      setState({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Erro ao preparar os dados para transferência.'
      });
    }
  };

  if (dismissed) return null;

  // Estados no domínio novo (pesae.apenasgabs.dev)
  if (state.kind === 'confirm_conflict') {
    return (
      <div
        role="alertdialog"
        aria-label="Confirmar importação de dados"
        className="p-4 mb-4 bg-warning-tint border border-warning/40 rounded-2xl space-y-3"
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1 text-xs text-text-secondary">
            <p className="font-bold text-text-primary mb-0.5">
              Você já possui dados salvos neste endereço
            </p>
            <p>
              Escolha <strong>Mesclar sem duplicar</strong> para unir seu histórico antigo ao atual com segurança, ou substitua os dados locais pelos do endereço antigo.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void finalizeImport(state.payload, 'merge', state.replyWindow, state.replyOrigin)
            }
            className="min-h-[44px] px-3.5 py-2 bg-brand hover:opacity-90 text-on-brand font-bold text-xs rounded-xl transition-all"
          >
            Mesclar sem duplicar
          </button>
          <button
            type="button"
            onClick={() =>
              void finalizeImport(state.payload, 'overwrite', state.replyWindow, state.replyOrigin)
            }
            className="min-h-[44px] px-3.5 py-2 bg-surface border border-border text-text-primary font-semibold text-xs rounded-xl hover:bg-bg-app transition-all"
          >
            Substituir dados locais
          </button>
          <button
            type="button"
            onClick={() => setState({ kind: 'idle' })}
            className="min-h-[44px] px-3 py-2 text-text-muted hover:text-text-primary font-semibold text-xs rounded-xl"
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  if (state.kind === 'importing') {
    return (
      <div className="p-3.5 mb-4 bg-brand-tint/60 border border-brand/30 rounded-2xl flex items-center gap-3 text-xs text-text-primary">
        <RefreshCw className="w-4 h-4 text-brand animate-spin shrink-0" aria-hidden="true" />
        <span className="font-semibold">Importando seus dados para o Pesaê...</span>
      </div>
    );
  }

  if (state.kind === 'import_success') {
    return (
      <div className="p-3.5 mb-4 bg-success/10 border border-success/40 rounded-2xl flex items-start gap-3">
        <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
        <div className="flex-1 text-xs text-text-secondary">
          <p className="font-bold text-text-primary mb-0.5">Seus dados estão no Pesaê!</p>
          <p>{formatSummaryMessage(state.summary)}</p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Fechar aviso"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-text-muted hover:text-text-primary rounded-xl shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="p-3.5 mb-4 bg-danger-tint border border-danger/40 rounded-2xl flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
        <div className="flex-1 text-xs text-text-secondary">
          <p className="font-bold text-text-primary mb-0.5">Erro na transferência</p>
          <p>{state.message}</p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Fechar aviso"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-text-muted hover:text-text-primary rounded-xl shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  if (!showLegacyPrompt) return null;

  if (state.kind === 'sent_success') {
    return (
      <div className="p-3.5 mb-4 bg-success/10 border border-success/40 rounded-2xl flex items-start gap-3">
        <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
        <div className="flex-1 text-xs text-text-secondary">
          <p className="font-bold text-text-primary mb-0.5">Transferência concluída!</p>
          <p>
            Seus perfis e histórico foram enviados para{' '}
            <a
              href={NEW_APP_ORIGIN}
              className="font-semibold text-brand dark:text-text-primary underline"
            >
              pesae.apenasgabs.dev
            </a>
            .
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Fechar aviso"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-text-muted hover:text-text-primary rounded-xl shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  if (state.kind === 'fallback_ready') {
    return (
      <div className="p-3.5 mb-4 bg-brand-tint/60 border border-brand/30 rounded-2xl flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <div className="flex-1 text-xs text-text-secondary">
            <p className="font-bold text-text-primary mb-0.5">
              Seu navegador bloqueou a janela automática
            </p>
            <p>
              Toque no botão abaixo para abrir o Pesaê e importar seus dados com segurança (tudo acontece localmente no seu navegador).
              {state.photosOmitted && ' Para incluir fotos salvas, permita pop-ups e tente novamente.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Fechar aviso"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-text-muted hover:text-text-primary rounded-xl shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <a
          href={state.url}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-brand hover:opacity-90 text-on-brand font-bold text-xs rounded-xl transition-all"
        >
          Abrir Pesaê e importar dados
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Migração para o novo endereço Pesaê"
      className="p-3.5 mb-4 bg-brand-tint/60 border border-brand/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="text-xs text-text-secondary flex-1">
        <p className="font-bold text-text-primary mb-0.5">
          Agora somos Pesaê!
        </p>
        <p>
          Leve seu histórico, perfis e configurações para o novo endereço{' '}
          <strong className="text-text-primary">pesae.apenasgabs.dev</strong>.
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void handleStartMigration()}
          disabled={state.kind === 'sending'}
          className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand hover:opacity-90 text-on-brand font-bold text-xs rounded-xl transition-all active:scale-95 disabled:opacity-60"
        >
          {state.kind === 'sending' ? 'Preparando...' : 'Transferir meus dados'}
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Fechar aviso"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-text-muted hover:text-text-primary rounded-xl"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
