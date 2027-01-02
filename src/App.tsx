import React, { useEffect } from 'react';
import { AppProvider, useAppController } from './context/AppControllerContext';
import { AppModals } from './components/AppModals';
import { BottomNav } from './components/BottomNav';
import { AppRoutes, isFullscreenRoute, resolveActiveRoute } from './routes';
import { NativeOAuthBridgeView } from './components/NativeOAuthBridgeView';
import { ProfileSyncConflictModal } from './components/ProfileSyncConflictModal';
import { isNativeCapacitor, isNativeOAuthBridgeRequest } from './services/googleOAuth';

const AppShell: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    setProfileSubView,
    selectedRecord,
    setSelectedRecordId,
    weighingFlow,
    activePetForWeigh,
    isFocusedFlow,
    isImportExportOpen,
    isBioimpedanceGuideOpen,
    isSyncModalOpen,
    settings,
    pendingProfileConflict,
    resolveProfileConflict
  } = useAppController();

  const activeRoute = resolveActiveRoute({
    activeTab,
    hasSelectedRecord: Boolean(selectedRecord),
    weighingStage: weighingFlow.stage,
    hasActivePetWeigh: Boolean(activePetForWeigh),
    isImportExportOpen,
    isBioimpedanceGuideOpen,
    isSyncModalOpen
  });

  useEffect(() => {
    if (isFullscreenRoute(activeRoute) && typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo(0, 0);
    }
  }, [activeRoute]);

  return (
    <>
      {isFullscreenRoute(activeRoute) ? (
        <AppRoutes route={activeRoute} />
      ) : (
        <div
          className={`min-h-screen overflow-x-clip bg-bg-app text-text-primary flex flex-col justify-between ${
            isFocusedFlow
              ? 'pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))]'
              : 'pb-[calc(6rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))]'
          } selection:bg-brand selection:text-on-brand transition-colors duration-200`}
        >
          <AppRoutes route={activeRoute} />

          <AppModals />

          {!isFocusedFlow && (
            <BottomNav
              activeSection={
                activeTab === 'profile'
                  ? 'profile'
                  : activeTab === 'report'
                    ? 'report'
                    : activeTab === 'history' || Boolean(selectedRecord)
                      ? 'history'
                      : 'home'
              }
              onSelectHome={() => {
                setSelectedRecordId(null);
                setProfileSubView('main');
                setActiveTab('measure');
              }}
              onOpenHistory={() => {
                setSelectedRecordId(null);
                setProfileSubView('main');
                setActiveTab('history');
              }}
              onOpenReport={() => {
                setSelectedRecordId(null);
                setProfileSubView('main');
                setActiveTab('report');
              }}
              onOpenProfile={() => {
                setSelectedRecordId(null);
                setProfileSubView('main');
                setActiveTab('profile');
              }}
            />
          )}
        </div>
      )}

      <ProfileSyncConflictModal
        conflict={pendingProfileConflict}
        weightUnit={settings.weightUnit}
        heightUnit={settings.heightUnit}
        onResolve={resolveProfileConflict}
      />
    </>
  );
};

export const App: React.FC = () => {
  if (!isNativeCapacitor() && isNativeOAuthBridgeRequest()) {
    return <NativeOAuthBridgeView />;
  }

  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
};

export default App;
