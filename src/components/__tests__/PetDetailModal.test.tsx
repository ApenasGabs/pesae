import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PetDetailModal } from '../PetDetailModal';
import { PetProfile, PetWeightRecord } from '../../types';

const noop = () => {};

const now = new Date();
const daysAgo = (days: number): string =>
  new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

const thor: PetProfile = {
  id: 'pet-thor',
  name: 'Thor',
  species: 'dog',
  breed: 'Golden Retriever',
  targetWeightKg: 24.0,
  avatarEmoji: '🐶',
  reminder: {
    enabled: true,
    frequency: 'monthly',
    dayOfMonth: 5,
    time: '09:00'
  },
  createdAt: daysAgo(120)
};

const thorRecords: PetWeightRecord[] = [
  {
    id: 'pr-3',
    petId: 'pet-thor',
    timestamp: daysAgo(0),
    petWeightKg: 24.6,
    combinedWeightKg: 91.2,
    ownerWeightKg: 66.6,
    source: 'ble'
  },
  {
    id: 'pr-2',
    petId: 'pet-thor',
    timestamp: daysAgo(14),
    petWeightKg: 24.8,
    combinedWeightKg: 0,
    ownerWeightKg: 0,
    source: 'manual'
  },
  {
    id: 'pr-1',
    petId: 'pet-thor',
    timestamp: daysAgo(40),
    petWeightKg: 25.0,
    combinedWeightKg: 91.6,
    ownerWeightKg: 66.6,
    source: 'ble'
  }
];

describe('PetDetailModal', () => {
  it('renderiza detalhe do pet com filtros, gráfico SVG, linha de meta, 4 KPIs, histórico e ações', () => {
    const html = renderToStaticMarkup(
      <PetDetailModal
        isOpen={true}
        pet={thor}
        records={thorRecords}
        privacyMode={false}
        weightUnit="kg"
        defaultPeriod="90d"
        onClose={noop}
        onWeighPet={noop}
        onEditPet={noop}
        onDeleteMeasurement={noop}
      />
    );

    expect(html).toContain('data-testid="pet-detail-modal"');
    expect(html).toContain('Thor');
    expect(html).toContain('Cão · Golden Retriever · Meta 24,0 kg');
    expect(html).toContain('7d');
    expect(html).toContain('30d');
    expect(html).toContain('3 meses');
    expect(html).toContain('1 ano');
    expect(html).toContain('Tudo');
    expect(html).toContain('Data');
    expect(html).toContain('Curva de peso · 3 pesagens');
    expect(html).toContain('data-testid="pet-chart-target-line"');
    expect(html).toContain('data-testid="pet-chart-point-0"');
    expect(html).toContain('Atual');
    expect(html).toContain('Variação');
    expect(html).toContain('Mínimo');
    expect(html).toContain('Máximo');
    expect(html).toContain('24,6 kg');
    expect(html).toContain('-0,4 kg');
    expect(html).toContain('25,0 kg');
    expect(html).toContain('Histórico de pesagens');
    expect(html).toContain('3 registros');
    expect(html).toContain('BLE');
    expect(html).toContain('Colo 91,2 kg');
    expect(html).toContain('Você 66,6 kg');
    expect(html).toContain('Manual');
    expect(html).toContain('Lançamento manual');
    expect(html).toContain('data-testid="pet-record-delete-pr-3"');
    expect(html).toContain('Editar / Lembrete');
    expect(html).toContain('Pesar Thor');

    // Higiene de tokens, contraste e safe-area
    expect(html).toContain('bg-surface glass-surface');
    expect(html).toContain('bg-scrim/50 dark:bg-scrim/65');
    expect(html).toContain('max-h-[min(90dvh,100%)]');
    expect(html).toContain('min-h-[44px]');
    expect(html).not.toContain('bg-slate-900');
    expect(html).not.toContain('bg-white');
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}/);
  });

  it('exibe estado vazio amigável quando há menos de 2 pesagens', () => {
    const html = renderToStaticMarkup(
      <PetDetailModal
        isOpen={true}
        pet={thor}
        records={[thorRecords[0]]}
        privacyMode={false}
        weightUnit="kg"
        onClose={noop}
        onWeighPet={noop}
        onEditPet={noop}
        onDeleteMeasurement={noop}
      />
    );

    expect(html).toContain('data-testid="pet-detail-chart-empty"');
    expect(html).toContain('Dados insuficientes para o gráfico');
    expect(html).toContain('Registre pelo menos 2 pesagens para visualizar a curva de tendência.');
    expect(html).toContain('1 registro');
    expect(html).not.toContain('data-testid="pet-chart-point-0"');
  });

  it('respeita privacyMode e unidade de peso lb', () => {
    const privateHtml = renderToStaticMarkup(
      <PetDetailModal
        isOpen={true}
        pet={thor}
        records={thorRecords}
        privacyMode={true}
        weightUnit="kg"
        onClose={noop}
        onWeighPet={noop}
        onEditPet={noop}
        onDeleteMeasurement={noop}
      />
    );
    expect(privateHtml).toContain('***.** kg');
    expect(privateHtml).not.toContain('24,6 kg');
    expect(privateHtml).not.toContain('91,2 kg');

    const lbHtml = renderToStaticMarkup(
      <PetDetailModal
        isOpen={true}
        pet={thor}
        records={thorRecords}
        privacyMode={false}
        weightUnit="lb"
        onClose={noop}
        onWeighPet={noop}
        onEditPet={noop}
        onDeleteMeasurement={noop}
      />
    );
    expect(lbHtml).toContain('54,2 lb');
    expect(lbHtml).toContain('Meta 52,9 lb');
  });
});
