import React from 'react';
import { PetWeighView } from '../components/PetWeighView';
import { useAppController } from '../context/AppControllerContext';

export const PetWeighPage: React.FC = () => {
  const {
    activePetForWeigh,
    petMeasurements,
    latestRecord,
    settings,
    status,
    reading,
    isPassiveScanSupported,
    errorMessage,
    handleStartPassiveScan,
    handleConnect,
    handleDisconnect,
    handleClosePetWeigh,
    handleSavePetWeight
  } = useAppController();

  if (!activePetForWeigh) return null;

  return (
    <PetWeighView
      pet={activePetForWeigh}
      previousRecord={
        petMeasurements.find((r) => r.petId === activePetForWeigh.id) ?? null
      }
      defaultOwnerWeightKg={latestRecord?.metrics.weightKg}
      weightUnit={settings.weightUnit}
      status={status}
      reading={reading}
      errorMessage={errorMessage}
      onConnectScale={() => {
        if (isPassiveScanSupported) {
          void handleStartPassiveScan();
        } else {
          void handleConnect();
        }
      }}
      onDisconnectScale={handleDisconnect}
      onBack={handleClosePetWeigh}
      onSavePetWeight={(record, options) => {
        handleSavePetWeight(record, options);
        handleClosePetWeigh();
      }}
    />
  );
};
