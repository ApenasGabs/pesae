import { describe, it, expect, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ManualWeightModal } from '../ManualWeightModal';
import { QuickActionSheet } from '../QuickActionSheet';
import { UserModal } from '../UserModal';
import { ImportExportView } from '../ImportExportView';
import { BioimpedanceGuideView } from '../BioimpedanceGuideView';
import { SheetsSyncModal } from '../SheetsSyncModal';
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
    expect(userHtml).toContain('env(safe-area-inset-bottom)');
  });

  it('telas fullscreen dentro do #root aplicam padding inferior com env(safe-area-inset-bottom,0px)', () => {
    const importHtml = renderToStaticMarkup(
      <ImportExportView
        user={mockUser}
        recordsCount={0}
        onBack={noop}
        onImportComplete={noop}
      />
    );
    expect(importHtml).toContain('env(safe-area-inset-bottom,0px)');

    const guideHtml = renderToStaticMarkup(
      <BioimpedanceGuideView user={mockUser} onBack={noop} />
    );
    expect(guideHtml).toContain('env(safe-area-inset-bottom,0px)');

    const sheetsHtml = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={{ kind: 'unconfigured', pendingCount: 0 }}
        onClose={noop}
        onSyncDataChanged={noop}
      />
    );
    expect(sheetsHtml).toContain('env(safe-area-inset-bottom,0px)');
  });
});
