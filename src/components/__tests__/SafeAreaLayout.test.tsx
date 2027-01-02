import { describe, it, expect, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ManualWeightModal } from '../ManualWeightModal';
import { QuickActionSheet } from '../QuickActionSheet';
import { UserModal } from '../UserModal';
import { ImportExportView } from '../ImportExportView';
import { BioimpedanceGuideView } from '../BioimpedanceGuideView';
import { SheetsSyncModal } from '../SheetsSyncModal';
import { BottomNav } from '../BottomNav';
import { BottomBar } from '../BottomBar';
import { ProfileSyncConflictModal } from '../ProfileSyncConflictModal';
import { HistoryComparisonModal } from '../HistoryComparisonModal';
import { calculateMetrics } from '../../services/bioimpedance';
import { UserProfile } from '../../types';

const mockUser: UserProfile = {
  id: 'u1',
  name: 'Maria',
  heightCm: 165,
  gender: 'female',
  birthDate: '1992-04-10',
  activityLevel: 'moderate',
  targetWeightKg: 62,
  createdAt: '2026-01-01T00:00:00.000Z'
};

const noop = () => {};

describe('Safe-area e Edge-to-Edge em modais e views fullscreen', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => store.set(key, val),
        removeItem: (key: string) => store.delete(key),
        clear: () => store.clear()
      },
      configurable: true
    });
  });

  it('ManualWeightModal aplica safe-area-fullscreen e usa min-h-full sem min-h-screen duplicado', () => {
    const html = renderToStaticMarkup(
      <ManualWeightModal
        isOpen={true}
        user={mockUser}
        weightUnit="kg"
        onClose={noop}
        onSaveRecord={noop}
      />
    );
    expect(html).toContain('safe-area-fullscreen');
    expect(html).toContain('min-h-full');
    expect(html).not.toContain('min-h-screen');
  });

  it('QuickActionSheet e UserModal aplicam classes de safe-area no backdrop e no rodapé', () => {
    const sheetHtml = renderToStaticMarkup(
      <QuickActionSheet
        isOpen={true}
        onClose={noop}
        onManualWeight={noop}
        onWeighPet={noop}
        onImportOkok={noop}
      />
    );
    expect(sheetHtml).toContain('safe-area-sheet-backdrop');
    expect(sheetHtml).toContain('env(safe-area-inset-bottom,0px)');

    const userHtml = renderToStaticMarkup(
      <UserModal
        user={mockUser}
        isOpen={true}
        onClose={noop}
        onSelectUser={noop}
        onSave={noop}
      />
    );
    expect(userHtml).toContain('safe-area-modal-backdrop');
    expect(userHtml).toContain('max-h-[min(90dvh,100%)]');
    expect(userHtml).toContain('env(safe-area-inset-bottom)');
  });

  it('modais e sheets restringem altura à caixa segura do backdrop com max-h-[min(...,100%)]', () => {
    const conflictHtml = renderToStaticMarkup(
      <ProfileSyncConflictModal
        conflict={{
          localProfile: mockUser,
          remoteProfile: mockUser,
          remoteProfiles: [mockUser]
        }}
        onResolve={noop}
      />
    );
    expect(conflictHtml).toContain('safe-area-modal-backdrop');
    expect(conflictHtml).toContain('max-h-[min(92dvh,100%)]');
    expect(conflictHtml).toContain('sm:max-h-[min(90dvh,100%)]');

    const recordA = {
      id: 'r1',
      userId: mockUser.id,
      timestamp: '2026-10-01T08:00:00.000Z',
      isStabilized: true,
      metrics: calculateMetrics(64, 510, mockUser, new Date('2026-10-01T08:00:00.000Z'))
    };
    const recordB = {
      id: 'r2',
      userId: mockUser.id,
      timestamp: '2026-10-10T08:00:00.000Z',
      isStabilized: true,
      metrics: calculateMetrics(63.2, 505, mockUser, new Date('2026-10-10T08:00:00.000Z'))
    };
    const comparisonHtml = renderToStaticMarkup(
      <HistoryComparisonModal recordA={recordA} recordB={recordB} user={mockUser} onClose={noop} />
    );
    expect(comparisonHtml).toContain('safe-area-sheet-backdrop');
    expect(comparisonHtml).toContain('max-h-[min(90dvh,100%)]');
  });

  it('BottomNav, BottomBar e telas fullscreen aplicam var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))', () => {
    const bottomNavHtml = renderToStaticMarkup(
      <BottomNav
        activeSection="home"
        onSelectHome={noop}
        onOpenHistory={noop}
        onOpenReport={noop}
        onOpenProfile={noop}
      />
    );
    expect(bottomNavHtml).toContain('pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))]');

    const bottomBarHtml = renderToStaticMarkup(
      <BottomBar onStartWeighing={noop} onOpenMoreActions={noop} />
    );
    expect(bottomBarHtml).toContain('bottom-[calc(4rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))]');

    const importHtml = renderToStaticMarkup(
      <ImportExportView
        user={mockUser}
        recordsCount={0}
        onBack={noop}
        onImportComplete={noop}
      />
    );
    expect(importHtml).toContain('var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))');

    const guideHtml = renderToStaticMarkup(
      <BioimpedanceGuideView user={mockUser} onBack={noop} />
    );
    expect(guideHtml).toContain('var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))');

    const sheetsHtml = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={{ kind: 'unconfigured', pendingCount: 0 }}
        onClose={noop}
        onSyncDataChanged={noop}
      />
    );
    expect(sheetsHtml).toContain('var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px))');
  });
});
