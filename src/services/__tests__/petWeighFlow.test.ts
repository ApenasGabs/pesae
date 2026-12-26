import { describe, it, expect } from 'vitest';
import {
  applyCurrentScaleReadingToPetWeighState,
  applyScaleReadingToPetWeighState,
  buildPetWeightRecord,
  calculatePetWeighValues,
  createInitialPetWeighState,
  resolveOpenWeighPetTarget,
  resolvePetWeighRecordSource,
  resolvePostPetCreateAction
} from '../petWeighFlow';
import { DEFAULT_PET_REMINDER } from '../petStorage';
import { PetProfile } from '../../types';

const samplePet: PetProfile = {
  id: 'pet-thor',
  name: 'Thor',
  species: 'dog',
  reminder: { ...DEFAULT_PET_REMINDER },
  createdAt: '2026-12-01T00:00:00.000Z'
};

describe('petWeighFlow — fluxo unificado de pesagem de pet', () => {
  it('pré-preenche o último peso do usuário no Passo 2 quando disponível', () => {
    const state = createInitialPetWeighState(74.2, 'kg');
    expect(state.combinedInput).toBe('');
    expect(state.ownerInput).toBe('74,2');
    expect(state.combinedSource).toBe('none');
    expect(state.ownerSource).toBe('prefilled');
    expect(state.captureTarget).toBe('combined');
  });

  it('captura automaticamente o peso estabilizado da balança para o Passo 1 e avança para o Passo 2', () => {
    const initial = createInitialPetWeighState(74.2, 'kg');

    // Leitura não estabilizada não deve preencher
    const unstable = applyScaleReadingToPetWeighState(
      initial,
      { weightKg: 82.1, isStabilized: false },
      'kg',
      null
    );
    expect(unstable).toBeNull();

    // Leitura estabilizada no Passo 1 preenche Passo 1 e aponta para Passo 2
    const step1 = applyScaleReadingToPetWeighState(
      initial,
      { weightKg: 82.65, isStabilized: true },
      'kg',
      null
    );
    expect(step1).not.toBeNull();
    expect(step1!.nextState.combinedInput).toBe('82,65');
    expect(step1!.nextState.combinedSource).toBe('ble');
    expect(step1!.nextState.captureTarget).toBe('owner');
    expect(step1!.nextState.ownerInput).toBe('74,2');
    expect(step1!.nextState.ownerSource).toBe('prefilled');

    // Leitura residual idêntica ao Passo 1 não sobrescreve o Passo 2
    const residual = applyScaleReadingToPetWeighState(
      step1!.nextState,
      { weightKg: 82.65, isStabilized: true },
      'kg',
      step1!.captured
    );
    expect(residual).toBeNull();

    // Nova leitura estabilizada sem o pet atualiza o Passo 2 com source ble
    const step2 = applyScaleReadingToPetWeighState(
      step1!.nextState,
      { weightKg: 74.0, isStabilized: true },
      'kg',
      step1!.captured
    );
    expect(step2).not.toBeNull();
    expect(step2!.nextState.ownerInput).toBe('74,0');
    expect(step2!.nextState.ownerSource).toBe('ble');

    const record = buildPetWeightRecord({
      petId: samplePet.id,
      ...step2!.nextState,
      weightUnit: 'kg',
      timestamp: '2026-12-26T12:00:00.000Z'
    });
    expect(record).not.toBeNull();
    expect(record!.petWeightKg).toBe(8.65);
    expect(record!.combinedWeightKg).toBe(82.65);
    expect(record!.ownerWeightKg).toBe(74);
    expect(record!.source).toBe('ble');
  });

  it('mantém source "ble" quando Passo 1 vem da balança e Passo 2 usa último peso pré-preenchido', () => {
    const initial = createInitialPetWeighState(74.2, 'kg');
    const step1 = applyScaleReadingToPetWeighState(
      initial,
      { weightKg: 102.6, isStabilized: true },
      'kg',
      null
    );
    expect(step1).not.toBeNull();

    const record = buildPetWeightRecord({
      petId: samplePet.id,
      ...step1!.nextState,
      weightUnit: 'kg'
    });
    expect(record).not.toBeNull();
    expect(record!.petWeightKg).toBe(28.4);
    expect(record!.source).toBe('ble');
  });

  it('permite entrada manual como fallback e salva com source "manual"', () => {
    expect(resolvePetWeighRecordSource('manual', 'manual')).toBe('manual');
    expect(resolvePetWeighRecordSource('manual', 'prefilled')).toBe('manual');
    expect(resolvePetWeighRecordSource('ble', 'manual')).toBe('manual');

    const record = buildPetWeightRecord({
      petId: samplePet.id,
      combinedInput: '80,4',
      ownerInput: '72,0',
      combinedSource: 'manual',
      ownerSource: 'manual',
      weightUnit: 'kg',
      timestamp: '2026-12-26T12:00:00.000Z'
    });

    expect(record).not.toBeNull();
    expect(record!.petWeightKg).toBe(8.4);
    expect(record!.source).toBe('manual');
  });

  it('aplica leitura manual do visor no passo selecionado e valida cálculo em lb', () => {
    const initial = createInitialPetWeighState(undefined, 'lb');
    const applied1 = applyCurrentScaleReadingToPetWeighState(initial, 80, 'lb');
    expect(applied1).not.toBeNull();
    expect(applied1!.nextState.combinedSource).toBe('ble');
    expect(applied1!.nextState.captureTarget).toBe('owner');

    const applied2 = applyCurrentScaleReadingToPetWeighState(
      applied1!.nextState,
      70,
      'lb'
    );
    expect(applied2).not.toBeNull();
    expect(applied2!.nextState.ownerSource).toBe('ble');

    const calc = calculatePetWeighValues(
      applied2!.nextState.combinedInput,
      applied2!.nextState.ownerInput,
      'lb'
    );
    expect(calc.valid).toBe(true);
    expect(calc.petWeightKg).toBeCloseTo(10, 1);

    const invalidCalc = calculatePetWeighValues('70,0', '75,0', 'kg');
    expect(invalidCalc.valid).toBe(false);
    expect(invalidCalc.error).toBeTruthy();
  });

  it('abre cadastro de pet quando não há pets e segue direto para PetWeighView após criar', () => {
    expect(resolveOpenWeighPetTarget([])).toEqual({ action: 'create-pet-first' });
    expect(resolveOpenWeighPetTarget([samplePet])).toEqual({
      action: 'open-weigh',
      petId: 'pet-thor'
    });
    expect(resolveOpenWeighPetTarget([samplePet], 'pet-custom')).toEqual({
      action: 'open-weigh',
      petId: 'pet-custom'
    });

    expect(resolvePostPetCreateAction(true, 'pet-luna')).toEqual({
      openWeighPetId: 'pet-luna',
      nextPending: false
    });
    expect(resolvePostPetCreateAction(false, 'pet-luna')).toEqual({
      openWeighPetId: null,
      nextPending: false
    });
  });
});
