import React, { useEffect } from 'react';
import {
  ActivityLevel,
  Gender,
  HeightUnit,
  ProfileConflictContext,
  ProfileConflictDecision,
  UserProfile,
  WeightUnit
} from '../types';
import { formatHeight, formatWeightPtBr } from '../services/units';
import { UserAvatar } from './UserAvatar';
import { AlertTriangle, Check, Cloud, Smartphone, Users, X } from 'lucide-react';

interface ProfileSyncConflictModalProps {
  conflict: ProfileConflictContext | null;
  weightUnit?: WeightUnit;
  heightUnit?: HeightUnit;
  onResolve: (decision: ProfileConflictDecision) => void;
}

const GENDER_LABELS: Record<Gender, string> = {
  male: 'Masculino',
  female: 'Feminino'
};

const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: 'Sedentário',
  moderate: 'Moderado',
  active: 'Ativo',
  athlete: 'Atleta'
};

const formatBirthDatePtBr = (isoDate: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
};

interface ProfileSummaryCardProps {
  badge: string;
  badgeVariant: 'local' | 'remote';
  profile: UserProfile;
  weightUnit: WeightUnit;
  heightUnit: HeightUnit;
  extraCount?: number;
  testId: string;
}

const ProfileSummaryCard: React.FC<ProfileSummaryCardProps> = ({
  badge,
  badgeVariant,
  profile,
  weightUnit,
  heightUnit,
  extraCount = 0,
  testId
}) => (
  <div
    data-testid={testId}
    className={`p-2.5 sm:p-3.5 rounded-2xl border space-y-1.5 sm:space-y-2.5 ${
      badgeVariant === 'remote'
        ? 'bg-brand-tint/40 border-brand/40'
        : 'bg-bg-app border-border'
    }`}
  >
    <div className="flex items-center justify-between gap-2">
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
          badgeVariant === 'remote'
            ? 'bg-brand text-on-brand'
            : 'bg-surface border border-border text-text-secondary'
        }`}
      >
        {badgeVariant === 'remote' ? (
          <Cloud className="w-3 h-3" aria-hidden="true" />
        ) : (
          <Smartphone className="w-3 h-3" aria-hidden="true" />
        )}
        {badge}
      </span>
      {extraCount > 0 && (
        <span className="text-[11px] font-semibold text-text-secondary sm:text-text-muted">
          +{extraCount} {extraCount === 1 ? 'outro perfil' : 'outros perfis'}
        </span>
      )}
    </div>

    <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
      <UserAvatar user={profile} size="sm" />
      <p className="text-xs sm:text-sm font-bold text-text-primary truncate">{profile.name}</p>
    </div>

    <dl className="grid grid-cols-[1.12fr_0.88fr] sm:grid-cols-2 gap-x-2.5 gap-y-0.5 sm:gap-x-3 sm:gap-y-1.5 text-[11px] sm:text-xs pt-1.5 border-t border-border/70">
      <div className="flex items-baseline gap-1 min-w-0 sm:block">
        <dt className="text-[10px] uppercase tracking-normal sm:tracking-wider text-text-secondary sm:text-text-muted shrink-0">
          Sexo<span className="sm:hidden">:</span>
        </dt>
        <dd className="font-semibold text-text-primary truncate">
          {GENDER_LABELS[profile.gender] ?? profile.gender}
        </dd>
      </div>
      <div className="flex items-baseline gap-1 min-w-0 sm:block">
        <dt className="text-[10px] uppercase tracking-normal sm:tracking-wider text-text-secondary sm:text-text-muted shrink-0">
          Altura<span className="sm:hidden">:</span>
        </dt>
        <dd className="font-semibold text-text-primary truncate">
          {formatHeight(profile.heightCm, heightUnit)}
        </dd>
      </div>
      <div className="flex items-baseline gap-1 min-w-0 sm:block">
        <dt className="text-[10px] uppercase tracking-normal sm:tracking-wider text-text-secondary sm:text-text-muted shrink-0">
          Nascimento<span className="sm:hidden">:</span>
        </dt>
        <dd className="font-semibold text-text-primary truncate">
          {formatBirthDatePtBr(profile.birthDate)}
        </dd>
      </div>
      <div className="flex items-baseline gap-1 min-w-0 sm:block">
        <dt className="text-[10px] uppercase tracking-normal sm:tracking-wider text-text-secondary sm:text-text-muted shrink-0">
          Meta<span className="sm:hidden">:</span>
        </dt>
        <dd className="font-semibold text-text-primary truncate">
          {profile.targetWeightKg
            ? formatWeightPtBr(profile.targetWeightKg, weightUnit)
            : 'Não definida'}
        </dd>
      </div>
      <div className="col-span-2 flex items-baseline gap-1 min-w-0 sm:block">
        <dt className="text-[10px] uppercase tracking-normal sm:tracking-wider text-text-secondary sm:text-text-muted shrink-0">
          Atividade<span className="sm:hidden">:</span>
        </dt>
        <dd className="font-semibold text-text-primary truncate">
          {ACTIVITY_LABELS[profile.activityLevel] ?? profile.activityLevel}
        </dd>
      </div>
    </dl>
  </div>
);

export const ProfileSyncConflictModal: React.FC<ProfileSyncConflictModalProps> = ({
  conflict,
  weightUnit = 'kg',
  heightUnit = 'cm',
  onResolve
}) => {
  useEffect(() => {
    if (!conflict) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        onResolve('cancel');
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [conflict, onResolve]);

  if (!conflict) return null;

  const extraRemoteCount = Math.max(0, conflict.remoteProfiles.length - 1);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="profile-sync-conflict-title"
      onClick={() => onResolve('cancel')}
      className="fixed inset-0 z-[60] flex items-center justify-center safe-area-modal-backdrop bg-scrim/60 animate-fade-in"
      data-testid="profile-sync-conflict-backdrop"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg bg-surface border border-border rounded-3xl shadow-2xl max-h-[min(92dvh,100%)] sm:max-h-[min(90dvh,100%)] flex flex-col overflow-hidden"
        data-testid="profile-sync-conflict-dialog"
      >
        <header className="shrink-0 flex items-center justify-between gap-2 px-3.5 pt-2.5 pb-2 sm:px-5 sm:pt-4 sm:pb-3 border-b border-border">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="p-1.5 sm:p-2 bg-warning-tint text-warning rounded-xl shrink-0">
              <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="profile-sync-conflict-title"
                className="text-sm sm:text-base font-bold text-text-primary leading-tight"
              >
                Dados pessoais diferentes na planilha
              </h2>
              <p className="text-[11px] sm:text-xs text-text-muted leading-tight mt-0.5">
                Você já editou um perfil neste dispositivo antes de sincronizar.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onResolve('cancel')}
            aria-label="Cancelar confirmação de perfil"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-text-muted hover:text-text-primary rounded-xl hover:bg-bg-app transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-2.5 sm:px-5 sm:py-4 space-y-2 sm:space-y-4">
          <p className="text-[11px] sm:text-xs text-text-secondary leading-snug sm:leading-relaxed">
            Compare os dados atuais deste dispositivo com os dados salvos na sua planilha e escolha como deseja continuar:
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
            <ProfileSummaryCard
              badge="Neste dispositivo"
              badgeVariant="local"
              profile={conflict.localProfile}
              weightUnit={weightUnit}
              heightUnit={heightUnit}
              testId="profile-conflict-local-card"
            />
            <ProfileSummaryCard
              badge="Na planilha"
              badgeVariant="remote"
              profile={conflict.remoteProfile}
              weightUnit={weightUnit}
              heightUnit={heightUnit}
              extraCount={extraRemoteCount}
              testId="profile-conflict-remote-card"
            />
          </div>
        </div>

        <footer className="shrink-0 flex flex-col gap-1.5 sm:gap-2 px-3.5 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-5 sm:pt-3 sm:pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-border bg-surface">
          <button
            type="button"
            onClick={() => onResolve('replace_with_remote')}
            data-testid="profile-conflict-replace-btn"
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 sm:py-2.5 bg-brand hover:opacity-95 text-on-brand font-semibold text-sm rounded-xl shadow-sm active:scale-[0.99] transition-all"
          >
            <Cloud className="w-4 h-4 shrink-0" aria-hidden="true" />
            Trocar pelos dados da planilha
          </button>

          <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => onResolve('keep_local')}
              data-testid="profile-conflict-keep-local-btn"
              className="min-h-[44px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-1.5 sm:py-2 bg-bg-app border border-border text-text-primary font-semibold text-xs sm:text-sm leading-tight text-center rounded-xl hover:border-text-muted transition-colors"
            >
              <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span>Manter dados atuais</span>
            </button>
            <button
              type="button"
              onClick={() => onResolve('keep_both')}
              data-testid="profile-conflict-keep-both-btn"
              className="min-h-[44px] inline-flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-1.5 sm:py-2 bg-bg-app border border-border text-text-secondary font-semibold text-xs sm:text-sm leading-tight text-center rounded-xl hover:text-text-primary hover:border-text-muted transition-colors"
            >
              <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span>Manter ambos (família)</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onResolve('cancel')}
            data-testid="profile-conflict-cancel-btn"
            className="w-full min-h-[44px] px-4 py-2 text-xs font-medium text-text-muted hover:text-text-primary rounded-xl hover:bg-bg-app transition-colors"
          >
            Cancelar sincronização
          </button>
        </footer>
      </div>
    </div>
  );
};
