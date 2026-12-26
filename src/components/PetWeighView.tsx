import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bluetooth, CheckCircle2, Radio } from 'lucide-react';
import {
  BluetoothReading,
  BluetoothStatus,
  PetProfile,
  PetWeightRecord,
  WeightUnit
} from '../types';
import {
  applyCurrentScaleReadingToPetWeighState,
  applyScaleReadingToPetWeighState,
  buildPetWeightRecord,
  calculatePetWeighValues,
  createInitialPetWeighState,
  formatPetScaleInput,
  PetWeighCapturedReading,
  PetWeighFormState
} from '../services/petWeighFlow';
import { formatWeight, formatWeightValue } from '../services/units';
import { BackButton } from './BackButton';

export interface PetWeighViewProps {
  pet: PetProfile;
  previousRecord: PetWeightRecord | null;
  defaultOwnerWeightKg?: number;
  weightUnit: WeightUnit;
  status?: BluetoothStatus;
  reading?: BluetoothReading;
  errorMessage?: string | null;
  onConnectScale?: () => void;
  onDisconnectScale?: () => void;
  onBack: () => void;
  onSavePetWeight: (
    record: PetWeightRecord,
    options: { alsoSaveOwnerWeight: boolean }
  ) => void;
}

const EMPTY_READING: BluetoothReading = { weightKg: 0, isStabilized: false };

export const PetWeighView: React.FC<PetWeighViewProps> = ({
  pet,
  previousRecord,
  defaultOwnerWeightKg,
  weightUnit,
  status = 'disconnected',
  reading = EMPTY_READING,
  errorMessage = null,
  onConnectScale,
  onDisconnectScale,
  onBack,
  onSavePetWeight
}) => {
  const [formState, setFormState] = useState<PetWeighFormState>(() =>
    createInitialPetWeighState(defaultOwnerWeightKg, weightUnit)
  );

  // Memoriza leitura já estabilizada antes da abertura para não pré-preencher o Passo 1
  const lastCapturedRef = useRef<PetWeighCapturedReading | null>(
    reading.isStabilized && reading.weightKg > 0
      ? { step: 'combined', weightKg: reading.weightKg }
      : null
  );

  const prevPetIdRef = useRef(pet.id);
  useEffect(() => {
    if (prevPetIdRef.current !== pet.id) {
      prevPetIdRef.current = pet.id;
      setFormState(createInitialPetWeighState(defaultOwnerWeightKg, weightUnit));
      lastCapturedRef.current =
        reading.isStabilized && reading.weightKg > 0
          ? { step: 'combined', weightKg: reading.weightKg }
          : null;
    }
  }, [pet.id, defaultOwnerWeightKg, weightUnit, reading.isStabilized, reading.weightKg]);

  useEffect(() => {
    if (!reading.isStabilized || reading.weightKg <= 0) return;

    setFormState((prev) => {
      const applied = applyScaleReadingToPetWeighState(
        prev,
        reading,
        weightUnit,
        lastCapturedRef.current
      );
      if (!applied) return prev;
      lastCapturedRef.current = applied.captured;
      return applied.nextState;
    });
  }, [reading, weightUnit]);

  const calculation = useMemo(
    () =>
      calculatePetWeighValues(
        formState.combinedInput,
        formState.ownerInput,
        weightUnit
      ),
    [formState.combinedInput, formState.ownerInput, weightUnit]
  );

  const formattedPetWeight = calculation.valid
    ? formatWeightValue(calculation.petWeightKg, weightUnit, 1).replace('.', ',')
    : '--,-';

  const deltaKg =
    calculation.valid && previousRecord
      ? Number((calculation.petWeightKg - previousRecord.petWeightKg).toFixed(1))
      : null;

  const isSearching = status === 'scanning' || status === 'connecting';
  const isScaleActive =
    status === 'connected' ||
    status === 'measuring' ||
    status === 'stabilized';
  const isScaleListening = isSearching || isScaleActive;
  const hasScaleError = status === 'error' || Boolean(errorMessage);

  const handleUseCurrentReading = () => {
    if (reading.weightKg <= 0) return;
    setFormState((prev) => {
      const applied = applyCurrentScaleReadingToPetWeighState(
        prev,
        reading.weightKg,
        weightUnit
      );
      if (!applied) return prev;
      lastCapturedRef.current = applied.captured;
      return applied.nextState;
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const record = buildPetWeightRecord({
      petId: pet.id,
      combinedInput: formState.combinedInput,
      ownerInput: formState.ownerInput,
      combinedSource: formState.combinedSource,
      ownerSource: formState.ownerSource,
      weightUnit
    });
    if (!record) return;

    onSavePetWeight(record, { alsoSaveOwnerWeight: false });
  };

  return (
    <form
      onSubmit={handleSave}
      data-testid="pet-weigh-view"
      className="min-h-[calc(100vh-2rem)] flex flex-col justify-between py-2 animate-fade-in"
    >
      <div className="space-y-5">
        {/* Header */}
        <div className="space-y-2">
          <div className="flex items-center gap-3">
            <BackButton
              onClick={onBack}
              ariaLabel="Voltar para Pets"
              testId="pet-weigh-back"
            />
            <h1 className="text-2xl font-bold text-text-primary tracking-tight">
              Pesar {pet.name}
            </h1>
          </div>

          <p className="text-sm font-medium text-text-secondary leading-relaxed">
            Pegue {pet.name} no colo e suba na balança. Depois suba sem o pet
            (ou use seu último peso) que o app calcula a diferença.
          </p>
        </div>

        {/* Barra de conexão e leitura automática da balança */}
        <section
          aria-label="Conexão com a balança"
          data-testid="pet-weigh-scale-card"
          className="p-3.5 rounded-xl bg-surface glass-surface border border-border space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {isScaleListening ? (
                <Radio
                  className="w-4 h-4 text-brand dark:text-text-primary animate-pulse motion-reduce:animate-none shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <Bluetooth
                  className="w-4 h-4 text-text-muted shrink-0"
                  aria-hidden="true"
                />
              )}
              <span className="text-sm font-semibold text-text-primary truncate">
                {status === 'scanning'
                  ? 'Procurando balança...'
                  : status === 'connecting'
                    ? 'Conectando à balança...'
                    : isScaleActive
                      ? 'Balança conectada'
                      : 'Balança desconectada'}
              </span>

              {isScaleActive && reading.isStabilized && reading.weightKg > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-success/15 text-success">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Estabilizado
                </span>
              )}
            </div>

            {isScaleActive && reading.weightKg > 0 && (
              <span
                data-testid="pet-weigh-live-reading"
                className="text-base font-bold text-text-primary tabular-nums"
              >
                {formatPetScaleInput(reading.weightKg, weightUnit)} {weightUnit}
              </span>
            )}
          </div>

          {isScaleListening && reading.weightKg <= 0 && (
            <p className="text-xs font-medium text-text-secondary">
              {formState.captureTarget === 'combined'
                ? `Suba na balança com ${pet.name} no colo para capturar o Passo 1.`
                : 'Suba na balança sem o pet para capturar o Passo 2.'}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {!isScaleListening && onConnectScale && (
              <button
                type="button"
                onClick={onConnectScale}
                data-testid="pet-weigh-connect-scale"
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-brand-tint text-brand dark:text-text-primary text-xs font-semibold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <Bluetooth className="w-4 h-4" aria-hidden="true" />
                Conectar balança
              </button>
            )}

            {isScaleActive && reading.weightKg > 0 && (
              <button
                type="button"
                onClick={handleUseCurrentReading}
                data-testid="pet-weigh-use-reading"
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-brand-tint text-brand dark:text-text-primary text-xs font-semibold hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                Usar no Passo {formState.captureTarget === 'combined' ? '1' : '2'}
              </button>
            )}

            {isScaleListening && onDisconnectScale && (
              <button
                type="button"
                onClick={onDisconnectScale}
                data-testid="pet-weigh-disconnect-scale"
                className="min-h-[44px] inline-flex items-center px-3 rounded-xl bg-bg-app border border-border text-text-secondary hover:text-text-primary text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                Desconectar
              </button>
            )}
          </div>

          {hasScaleError && (
            <p
              role="alert"
              data-testid="pet-weigh-scale-error"
              className="text-xs font-medium text-danger"
            >
              Não foi possível conectar à balança. Tente novamente ou digite os pesos manualmente.
            </p>
          )}
        </section>

        {/* Campo 1 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 min-h-[28px]">
            <label
              htmlFor="pet-weigh-combined"
              className="block text-sm font-semibold text-text-secondary"
            >
              1. Peso com o pet no colo
            </label>
            {formState.combinedSource === 'ble' ? (
              <span
                data-testid="pet-weigh-combined-source-badge"
                className="text-xs font-semibold text-success"
              >
                Lido da balança
              </span>
            ) : isScaleListening && formState.captureTarget === 'combined' ? (
              <span className="text-xs font-medium text-brand dark:text-text-primary">
                Aguardando balança
              </span>
            ) : isScaleListening ? (
              <button
                type="button"
                onClick={() =>
                  setFormState((prev) => ({ ...prev, captureTarget: 'combined' }))
                }
                data-testid="pet-weigh-target-combined"
                className="min-h-[44px] px-2 inline-flex items-center text-xs font-semibold text-brand dark:text-text-primary hover:underline rounded-lg"
              >
                Ler da balança
              </button>
            ) : null}
          </div>
          <div className="min-h-[64px] px-4 rounded-xl bg-surface border border-border flex items-center justify-between gap-2 focus-within:ring-2 focus-within:ring-brand">
            <input
              id="pet-weigh-combined"
              type="text"
              inputMode="decimal"
              placeholder="0,0"
              value={formState.combinedInput}
              onChange={(e) => {
                const value = e.target.value;
                setFormState((prev) => ({
                  ...prev,
                  combinedInput: value,
                  combinedSource: value.trim() ? 'manual' : 'none'
                }));
              }}
              data-testid="pet-weigh-combined-input"
              className="w-full bg-transparent text-[28px] font-bold text-text-primary placeholder:text-text-muted focus:outline-none tabular-nums"
            />
            <span className="text-base font-medium text-text-muted shrink-0">
              {weightUnit}
            </span>
          </div>
        </div>

        {/* Campo 2 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 min-h-[28px]">
            <label
              htmlFor="pet-weigh-owner"
              className="block text-sm font-semibold text-text-secondary"
            >
              2. Seu peso sem o pet
            </label>
            {formState.ownerSource === 'ble' ? (
              <span
                data-testid="pet-weigh-owner-source-badge"
                className="text-xs font-semibold text-success"
              >
                Lido da balança
              </span>
            ) : isScaleListening && formState.captureTarget === 'owner' ? (
              <span className="text-xs font-medium text-brand dark:text-text-primary">
                Aguardando balança
              </span>
            ) : isScaleListening ? (
              <button
                type="button"
                onClick={() =>
                  setFormState((prev) => ({ ...prev, captureTarget: 'owner' }))
                }
                data-testid="pet-weigh-target-owner"
                className="min-h-[44px] px-2 inline-flex items-center text-xs font-semibold text-brand dark:text-text-primary hover:underline rounded-lg"
              >
                Ler da balança
              </button>
            ) : formState.ownerSource === 'prefilled' ? (
              <span className="text-xs font-medium text-text-muted">
                Último peso
              </span>
            ) : null}
          </div>
          <div className="min-h-[64px] px-4 rounded-xl bg-surface border border-border flex items-center justify-between gap-2 focus-within:ring-2 focus-within:ring-brand">
            <input
              id="pet-weigh-owner"
              type="text"
              inputMode="decimal"
              placeholder="0,0"
              value={formState.ownerInput}
              onChange={(e) => {
                const value = e.target.value;
                setFormState((prev) => ({
                  ...prev,
                  ownerInput: value,
                  ownerSource: value.trim() ? 'manual' : 'none'
                }));
              }}
              data-testid="pet-weigh-owner-input"
              className="w-full bg-transparent text-[28px] font-bold text-text-primary placeholder:text-text-muted focus:outline-none tabular-nums"
            />
            <span className="text-base font-medium text-text-muted shrink-0">
              {weightUnit}
            </span>
          </div>
        </div>

        {/* Card de resultado */}
        <section
          aria-live="polite"
          data-testid="pet-weigh-result-card"
          className="p-4 rounded-xl bg-surface glass-surface border border-border flex items-end justify-between gap-4"
        >
          <div className="space-y-1">
            <p className="text-sm font-medium text-text-muted">
              Peso do {pet.name}
            </p>
            <div className="flex items-baseline gap-1.5">
              <span
                data-testid="pet-weigh-calculated-value"
                className="font-display text-[56px] leading-none font-extrabold text-text-primary tabular-nums"
              >
                {formattedPetWeight}
              </span>
              <span className="font-display text-2xl font-bold text-text-secondary">
                {weightUnit}
              </span>
            </div>
          </div>

          {deltaKg !== null && (
            <div className="text-right pb-1 shrink-0">
              <p
                className={`text-xl font-bold tabular-nums ${
                  deltaKg <= 0 ? 'text-success' : 'text-warning'
                }`}
              >
                {formatWeight(deltaKg, weightUnit, {
                  decimals: 1,
                  signed: true
                }).replace('.', ',')}
              </p>
              <p className="text-xs font-medium text-text-muted">
                desde a última
              </p>
            </div>
          )}
        </section>

        {calculation.error && (
          <p role="alert" className="text-xs font-medium text-danger">
            {calculation.error}
          </p>
        )}
      </div>

      {/* Salvar peso do pet */}
      <div className="pt-6 pb-2">
        <button
          type="submit"
          disabled={!calculation.valid}
          data-testid="pet-weigh-save-button"
          className="w-full min-h-[52px] rounded-xl bg-brand text-on-brand text-base font-semibold hover:opacity-95 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          Salvar peso do {pet.name}
        </button>
      </div>
    </form>
  );
};
