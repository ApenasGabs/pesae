import React from 'react';
import { PetProfile, PetWeightRecord, WeightUnit } from '../types';
import {
  getNextReminderDate,
  getPetWeightDelta
} from '../services/petStorage';
import { formatWeightPtBr } from '../services/units';
import { ChevronRight, PawPrint, Plus, Scale } from 'lucide-react';

interface PetsSectionProps {
  pets: PetProfile[];
  petMeasurements: PetWeightRecord[];
  privacyMode: boolean;
  weightUnit: WeightUnit;
  onAddPet: () => void;
  onEditPet: (pet: PetProfile) => void;
  onWeighPet: (petId?: string) => void;
  onSelectPet?: (pet: PetProfile) => void;
  onDeletePetMeasurement?: (recordId: string) => void;
}

export const PetsSection: React.FC<PetsSectionProps> = ({
  pets,
  petMeasurements,
  privacyMode,
  weightUnit,
  onAddPet,
  onEditPet,
  onWeighPet,
  onSelectPet
}) => {
  return (
    <section
      data-testid="pets-section"
      aria-label="Pets"
      className="space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-2xl font-bold text-text-primary">Pets</h2>
        <button
          type="button"
          data-testid="pets-add-btn"
          onClick={onAddPet}
          className="min-h-[44px] px-2 inline-flex items-center text-sm font-semibold text-brand dark:text-text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-xl"
        >
          Adicionar pet
        </button>
      </div>

      {pets.length === 0 ? (
        <div
          data-testid="pets-empty-state"
          className="p-5 rounded-[14px] bg-surface glass-surface border border-border text-center space-y-3"
        >
          <p className="text-sm text-text-secondary max-w-md mx-auto">
            Acompanhe o peso do seu cão ou gato usando a sua própria balança por pesagem com tara.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onAddPet}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-surface border border-border text-sm font-semibold text-text-primary hover:bg-bg-app transition-colors"
            >
              <Plus className="w-4 h-4" strokeWidth={2} /> Cadastrar Pet
            </button>
            <button
              type="button"
              onClick={() => onWeighPet()}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-tint text-sm font-semibold text-text-primary hover:opacity-90 transition-opacity"
            >
              <Scale className="w-4 h-4" strokeWidth={2} /> Pesar um pet
            </button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-border">
          {pets.map((pet) => {
            const records = petMeasurements.filter((r) => r.petId === pet.id);
            const latest = records[0] ?? null;
            const delta = getPetWeightDelta(records);
            const nextDate = pet.reminder?.enabled
              ? getNextReminderDate(pet.reminder)
              : null;

            const weightPart = latest
              ? formatWeightPtBr(latest.petWeightKg, weightUnit, { decimals: 1, privacyMode })
              : `-- ${weightUnit}`;
            const deltaPart =
              delta !== null && !privacyMode
                ? ` · ${formatWeightPtBr(delta, weightUnit, { decimals: 1, signed: true })}`
                : '';
            const goalPart =
              pet.targetWeightKg !== undefined
                ? ` · meta ${formatWeightPtBr(pet.targetWeightKg, weightUnit, {
                    decimals: 1,
                    privacyMode
                  })}`
                : '';

            return (
              <div
                key={pet.id}
                data-testid={`pet-card-${pet.id}`}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button')) return;
                  onSelectPet?.(pet);
                }}
                className="py-3.5 flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onSelectPet?.(pet)}
                    data-testid={`pet-detail-trigger-${pet.id}`}
                    aria-label={`Ver gráfico e histórico de ${pet.name}`}
                    className="w-full min-h-[44px] flex items-center gap-3 text-left rounded-xl py-0.5 hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <div className="w-10 h-10 rounded-xl bg-warning-tint text-warning flex items-center justify-center shrink-0">
                      <PawPrint className="w-5 h-5" strokeWidth={2} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-base font-semibold text-text-primary truncate">
                          {pet.name}
                        </p>
                        <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand dark:text-text-primary shrink-0">
                          Ver gráfico
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                      </div>
                      <p className="text-sm font-medium text-text-secondary truncate">
                        {weightPart}
                        {deltaPart}
                        {goalPart}
                      </p>
                      {nextDate && (
                        <p className="text-xs font-medium text-text-muted">
                          Próxima pesagem{' '}
                          {nextDate.toLocaleDateString('pt-BR', {
                            day: '2-digit',
                            month: '2-digit'
                          })}
                        </p>
                      )}
                    </div>
                  </button>
                  {!nextDate && (
                    <p className="pl-[52px] text-xs font-medium text-text-muted flex flex-wrap items-center gap-1">
                      <span>Sem lembrete ·</span>
                      <button
                        type="button"
                        onClick={() => onEditPet(pet)}
                        aria-label={`Criar lembrete de ${pet.name}`}
                        className="min-h-[44px] inline-flex items-center text-sm font-semibold text-brand dark:text-text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded"
                      >
                        Criar lembrete
                      </button>
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onWeighPet(pet.id)}
                  aria-label={`Pesar ${pet.name}`}
                  className="min-w-[84px] min-h-[44px] px-3 rounded-[14px] bg-brand-tint text-text-primary text-sm font-semibold shrink-0 hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  Pesar
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
