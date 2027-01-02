import React from 'react';
import { UserModal } from './UserModal';
import { TrendChartModal } from './TrendChartModal';
import { QuickActionSheet } from './QuickActionSheet';
import { PetProfileModal } from './PetProfileModal';
import { PetDetailModal } from './PetDetailModal';
import { ManualWeightModal } from './ManualWeightModal';
import { HabitQuickLogModal } from './HabitQuickLogModal';
import { StorageService } from '../services/storage';
import { useAppController } from '../context/AppControllerContext';

export const AppModals: React.FC = () => {
  const {
    user,
    records,
    settings,
    privacyMode,
    latestRecord,
    fastingSessions,
    isUserModalOpen,
    setIsUserModalOpen,
    userModalCreateNew,
    setUserModalCreateNew,
    setUsers,
    isTrendChartOpen,
    setIsTrendChartOpen,
    isActionSheetOpen,
    setIsActionSheetOpen,
    isManualWeightOpen,
    setIsManualWeightOpen,
    isPetProfileModalOpen,
    setIsPetProfileModalOpen,
    editingPet,
    setEditingPet,
    selectedPetForDetail,
    setSelectedPetDetailId,
    petMeasurements,
    activeHabitType,
    setActiveHabitType,
    activeMealType,
    setIsImportExportOpen,
    handleSelectUser,
    handleSaveUser,
    handleOpenWeighPet,
    handleSavePet,
    handleDeletePet,
    handleDeletePetMeasurement,
    clearPendingPetWeighAfterCreate,
    handleSaveManualRecord,
    handleSaveHabitLog,
    handleStartFasting,
    handleStopFasting
  } = useAppController();

  return (
    <>
      <UserModal
        user={user}
        isOpen={isUserModalOpen}
        initialCreateNew={userModalCreateNew}
        weightUnit={settings.weightUnit}
        heightUnit={settings.heightUnit}
        onClose={() => {
          setIsUserModalOpen(false);
          setUserModalCreateNew(false);
        }}
        onSelectUser={handleSelectUser}
        onSave={handleSaveUser}
        onUsersChanged={() => setUsers(StorageService.getUsers())}
      />

      <TrendChartModal
        isOpen={isTrendChartOpen}
        records={records}
        privacyMode={privacyMode}
        weightUnit={settings.weightUnit}
        defaultPeriod={settings.defaultChartPeriod}
        onClose={() => setIsTrendChartOpen(false)}
      />

      <QuickActionSheet
        isOpen={isActionSheetOpen}
        onClose={() => setIsActionSheetOpen(false)}
        onManualWeight={() => setIsManualWeightOpen(true)}
        onWeighPet={() => handleOpenWeighPet()}
        onImportOkok={() => setIsImportExportOpen(true)}
      />

      <PetProfileModal
        isOpen={isPetProfileModalOpen}
        pet={editingPet}
        weightUnit={settings.weightUnit}
        onClose={() => {
          setIsPetProfileModalOpen(false);
          setEditingPet(null);
          clearPendingPetWeighAfterCreate();
        }}
        onSave={handleSavePet}
        onDelete={handleDeletePet}
      />

      <PetDetailModal
        isOpen={Boolean(selectedPetForDetail)}
        pet={selectedPetForDetail}
        records={petMeasurements}
        privacyMode={privacyMode}
        weightUnit={settings.weightUnit}
        defaultPeriod={settings.defaultChartPeriod}
        onClose={() => setSelectedPetDetailId(null)}
        onWeighPet={(petId) => handleOpenWeighPet(petId)}
        onEditPet={(pet) => {
          setEditingPet(pet);
          setIsPetProfileModalOpen(true);
        }}
        onDeleteMeasurement={handleDeletePetMeasurement}
      />

      <ManualWeightModal
        isOpen={isManualWeightOpen}
        user={user}
        defaultWeightKg={latestRecord?.metrics.weightKg ?? user.targetWeightKg}
        weightUnit={settings.weightUnit}
        onClose={() => setIsManualWeightOpen(false)}
        onSaveRecord={handleSaveManualRecord}
      />

      <HabitQuickLogModal
        habitType={activeHabitType}
        initialMealType={activeMealType}
        userId={user.id}
        heightUnit={settings.heightUnit}
        activeFast={fastingSessions.find((s) => s.status === 'active') ?? null}
        onClose={() => setActiveHabitType(null)}
        onSaveHabit={handleSaveHabitLog}
        onStartFasting={handleStartFasting}
        onStopFasting={handleStopFasting}
      />
    </>
  );
};
