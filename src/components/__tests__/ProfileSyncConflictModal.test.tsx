import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProfileSyncConflictModal } from '../ProfileSyncConflictModal';
import { ProfileConflictContext, UserProfile } from '../../types';

const localProfile: UserProfile = {
  id: 'default-user',
  name: 'Carlos Local',
  gender: 'male',
  heightCm: 182,
  birthDate: '1992-08-20',
  activityLevel: 'active',
  targetWeightKg: 80,
  avatarColor: 'amber',
  createdAt: '2026-12-10T08:00:00.000Z'
};

const remotePrimary: UserProfile = {
  id: 'user-cloud-1',
  name: 'Gabriel Nuvem',
  gender: 'male',
  heightCm: 178,
  birthDate: '1994-05-10',
  activityLevel: 'moderate',
  targetWeightKg: 75,
  avatarColor: 'emerald',
  avatarEmoji: '🏃',
  createdAt: '2026-01-01T10:00:00.000Z'
};

const remoteSecondary: UserProfile = {
  id: 'user-cloud-2',
  name: 'Maria Nuvem',
  gender: 'female',
  heightCm: 165,
  birthDate: '1996-03-14',
  activityLevel: 'active',
  targetWeightKg: 60,
  createdAt: '2026-01-02T10:00:00.000Z'
};

describe('ProfileSyncConflictModal', () => {
  it('não renderiza quando não há conflito pendente', () => {
    const html = renderToStaticMarkup(
      <ProfileSyncConflictModal conflict={null} onResolve={() => {}} />
    );
    expect(html).toBe('');
  });

  it('renderiza comparação entre perfil local e remoto com todas as ações obrigatórias', () => {
    const conflict: ProfileConflictContext = {
      localProfile,
      remoteProfile: remotePrimary,
      remoteProfiles: [remotePrimary, remoteSecondary]
    };

    const html = renderToStaticMarkup(
      <ProfileSyncConflictModal
        conflict={conflict}
        weightUnit="kg"
        heightUnit="cm"
        onResolve={() => {}}
      />
    );

    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('Dados pessoais diferentes na planilha');
    expect(html).toContain('Neste dispositivo');
    expect(html).toContain('Na planilha');
    expect(html).toContain('+1 outro perfil');
    expect(html).toContain('Carlos Local');
    expect(html).toContain('Gabriel Nuvem');
    expect(html).toContain('182 cm');
    expect(html).toContain('178 cm');
    expect(html).toContain('20/08/1992');
    expect(html).toContain('10/05/1994');
    expect(html).toContain('80,0 kg');
    expect(html).toContain('75,0 kg');
    expect(html).toContain('Trocar pelos dados da planilha');
    expect(html).toContain('Manter dados atuais');
    expect(html).toContain('Manter ambos (família)');
    expect(html).toContain('Cancelar sincronização');
  });

  it('mantém superfície 100% opaca sem glass-surface e layout compacto mobile com ações secundárias em 2 colunas', () => {
    const conflict: ProfileConflictContext = {
      localProfile,
      remoteProfile: remotePrimary,
      remoteProfiles: [remotePrimary]
    };

    const html = renderToStaticMarkup(
      <ProfileSyncConflictModal conflict={conflict} onResolve={() => {}} />
    );

    const dialogMatch = html.match(/data-testid="profile-sync-conflict-dialog"[^>]*class="([^"]+)"/)
      || html.match(/class="([^"]+)"[^>]*data-testid="profile-sync-conflict-dialog"/);
    expect(dialogMatch?.[1]).toBeTruthy();
    expect(dialogMatch?.[1]).toContain('bg-surface');
    expect(dialogMatch?.[1]).not.toContain('glass-surface');
    expect(html).toContain('grid-cols-2 gap-1.5 sm:gap-2');
    expect(html).toContain('min-h-[44px]');
  });
});
