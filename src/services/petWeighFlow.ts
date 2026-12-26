import {
  BluetoothReading,
  PetProfile,
  PetWeightRecord,
  WeightUnit
} from '../types';
import { calculatePetTareWeight } from './petStorage';
import { convertWeightFromKg, convertWeightToKg } from './units';

export type PetWeighCaptureTarget = 'combined' | 'owner';
export type PetWeighFieldSource = 'none' | 'prefilled' | 'ble' | 'manual';

export interface PetWeighFormState {
  combinedInput: string;
  ownerInput: string;
  combinedSource: PetWeighFieldSource;
  ownerSource: PetWeighFieldSource;
  captureTarget: PetWeighCaptureTarget;
}

export interface PetWeighCapturedReading {
  step: PetWeighCaptureTarget;
  weightKg: number;
}

export interface PetWeighCalculation {
  valid: boolean;
  petWeightKg: number;
  combinedKg: number;
  ownerKg: number;
  error: string | null;
}

export const parsePetDecimalInput = (raw: string): number | null => {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
};

export const formatPetScaleInput = (weightKg: number, unit: WeightUnit): string => {
  const converted = convertWeightFromKg(weightKg, unit);
  const rounded = Number(converted.toFixed(2));
  const decimals = Math.round(rounded * 100) % 10 !== 0 ? 2 : 1;
  return rounded.toFixed(decimals).replace('.', ',');
};

export const createInitialPetWeighState = (
  defaultOwnerWeightKg: number | undefined,
  weightUnit: WeightUnit
): PetWeighFormState => {
  const hasDefaultOwner =
    typeof defaultOwnerWeightKg === 'number' &&
    Number.isFinite(defaultOwnerWeightKg) &&
    defaultOwnerWeightKg > 0;

  return {
    combinedInput: '',
    ownerInput: hasDefaultOwner
      ? convertWeightFromKg(defaultOwnerWeightKg, weightUnit).toFixed(1).replace('.', ',')
      : '',
    combinedSource: 'none',
    ownerSource: hasDefaultOwner ? 'prefilled' : 'none',
    captureTarget: 'combined'
  };
};

export const calculatePetWeighValues = (
  combinedInput: string,
  ownerInput: string,
  weightUnit: WeightUnit
): PetWeighCalculation => {
  const combinedRaw = parsePetDecimalInput(combinedInput);
  const ownerRaw = parsePetDecimalInput(ownerInput);
  if (combinedRaw === null || ownerRaw === null) {
    return { valid: false, petWeightKg: 0, combinedKg: 0, ownerKg: 0, error: null };
  }

  const combinedKg = convertWeightToKg(combinedRaw, weightUnit);
  const ownerKg = convertWeightToKg(ownerRaw, weightUnit);
  const res = calculatePetTareWeight(combinedKg, ownerKg);

  return {
    valid: res.valid,
    petWeightKg: res.petWeightKg,
    combinedKg: Number(combinedKg.toFixed(2)),
    ownerKg: Number(ownerKg.toFixed(2)),
    error: res.error ?? null
  };
};

export const applyScaleReadingToPetWeighState = (
  state: PetWeighFormState,
  reading: BluetoothReading,
  weightUnit: WeightUnit,
  lastCaptured: PetWeighCapturedReading | null
): { nextState: PetWeighFormState; captured: PetWeighCapturedReading } | null => {
  if (!reading.isStabilized || reading.weightKg <= 0) return null;

  const target = state.captureTarget;
  if (
    lastCaptured &&
    lastCaptured.step === target &&
    Math.abs(lastCaptured.weightKg - reading.weightKg) < 0.01
  ) {
    return null;
  }

  if (target === 'owner') {
    const combinedRaw = parsePetDecimalInput(state.combinedInput);
    if (combinedRaw !== null) {
      const combinedKg = convertWeightToKg(combinedRaw, weightUnit);
      if (Math.abs(combinedKg - reading.weightKg) < 0.05) {
        return null;
      }
    }
    return {
      nextState: {
        ...state,
        ownerInput: formatPetScaleInput(reading.weightKg, weightUnit),
        ownerSource: 'ble'
      },
      captured: { step: 'owner', weightKg: reading.weightKg }
    };
  }

  return {
    nextState: {
      ...state,
      combinedInput: formatPetScaleInput(reading.weightKg, weightUnit),
      combinedSource: 'ble',
      captureTarget: 'owner'
    },
    captured: { step: 'combined', weightKg: reading.weightKg }
  };
};

export const applyCurrentScaleReadingToPetWeighState = (
  state: PetWeighFormState,
  weightKg: number,
  weightUnit: WeightUnit
): { nextState: PetWeighFormState; captured: PetWeighCapturedReading } | null => {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return null;

  const formatted = formatPetScaleInput(weightKg, weightUnit);
  if (state.captureTarget === 'combined') {
    return {
      nextState: {
        ...state,
        combinedInput: formatted,
        combinedSource: 'ble',
        captureTarget: 'owner'
      },
      captured: { step: 'combined', weightKg }
    };
  }

  return {
    nextState: {
      ...state,
      ownerInput: formatted,
      ownerSource: 'ble'
    },
    captured: { step: 'owner', weightKg }
  };
};

export const resolvePetWeighRecordSource = (
  combinedSource: PetWeighFieldSource,
  ownerSource: PetWeighFieldSource
): 'ble' | 'manual' =>
  combinedSource === 'ble' && (ownerSource === 'ble' || ownerSource === 'prefilled')
    ? 'ble'
    : 'manual';

export const buildPetWeightRecord = (params: {
  petId: string;
  combinedInput: string;
  ownerInput: string;
  combinedSource: PetWeighFieldSource;
  ownerSource: PetWeighFieldSource;
  weightUnit: WeightUnit;
  timestamp?: string;
}): PetWeightRecord | null => {
  const calc = calculatePetWeighValues(
    params.combinedInput,
    params.ownerInput,
    params.weightUnit
  );
  if (!calc.valid) return null;

  return {
    id: `pet-rec-${Date.now()}`,
    petId: params.petId,
    timestamp: params.timestamp ?? new Date().toISOString(),
    petWeightKg: calc.petWeightKg,
    combinedWeightKg: calc.combinedKg,
    ownerWeightKg: calc.ownerKg,
    source: resolvePetWeighRecordSource(params.combinedSource, params.ownerSource)
  };
};

export type OpenWeighPetAction =
  | { action: 'open-weigh'; petId: string }
  | { action: 'create-pet-first' };

export const resolveOpenWeighPetTarget = (
  pets: PetProfile[],
  requestedPetId?: string
): OpenWeighPetAction => {
  const resolvedId = requestedPetId ?? pets[0]?.id ?? null;
  if (resolvedId) {
    return { action: 'open-weigh', petId: resolvedId };
  }
  return { action: 'create-pet-first' };
};

export const resolvePostPetCreateAction = (
  pendingWeighAfterCreate: boolean,
  savedPetId: string
): { openWeighPetId: string | null; nextPending: false } => ({
  openWeighPetId: pendingWeighAfterCreate ? savedPetId : null,
  nextPending: false
});
